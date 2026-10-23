import copy
import json
import tempfile
import threading
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from server.app import BenchServer, Store, validate_sample


def sample():
    return {
        "sample_received_at": "2026-10-23T10:00:00+00:00", "transport_quality": "LIVE_VALID",
        "T_SUCTION": 3, "P_EVAP": 3, "T_SAT": -5, "SH": 8, "VALVE_CMD": 40,
        "STATE": "NORMAL", "DEFROST_REQUEST": False, "FAULT_REQUEST": False,
        "SENSOR_VALID": True, "ALARM_ACTIVE": False, "APP_VERSION": "test-1",
    }


def run():
    return {
        "run_id": str(uuid.uuid4()), "scenario": "T01", "mode": "MOCK", "operator": "Manish",
        "workflow_version": "1.0.0", "started_at": "2026-10-23T10:00:00+00:00",
        "ended_at": None, "status": "RUNNING", "reason": "Establish baseline.",
        "official_acceptance": False, "config": {"id": "demo", "approval": None},
        "checks": [], "events": [], "samples": [],
    }


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.directory = Path(self.temporary.name)
        self.store = Store(self.directory)

    def tearDown(self):
        self.temporary.cleanup()

    def test_atomic_save_and_terminal_immutability(self):
        value = run()
        self.store.save(value)
        value.update(status="PASS", ended_at="2026-10-23T10:00:03+00:00")
        self.store.save(value)
        self.assertEqual(self.store.get(value["run_id"]), value)
        self.assertEqual(self.store.save(value), value)
        value["reason"] = "Rewritten"
        with self.assertRaisesRegex(ValueError, "cannot be overwritten"):
            self.store.save(value)
        self.assertEqual(list(self.directory.glob("*.tmp")), [])

    def test_configuration_and_identity_are_immutable(self):
        value = run()
        self.store.save(value)
        changed = copy.deepcopy(value)
        changed["config"]["id"] = "easier"
        with self.assertRaisesRegex(ValueError, "immutable"):
            self.store.save(changed)

    def test_restart_preserves_partial_evidence_and_aborts_running_only(self):
        value = run()
        value["samples"] = [sample()]
        self.store.save(value)
        restarted = Store(self.directory)
        recovered = restarted.get(value["run_id"])
        self.assertEqual(recovered["status"], "ABORTED")
        self.assertEqual(recovered["samples"], value["samples"])
        self.assertIn("restarted", recovered["reason"])
        self.assertFalse(recovered["official_acceptance"])

    def test_explicitly_close_interrupted_browser_run(self):
        value = run()
        self.store.save(value)
        aborted = self.store.abort(value["run_id"], "Operator closed")
        self.assertEqual(aborted["status"], "ABORTED")
        self.assertEqual(self.store.abort(value["run_id"], "again"), aborted)

    def test_write_failure_is_not_reported_as_saved(self):
        value = run()
        with patch("server.app.os.replace", side_effect=OSError("Disk failure")):
            with self.assertRaisesRegex(OSError, "Disk failure"):
                self.store.save(value)
        self.assertFalse(self.store.path(value["run_id"]).exists())
        self.assertEqual(list(self.directory.glob("*.tmp")), [])

    def test_single_run_cannot_claim_integrated_official_acceptance(self):
        value = run()
        value["official_acceptance"] = True
        saved = self.store.save(value)
        self.assertFalse(saved["official_acceptance"])

    def test_path_traversal_and_invalid_timestamps_are_rejected(self):
        with self.assertRaises(ValueError):
            self.store.get("..\\secret")
        value = run()
        value["started_at"] = "2026-10-23T10:00:00"
        with self.assertRaisesRegex(ValueError, "timezone"):
            self.store.save(value)

    def test_corrupt_existing_evidence_is_not_silently_ignored(self):
        (self.directory / "broken.json").write_text("{", encoding="utf-8")
        with self.assertRaises(json.JSONDecodeError):
            Store(self.directory)

    def test_only_completed_mock_runs_can_be_deleted(self):
        mock = run()
        mock.update(status="PASS", ended_at="2026-10-23T10:00:03+00:00")
        live = {**mock, "run_id": str(uuid.uuid4()), "mode": "LIVE"}
        active = run()
        for value in (mock, live, active):
            self.store.save(value)
        for protected in (live, active):
            with self.subTest(mode=protected["mode"], status=protected["status"]):
                with self.assertRaisesRegex(ValueError, "completed mock"):
                    self.store.delete_mock([mock["run_id"], protected["run_id"]])
                self.assertEqual(self.store.get(mock["run_id"]), mock)
                self.assertEqual(self.store.get(protected["run_id"]), protected)
        self.assertEqual(self.store.delete_mock([mock["run_id"]]), [mock["run_id"]])
        with self.assertRaises(FileNotFoundError):
            self.store.get(mock["run_id"])
        self.assertEqual(len(self.store.summaries()), 2)

    def test_delete_validates_the_entire_selection_before_removing_files(self):
        value = run()
        value.update(status="ABORTED", ended_at="2026-10-23T10:00:03+00:00")
        self.store.save(value)
        for identifiers in (None, [], "all", [value["run_id"], value["run_id"]],
                            [value["run_id"], "..\\secret"], [value["run_id"], 1]):
            with self.subTest(identifiers=identifiers), self.assertRaises(ValueError):
                self.store.delete_mock(identifiers)
            self.assertEqual(self.store.get(value["run_id"]), value)
        with self.assertRaises(FileNotFoundError):
            self.store.delete_mock([value["run_id"], str(uuid.uuid4())])
        self.assertEqual(self.store.get(value["run_id"]), value)

    def test_delete_failure_is_not_reported_as_success(self):
        value = run()
        value.update(status="ERROR", ended_at="2026-10-23T10:00:03+00:00")
        self.store.save(value)
        with patch.object(Path, "unlink", side_effect=OSError("Read-only disk")):
            with self.assertRaisesRegex(OSError, "Read-only disk"):
                self.store.delete_mock([value["run_id"]])
        self.assertEqual(self.store.get(value["run_id"]), value)


class TelemetryTests(unittest.TestCase):
    def test_valid_nulls_and_unknown_values(self):
        value = sample()
        validate_sample(value)
        value["SH"] = None
        validate_sample(value)
        for key, bad in (("STATE", 1), ("SENSOR_VALID", 1), ("SH", float("nan")),
                         ("P_EVAP", True), ("APP_VERSION", "")):
            invalid = {**sample(), key: bad}
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate_sample(invalid)


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        root = Path(self.temporary.name)
        dist = root / "dist"
        dist.mkdir()
        (dist / "index.html").write_text("<h1>COOL-BENCH</h1>", encoding="utf-8")
        self.server = BenchServer(("127.0.0.1", 0), root / "runs", dist, root / "absent.json")
        self.thread = threading.Thread(target=self.server.serve_forever)
        self.thread.start()
        self.url = f"http://127.0.0.1:{self.server.server_port}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.temporary.cleanup()

    def request(self, path, value=None, headers=None):
        data = None if value is None else json.dumps(value).encode()
        headers = {"Content-Type": "application/json", **(headers or {})}
        request = Request(self.url + path, data=data, headers=headers)
        try:
            response = urlopen(request, timeout=3)
        except HTTPError as error:
            response = error
        with response:
            return response.status, response.read(), response.headers

    def test_read_check_save_path_and_export(self):
        status, _, _ = self.request("/api/telemetry")
        self.assertEqual(status, 503)
        self.assertEqual(self.request("/api/telemetry", sample())[0], 200)
        status, body, _ = self.request("/api/telemetry")
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), sample())
        value = run()
        self.assertEqual(self.request("/api/runs", value)[0], 200)
        self.assertEqual(json.loads(self.request("/api/runs")[1])[0]["run_id"], value["run_id"])
        self.assertEqual(json.loads(self.request("/api/runs/" + value["run_id"])[1]), value)
        self.assertEqual(self.request("/api/runs/" + value["run_id"] + "/abort", {})[0], 200)

    def test_bad_adapter_update_invalidates_old_cached_packet(self):
        self.request("/api/telemetry", sample())
        self.assertEqual(self.request("/api/telemetry", {"SH": "bad"})[0], 400)
        self.assertEqual(self.request("/api/telemetry")[0], 503)
        self.request("/api/telemetry", sample())
        self.assertEqual(self.request("/api/telemetry")[0], 200)

    def test_save_error_is_explicit_http_failure(self):
        with patch.object(self.server.store, "save", side_effect=OSError("Read-only disk")):
            status, body, _ = self.request("/api/runs", run())
        self.assertEqual(status, 500)
        self.assertIn("NOT saved", json.loads(body)["error"])

    def test_untrusted_web_origins_cannot_mutate_local_state(self):
        self.assertEqual(self.request("/api/telemetry", sample(), {"Origin": "https://example.invalid"})[0], 403)
        self.assertEqual(self.request("/api/health", headers={"Host": "external.invalid"})[0], 403)
        self.assertEqual(self.request("/api/telemetry")[0], 503)

    def test_delete_mock_api_protects_live_and_active_runs(self):
        mock = run()
        mock.update(status="PASS", ended_at="2026-10-23T10:00:03+00:00")
        live = {**mock, "run_id": str(uuid.uuid4()), "mode": "LIVE"}
        active = run()
        for value in (mock, live, active):
            self.server.store.save(value)
        route = "/api/runs/delete-mock"
        for protected in (live, active):
            status, body, _ = self.request(route, {"run_ids": [protected["run_id"]], "confirmed": True})
            self.assertEqual(status, 400)
            self.assertIn("completed mock", json.loads(body)["error"])
        self.assertEqual(self.request(route, {"run_ids": [mock["run_id"]]},
                                      {"Origin": "https://example.invalid"})[0], 403)
        self.assertEqual(self.request(route, {"run_ids": [mock["run_id"]], "confirmed": False})[0], 400)
        status, body, _ = self.request(route, {"run_ids": [mock["run_id"]], "confirmed": True})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {"deleted": [mock["run_id"]]})
        self.assertEqual(self.request("/api/runs/" + mock["run_id"])[0], 404)
        self.assertEqual(len(json.loads(self.request("/api/runs")[1])), 2)
        self.assertEqual(self.request(route, {"run_ids": [mock["run_id"]], "confirmed": True})[0], 404)

    def test_delete_api_surfaces_disk_errors(self):
        with patch.object(self.server.store, "delete_mock", side_effect=OSError("Read-only disk")):
            status, body, _ = self.request("/api/runs/delete-mock",
                                           {"run_ids": [str(uuid.uuid4())], "confirmed": True})
        self.assertEqual(status, 500)
        self.assertIn("NOT completed", json.loads(body)["error"])

    def test_no_source_documents_or_parent_files_are_served(self):
        self.assertEqual(self.request("/")[0], 200)
        self.assertEqual(self.request("/Docs/Problem_V3.docx.pdf")[0], 404)
        self.assertEqual(self.request("/../acceptance.local.json")[0], 404)
        self.assertEqual(self.request("/api/not-a-route")[0], 404)

    def test_mascot_images_are_served_as_png(self):
        (self.server.dist / "danffy").mkdir()
        (self.server.dist / "danffy" / "pose.png").write_bytes(b"\x89PNG\r\n\x1a\n")
        status, _, headers = self.request("/danffy/pose.png")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "image/png")


if __name__ == "__main__":
    unittest.main()
