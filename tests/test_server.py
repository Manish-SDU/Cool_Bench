import copy
import json
import sqlite3
import tempfile
import threading
import unittest
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta, timezone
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
        "SENSOR_VALID": True, "ALARM_ACTIVE": False, "SMV_POS": 40,
        "SMV_ENABLED": True, "SMV_CONFIG_ERROR": False, "PHYSICAL_SENSOR_VALID": True,
        "SIMULATION_MODE": False, "APP_VERSION": "test-1",
    }


def run():
    return {
        "run_id": str(uuid.uuid4()), "scenario": "T01", "mode": "MOCK", "operator": "Manish",
        "workflow_version": "1.0.0", "started_at": "2026-10-23T10:00:00+00:00",
        "ended_at": None, "status": "RUNNING", "reason": "Establish baseline.",
        "official_acceptance": False, "config": {"id": "demo", "approval": None},
        "checks": [], "events": [], "samples": [],
    }


class StoreTestCase(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.directory = Path(self.temporary.name)
        self.store = Store(self.directory)

    def tearDown(self):
        self.temporary.cleanup()


class StoreTests(StoreTestCase):
    def test_powered_on_t03_evidence_survives_restart_for_every_verdict(self):
        config_path = Path(__file__).resolve().parent.parent / "config" / "acceptance.example.json"
        config = json.loads(config_path.read_text(encoding="utf-8"))
        started = datetime(2026, 11, 3, 12, tzinfo=timezone.utc)
        samples = []
        for ms in range(0, 43251, 250):
            defrost = 3250 <= ms < 38250
            samples.append({
                **sample(),
                "sample_received_at": (started + timedelta(milliseconds=ms)).isoformat(),
                "transport_quality": "MOCK",
                "STATE": "DEFROST" if defrost else "NORMAL",
                "VALVE_CMD": 0 if defrost else 40,
                "DEFROST_REQUEST": ms >= 3250,
            })
        values = []
        for status in ("PASS", "FAIL", "ERROR", "ABORTED"):
            value = run()
            value.update(
                scenario="T03", workflow_version="1.2.0", config=config,
                started_at=started.isoformat(),
                ended_at=(started + timedelta(milliseconds=43250)).isoformat(),
                status=status, samples=samples, reason=f"Fixture {status}",
                checks=[{"name": "Defrost valve command", "passed": True, "reason": "Observed 0% command."}],
                events=[{"at": samples[13]["sample_received_at"], "stage": "DEFROST",
                         "message": "Powered-on DEFROST observed."}],
            )
            self.store.save(value)
            values.append(value)
        restarted = Store(self.directory)
        for value in values:
            with self.subTest(status=value["status"]):
                saved = restarted.get(value["run_id"])
                self.assertEqual(saved, value)
                self.assertEqual(json.loads(json.dumps(saved)), value)
                self.assertFalse(saved["official_acceptance"])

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
        with patch.object(self.store, "_write", side_effect=sqlite3.OperationalError("Disk failure")):
            with self.assertRaisesRegex(sqlite3.Error, "Disk failure"):
                self.store.save(value)
        with self.assertRaises(FileNotFoundError):
            self.store.get(value["run_id"])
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
        legacy = self.directory / "legacy"
        legacy.mkdir()
        (legacy / "broken.json").write_text("{", encoding="utf-8")
        with self.assertRaises(json.JSONDecodeError):
            Store(legacy)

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
        with closing(sqlite3.connect(self.store.database)) as connection, connection:
            connection.execute("CREATE TRIGGER reject_delete BEFORE DELETE ON runs BEGIN SELECT RAISE(ABORT, 'Read-only disk'); END")
        with self.assertRaisesRegex(sqlite3.Error, "Read-only disk"):
            self.store.delete_mock([value["run_id"]])
        self.assertEqual(self.store.get(value["run_id"]), value)


class SQLiteTests(StoreTestCase):
    def test_all_final_statuses_persist_with_complete_evidence(self):
        records = []
        for status in ("PASS", "FAIL", "ERROR", "ABORTED"):
            value = run()
            value.update(status=status, ended_at="2026-10-23T10:00:03+00:00", reason="Saved " + status)
            value["samples"] = [sample()]
            value["checks"] = [{"name": "normal-state", "passed": status == "PASS", "reason": "Observed state"}]
            value["events"] = [{"at": value["ended_at"], "stage": "COMPLETE", "message": status}]
            self.store.save(value)
            records.append(value)
        restarted = Store(self.directory)
        with closing(sqlite3.connect(restarted.database)) as connection, connection:
            rows = connection.execute("SELECT status, evidence_json FROM runs").fetchall()
        self.assertEqual(len(rows), 4)
        self.assertEqual({row[0] for row in rows}, {"PASS", "FAIL", "ERROR", "ABORTED"})
        for value in records:
            self.assertEqual(restarted.get(value["run_id"]), value)
        self.assertEqual(list(self.directory.glob("*.json")), [])

    def test_legacy_import_keeps_originals_and_does_not_restore_deleted_runs(self):
        legacy = self.directory / "legacy"
        legacy.mkdir()
        value = run()
        value.update(status="PASS", ended_at="2026-10-23T10:00:03+00:00")
        path = legacy / (value["run_id"] + ".json")
        original = json.dumps(value).encode("utf-8")
        path.write_bytes(original)
        imported = Store(legacy)
        self.assertEqual(imported.get(value["run_id"]), value)
        self.assertEqual(path.read_bytes(), original)
        imported.delete_mock([value["run_id"]])
        restarted = Store(legacy)
        self.assertEqual(restarted.summaries(), [])
        self.assertEqual(path.read_bytes(), original)

    def test_legacy_migration_is_atomic_and_can_be_retried(self):
        legacy = self.directory / "legacy"
        legacy.mkdir()
        value = run()
        value["run_id"] = "00000000-0000-0000-0000-000000000001"
        value["samples"] = [sample()]
        (legacy / (value["run_id"] + ".json")).write_text(json.dumps(value), encoding="utf-8")
        broken = legacy / "broken.json"
        broken.write_text("{", encoding="utf-8")
        with self.assertRaises(json.JSONDecodeError):
            Store(legacy)
        broken.unlink()
        restarted = Store(legacy)
        recovered = restarted.get(value["run_id"])
        self.assertEqual(recovered["status"], "ABORTED")
        self.assertEqual(recovered["samples"], value["samples"])
        self.assertEqual(len(restarted.summaries()), 1)

    def test_failed_update_preserves_the_previous_checkpoint(self):
        value = run()
        value["samples"] = [sample()]
        self.store.save(value)
        with closing(sqlite3.connect(self.store.database)) as connection, connection:
            connection.execute("CREATE TRIGGER reject_update BEFORE UPDATE ON runs BEGIN SELECT RAISE(ABORT, 'Write rejected'); END")
        changed = {**value, "status": "PASS", "ended_at": "2026-10-23T10:00:03+00:00"}
        with self.assertRaisesRegex(sqlite3.Error, "Write rejected"):
            self.store.save(changed)
        self.assertEqual(self.store.get(value["run_id"]), value)

    def test_failed_batch_delete_rolls_back_the_whole_selection(self):
        values = []
        for _ in range(2):
            value = run()
            value.update(status="PASS", ended_at="2026-10-23T10:00:03+00:00")
            self.store.save(value)
            values.append(value)
        with closing(sqlite3.connect(self.store.database)) as connection, connection:
            connection.execute(f"CREATE TRIGGER reject_second_delete BEFORE DELETE ON runs WHEN OLD.run_id = '{values[1]['run_id']}' BEGIN SELECT RAISE(ABORT, 'Write rejected'); END")
        with self.assertRaises(sqlite3.Error):
            self.store.delete_mock([value["run_id"] for value in values])
        for value in values:
            self.assertEqual(self.store.get(value["run_id"]), value)

    def test_competing_final_saves_cannot_overwrite_each_other(self):
        value = run()
        self.store.save(value)
        barrier = threading.Barrier(2)

        def save_final(status):
            barrier.wait(timeout=3)
            try:
                self.store.save({**value, "status": status, "ended_at": "2026-10-23T10:00:03+00:00"})
                return "saved"
            except ValueError:
                return "rejected"

        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(save_final, ("PASS", "FAIL")))
        self.assertCountEqual(results, ["saved", "rejected"])
        self.assertIn(self.store.get(value["run_id"])["status"], {"PASS", "FAIL"})


class TelemetryTests(unittest.TestCase):
    def test_request_flags_and_heartbeat_are_preserved_and_strictly_typed(self):
        value = {**sample(), "DEFROST_ACTIVE": False, "RESET_REQUEST": True, "HEARTBEAT": 65535}
        validate_sample(value)
        validate_sample({**value, "HEARTBEAT": 0})
        for key, bad in (("DEFROST_ACTIVE", 1), ("RESET_REQUEST", "false"),
                         ("HEARTBEAT", True), ("HEARTBEAT", -1), ("HEARTBEAT", 65536), ("HEARTBEAT", 0.5)):
            with self.subTest(key=key, bad=bad), self.assertRaises(ValueError):
                validate_sample({**value, key: bad})

    def test_valid_nulls_and_unknown_values(self):
        value = sample()
        validate_sample(value)
        value["SH"] = None
        validate_sample(value)
        for key, bad in (("STATE", 1), ("SENSOR_VALID", 1), ("SH", float("nan")),
                         ("P_EVAP", True), ("SMV_POS", 101), ("SMV_ENABLED", "true"),
                         ("PHYSICAL_SENSOR_VALID", 1), ("APP_VERSION", "")):
            invalid = {**sample(), key: bad}
            with self.subTest(key=key), self.assertRaises(ValueError):
                validate_sample(invalid)


class ApiTests(unittest.TestCase):
    def test_second_launch_on_occupied_port_does_not_abort_active_evidence(self):
        value = run()
        self.server.store.save(value)
        with self.assertRaises(OSError):
            BenchServer(("127.0.0.1", self.server.server_port),
                        self.server.store.directory, self.server.dist, self.server.config)
        self.assertEqual(self.server.store.get(value["run_id"])["status"], "RUNNING")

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

    def test_fault_reset_confirmation_and_new_telemetry_survive_save_and_reload(self):
        from adapter.marks_adapter import normalize, publish
        raw = {
            "state": 3, "t_suction": -4, "p_evap": 2.25, "t_sat": -10, "sh": 6,
            "valve": 0, "fault_request": False, "defrost_request": True, "reset_request": False,
            "defrost": False, "heartbeat": 0, "sensor_ok": True, "alarm": True,
            "app_version": "7.8.0.0",
        }
        telemetry = normalize(raw, "LIVE_VALID")
        publish(telemetry, self.url + "/api/telemetry")
        self.assertEqual(json.loads(self.request("/api/telemetry")[1]), telemetry)
        value = run()
        value.update(scenario="F01", workflow_version="2.0.0", samples=[telemetry],
                     status="PASS", ended_at="2026-10-23T10:00:10+00:00",
                     events=[{"at": value["started_at"], "stage": "RESET",
                              "message": "Operator confirms manual reset; pulse not independently observed."}])
        self.assertEqual(self.request("/api/runs", value)[0], 200)
        self.assertEqual(Store(self.server.store.database.parent).get(value["run_id"])["events"], value["events"])

    def test_bad_adapter_update_invalidates_old_cached_packet(self):
        self.request("/api/telemetry", sample())
        self.assertEqual(self.request("/api/telemetry", {"SH": "bad"})[0], 400)
        self.assertEqual(self.request("/api/telemetry")[0], 503)
        self.request("/api/telemetry", sample())
        self.assertEqual(self.request("/api/telemetry")[0], 200)

    def test_save_error_is_explicit_http_failure(self):
        for error in (OSError("Read-only disk"), sqlite3.OperationalError("Database is locked")):
            with self.subTest(error=error), patch.object(self.server.store, "save", side_effect=error):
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
        for error in (OSError("Read-only disk"), sqlite3.OperationalError("Database is locked")):
            with self.subTest(error=error), patch.object(self.server.store, "delete_mock", side_effect=error):
                status, body, _ = self.request("/api/runs/delete-mock",
                                               {"run_ids": [str(uuid.uuid4())], "confirmed": True})
            self.assertEqual(status, 500)
            self.assertIn("NOT completed", json.loads(body)["error"])

    def test_database_read_failure_is_an_explicit_http_error(self):
        with patch.object(self.server.store, "summaries", side_effect=sqlite3.DatabaseError("Database unavailable")):
            status, body, _ = self.request("/api/runs")
        self.assertEqual(status, 500)
        self.assertIn("Local read failed", json.loads(body)["error"])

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
