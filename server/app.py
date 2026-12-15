"""Loopback-only telemetry handoff and durable workflow evidence, no hardware writes."""

import argparse
import json
import logging
import math
import socket
import sqlite3
from contextlib import ExitStack
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

from .run_store import Store, timestamp

ROOT = Path(__file__).resolve().parent.parent
LOG = logging.getLogger("cool_bench")
MAX_BODY = 8 * 1024 * 1024


def validate_sample(sample: Any) -> None:
    if not isinstance(sample, dict):
        raise ValueError("Telemetry must be an object.")
    timestamp(sample.get("sample_received_at"))
    if "FAN_ERROR" in sample and (not isinstance(sample["FAN_ERROR"], str) or "FAN" in sample):
        raise ValueError("Invalid expansion error.")
    if "FAN" in sample:
        fan = sample["FAN"]
        if not isinstance(fan, dict):
            raise ValueError("Invalid fan telemetry.")
        for flag in ("fan_active", "expansion_sensor_valid", "subcooling_valid"):
            if not isinstance(fan.get(flag), bool):
                raise ValueError(f"Expected boolean {flag}.")
        command = fan.get("fan_command_pct")
        if type(command) is not int or not 0 <= command <= 100:
            raise ValueError("Fan command must be an integer from 0 to 100.")
        for field in ("condensing_pressure_bar", "liquid_temperature_c", "condensing_temperature_c", "subcooling_k"):
            valid = fan["expansion_sensor_valid"] and (field != "subcooling_k" or fan["subcooling_valid"])
            reading = fan.get(field)
            if field not in fan or (valid and (type(reading) not in (float, int) or not math.isfinite(reading))) or (
                not valid and reading is not None
            ):
                raise ValueError(f"Invalid expansion measurement: {field}.")
    for key in ("T_SUCTION", "P_EVAP", "T_SAT", "SH", "VALVE_CMD", "SMV_POS"):
        value = sample.get(key)
        if key not in sample or (value is not None and (
            isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value)
        )):
            raise ValueError(f"Missing or invalid numeric field: {key}.")
    if sample["SMV_POS"] is not None and not 0 <= sample["SMV_POS"] <= 100:
        raise ValueError("SMV_POS must be between 0 and 100 percent.")
    for key in ("DEFROST_REQUEST", "FAULT_REQUEST", "SENSOR_VALID", "ALARM_ACTIVE"):
        if not isinstance(sample.get(key), bool):
            raise ValueError(f"Expected boolean {key}.")
    for key in ("SMV_ENABLED", "SMV_CONFIG_ERROR", "PHYSICAL_SENSOR_VALID", "SIMULATION_MODE"):
        if key not in sample or (sample[key] is not None and not isinstance(sample[key], bool)):
            raise ValueError(f"Expected boolean or null {key}.")
    for key in ("DEFROST_ACTIVE", "RESET_REQUEST"):
        if key in sample and sample[key] is not None and not isinstance(sample[key], bool):
            raise ValueError(f"Expected boolean or null {key}.")
    if "HEARTBEAT" in sample and sample["HEARTBEAT"] is not None:
        heartbeat = sample["HEARTBEAT"]
        if isinstance(heartbeat, bool) or not isinstance(heartbeat, int) or not 0 <= heartbeat <= 65535:
            raise ValueError("HEARTBEAT must be a 16-bit unsigned counter or null.")
    if sample.get("STATE") not in {"INIT", "NORMAL", "DEFROST", "FAULT"}:
        raise ValueError("Map STATE to INIT/NORMAL/DEFROST/FAULT before publishing.")
    if sample.get("transport_quality") not in {"MOCK", "LIVE_VALID", "STALE", "DISCONNECTED"}:
        raise ValueError("Invalid transport_quality.")
    if not isinstance(sample.get("APP_VERSION"), str) or not sample["APP_VERSION"].strip():
        raise ValueError("Missing APP_VERSION.")


class BenchServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = not hasattr(socket, "SO_EXCLUSIVEADDRUSE")

    def server_bind(self) -> None:
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def __init__(self, address: tuple[str, int], data: Path, dist: Path, config: Path) -> None:
        self.dist = dist.resolve()
        self.config = config
        self.telemetry: dict[str, Any] | None = None
        self.telemetry_error: str | None = None
        super().__init__(address, Handler)
        with ExitStack() as cleanup:
            cleanup.callback(self.server_close)
            self.store = Store(data)
            cleanup.pop_all()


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
        except (OSError, sqlite3.Error) as exc:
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
        except (OSError, sqlite3.Error) as exc:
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
