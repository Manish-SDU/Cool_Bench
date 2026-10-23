"""Loopback-only telemetry handoff and durable workflow evidence, no hardware writes."""

import argparse
import json
import logging
import math
import os
import threading
import uuid
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent.parent
LOG = logging.getLogger("cool_bench")
STATUSES = {"RUNNING", "PASS", "FAIL", "ERROR", "ABORTED"}
MAX_BODY = 8 * 1024 * 1024


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def timestamp(value: Any) -> datetime:
    if not isinstance(value, str):
        raise ValueError("Expected a timezone-aware timestamp.")
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("Timestamp must include its timezone.")
    return parsed


def validate_sample(sample: Any) -> None:
    if not isinstance(sample, dict):
        raise ValueError("Telemetry must be an object.")
    timestamp(sample.get("sample_received_at"))
    for key in ("T_SUCTION", "P_EVAP", "T_SAT", "SH", "VALVE_CMD"):
        value = sample.get(key)
        if key not in sample or (value is not None and (
            isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value)
        )):
            raise ValueError(f"Missing or invalid numeric field: {key}.")
    for key in ("DEFROST_REQUEST", "FAULT_REQUEST", "SENSOR_VALID", "ALARM_ACTIVE"):
        if not isinstance(sample.get(key), bool):
            raise ValueError(f"Expected boolean {key}.")
    if sample.get("STATE") not in {"INIT", "NORMAL", "DEFROST", "FAULT"}:
        raise ValueError("Map STATE to INIT/NORMAL/DEFROST/FAULT before publishing.")
    if sample.get("transport_quality") not in {"MOCK", "LIVE_VALID", "STALE", "DISCONNECTED"}:
        raise ValueError("Invalid transport_quality.")
    if not isinstance(sample.get("APP_VERSION"), str) or not sample["APP_VERSION"].strip():
        raise ValueError("Missing APP_VERSION.")


def run_id(value: str) -> str:
    try:
        parsed = uuid.UUID(value)
    except (ValueError, AttributeError) as exc:
        raise ValueError("Run ID must be a UUID.") from exc
    if str(parsed) != value:
        raise ValueError("Use a canonical lowercase UUID.")
    return value


class Store:
    def __init__(self, directory: Path) -> None:
        self.directory = directory
        self.directory.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.recover()

    def path(self, identifier: str) -> Path:
        return self.directory / f"{run_id(identifier)}.json"

    def _write(self, path: Path, value: dict[str, Any]) -> None:
        temporary = path.with_suffix(".tmp")
        try:
            with temporary.open("w", encoding="utf-8") as stream:
                json.dump(value, stream, ensure_ascii=True, allow_nan=False, indent=2)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, path)
        finally:
            if temporary.exists():
                temporary.unlink()

    def recover(self) -> None:
        for path in self.directory.glob("*.json"):
            with path.open(encoding="utf-8") as stream:
                run = json.load(stream)
            if run.get("status") == "RUNNING":
                run.update(status="ABORTED", official_acceptance=False, ended_at=utc_now(),
                           reason="Local service restarted before this run completed.")
                run["events"].append({
                    "at": run["ended_at"], "stage": "COMPLETE", "message": run["reason"],
                })
                self._write(path, run)
                LOG.warning("Recovered interrupted run %s as ABORTED", run["run_id"])

    def get(self, identifier: str) -> dict[str, Any]:
        with self.path(identifier).open(encoding="utf-8") as stream:
            return json.load(stream)

    def summaries(self) -> list[dict[str, Any]]:
        keys = ("run_id", "scenario", "mode", "operator", "started_at", "ended_at", "status",
                "reason", "official_acceptance")
        with self.lock:
            values = []
            for path in self.directory.glob("*.json"):
                with path.open(encoding="utf-8") as stream:
                    item = json.load(stream)
                values.append({key: item[key] for key in keys})
        return sorted(values, key=lambda item: item["started_at"], reverse=True)

    def save(self, value: Any) -> dict[str, Any]:
        if not isinstance(value, dict):
            raise ValueError("Run must be an object.")
        for key in ("run_id", "operator", "workflow_version", "reason"):
            if not isinstance(value.get(key), str) or not value[key].strip():
                raise ValueError(f"Missing run field: {key}.")
        path = self.path(value["run_id"])
        if value.get("scenario") not in {"T01", "T02", "T03"} or value.get("mode") not in {"MOCK", "LIVE"}:
            raise ValueError("Unknown scenario or mode.")
        if value.get("status") not in STATUSES:
            raise ValueError("Unknown run status.")
        started = timestamp(value.get("started_at"))
        if value["status"] != "RUNNING":
            if timestamp(value.get("ended_at")) < started:
                raise ValueError("Run cannot end before it starts.")
        elif value.get("ended_at") is not None:
            raise ValueError("Running evidence cannot have an end timestamp.")
        if not isinstance(value.get("config"), dict):
            raise ValueError("Run requires its immutable configuration.")
        for key in ("samples", "checks", "events"):
            if not isinstance(value.get(key), list):
                raise ValueError(f"Run requires a {key} array.")
        # Invalid input may be the reason for ERROR. Preserve such raw evidence rather
        # than rejecting the result intended to document that input failure.
        candidate = dict(value)
        candidate["official_acceptance"] = False
        with self.lock:
            if path.exists():
                old = self.get(value["run_id"])
                for key in ("scenario", "mode", "operator", "started_at", "workflow_version", "config"):
                    if old[key] != value[key]:
                        raise ValueError(f"Run configuration is immutable: {key}.")
                if old["status"] != "RUNNING":
                    if old != candidate:
                        raise ValueError("Completed evidence cannot be overwritten.")
                    return old
            self._write(path, candidate)
        return candidate

    def abort(self, identifier: str, reason: str) -> dict[str, Any]:
        with self.lock:
            value = self.get(identifier)
            if value["status"] == "RUNNING":
                value.update(status="ABORTED", reason=reason, ended_at=utc_now(), official_acceptance=False)
                value["events"].append({"at": value["ended_at"], "stage": "COMPLETE", "message": reason})
                self._write(self.path(identifier), value)
            return value

    def delete_mock(self, identifiers: Any) -> list[str]:
        if not isinstance(identifiers, list) or not identifiers:
            raise ValueError("Select at least one completed mock run.")
        if any(not isinstance(identifier, str) for identifier in identifiers):
            raise ValueError("Run IDs must be strings.")
        paths = [self.path(identifier) for identifier in identifiers]
        if len(set(identifiers)) != len(identifiers):
            raise ValueError("Select each run only once.")
        with self.lock:
            # Validate the whole selection before touching any evidence.
            for identifier in identifiers:
                value = self.get(identifier)
                if value["mode"] != "MOCK" or value["status"] not in STATUSES - {"RUNNING"}:
                    raise ValueError("Only completed mock runs can be deleted. Live and active evidence is protected.")
            for path in paths:
                path.unlink()
        LOG.info("Deleted %s completed mock run(s)", len(identifiers))
        return identifiers


class BenchServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address: tuple[str, int], data: Path, dist: Path, config: Path) -> None:
        self.store = Store(data)
        self.dist = dist.resolve()
        self.config = config
        self.telemetry: dict[str, Any] | None = None
        self.telemetry_error: str | None = None
        super().__init__(address, Handler)


class Handler(BaseHTTPRequestHandler):
    server: BenchServer

    def log_message(self, format: str, *args: Any) -> None:
        LOG.info(format, *args)

    def respond(self, status: int, data: Any) -> None:
        body = json.dumps(data, allow_nan=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def trusted_request(self) -> bool:
        host = urlsplit("http://" + self.headers.get("Host", "")).hostname
        origin = self.headers.get("Origin")
        trusted = host in {"127.0.0.1", "localhost"}
        if origin:
            allowed = {f"http://127.0.0.1:{self.server.server_port}",
                       f"http://localhost:{self.server.server_port}",
                       "http://127.0.0.1:5173", "http://localhost:5173"}
            trusted = trusted and origin in allowed
        if not trusted:
            self.respond(HTTPStatus.FORBIDDEN, {"error": "Only trusted local requests are allowed."})
        return trusted

    def do_GET(self) -> None:
        if not self.trusted_request():
            return
        route = urlsplit(self.path).path
        try:
            if route == "/api/health":
                self.respond(200, {"status": "ok", "hardware_writes": False})
            elif route == "/api/config":
                config = None
                if self.server.config.exists():
                    with self.server.config.open(encoding="utf-8") as stream:
                        config = json.load(stream)
                self.respond(200, {"live_config": config})
            elif route == "/api/telemetry":
                if self.server.telemetry_error:
                    self.respond(503, {"error": self.server.telemetry_error})
                elif self.server.telemetry is None:
                    self.respond(503, {"error": "No live adapter connected. Marks must publish the approved normalized telemetry."})
                else:
                    self.respond(200, self.server.telemetry)
            elif route == "/api/runs":
                self.respond(200, self.server.store.summaries())
            elif route.startswith("/api/runs/"):
                self.respond(200, self.server.store.get(route.removeprefix("/api/runs/")))
            elif route.startswith("/api/"):
                self.respond(404, {"error": "Unknown API route."})
            else:
                self.static(route)
        except FileNotFoundError:
            self.respond(404, {"error": "Requested resource does not exist."})
        except ValueError as exc:
            LOG.warning("Invalid GET request: %s", exc)
            self.respond(400, {"error": str(exc)})
        except OSError as exc:
            LOG.exception("Could not read local data")
            self.respond(500, {"error": f"Local read failed: {exc}"})

    def static(self, route: str) -> None:
        relative = "index.html" if route == "/" else route.lstrip("/")
        path = (self.server.dist / relative).resolve()
        if not path.is_relative_to(self.server.dist) or not path.is_file():
            self.respond(404, {"error": "Build the UI with npm run build; requested asset not found."})
            return
        mime = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
                ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png"}.get(path.suffix, "application/octet-stream")
        body = path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:
        if not self.trusted_request():
            return
        route = urlsplit(self.path).path
        try:
            if self.headers.get_content_type() != "application/json":
                raise ValueError("Use Content-Type: application/json.")
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > MAX_BODY:
                raise ValueError("JSON body must be between 1 byte and 8 MiB.")
            value = json.loads(self.rfile.read(length))
            if route == "/api/telemetry":
                validate_sample(value)
                self.server.telemetry = value
                self.server.telemetry_error = None
                self.respond(200, {"received": True})
            elif route == "/api/runs":
                self.respond(200, self.server.store.save(value))
            elif route == "/api/runs/delete-mock":
                if not isinstance(value, dict) or value.get("confirmed") is not True:
                    raise ValueError("Confirm deletion before removing mock runs.")
                self.respond(200, {"deleted": self.server.store.delete_mock(value.get("run_ids"))})
            elif route.startswith("/api/runs/") and route.endswith("/abort"):
                identifier = route.removeprefix("/api/runs/").removesuffix("/abort")
                self.respond(200, self.server.store.abort(identifier, "Operator abandoned an interrupted browser session."))
            else:
                self.respond(404, {"error": "Unknown API route."})
        except FileNotFoundError:
            self.respond(404, {"error": "Run does not exist."})
        except (ValueError, TypeError) as exc:
            if route == "/api/telemetry":
                self.server.telemetry_error = f"Adapter published invalid telemetry: {exc}"
            LOG.warning("Rejected request: %s", exc)
            self.respond(400, {"error": str(exc)})
        except OSError as exc:
            LOG.exception("Could not persist evidence")
            message = "Mock cleanup was NOT completed. Refresh the notebook before retrying" if route == "/api/runs/delete-mock" else "Evidence was NOT saved"
            self.respond(500, {"error": f"{message}: {exc}"})


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--data-dir", type=Path, default=ROOT / "data" / "runs")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    with BenchServer(("127.0.0.1", args.port), args.data_dir, ROOT / "dist",
                     ROOT / "config" / "acceptance.local.json") as server:
        LOG.info("COOL-BENCH ready at http://127.0.0.1:%s (read-only hardware boundary)", server.server_port)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            LOG.info("Stopping local service; unfinished evidence will be marked ABORTED on restart.")


if __name__ == "__main__":
    main()
