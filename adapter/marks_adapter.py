"""Marks's controller-to-PC adapter (starter).

Reads the Alsmart controller, maps raw values to the logical COOL-BENCH variables
and publishes one normalized sample to the local workflow service.

    python adapter/marks_adapter.py --fake     # test the plumbing, no controller
    python adapter/marks_adapter.py            # real controller (after read_controller is done)

Only read_controller() needs real work. Never write to the controller from here.
"""

import argparse
import json
import math
import random
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen

SERVICE = "http://127.0.0.1:8765/api/telemetry"
PERIOD_S = 0.5
STATE_CODES = {0: "INIT", 1: "NORMAL", 2: "DEFROST", 3: "FAULT"}  # provisional, baseline v0.2 section 3


def read_controller() -> dict:
    """TODO (Marks): read the real controller via Modbus or MQTT and return raw values.

    Return engineering units already scaled: temperatures in C, pressure in bar(a),
    SH in K, valve command in 0-100 %, state as the raw integer code, flags as bools.
    Raise an exception if the read fails; the loop then publishes DISCONNECTED.
    """
    raise NotImplementedError("Implement the Modbus/MQTT read here.")


def fake_controller() -> dict:
    t_sat = -5.0
    t_suction = 3.0 + random.uniform(-0.05, 0.05)
    return {"t_suction": t_suction, "p_evap": 3.0, "t_sat": t_sat, "sh": t_suction - t_sat,
            "valve": 40.0, "state": 1, "defrost": False, "fault": False,
            "sensor_ok": True, "alarm": False, "app_version": "fake-adapter"}


def normalize(raw: dict | None, quality: str) -> dict:
    if raw and raw.get("state") not in STATE_CODES:
        raise ValueError(f"Unknown controller state code {raw.get('state')!r}; update STATE_CODES.")
    raw = raw or {}
    return {
        "sample_received_at": datetime.now(timezone.utc).isoformat(),
        "transport_quality": quality,
        "T_SUCTION": raw.get("t_suction"),
        "P_EVAP": raw.get("p_evap"),
        "T_SAT": raw.get("t_sat"),
        "SH": raw.get("sh"),
        "VALVE_CMD": raw.get("valve"),
        "STATE": STATE_CODES.get(raw.get("state"), "INIT"),
        "DEFROST_REQUEST": bool(raw.get("defrost", False)),
        "FAULT_REQUEST": bool(raw.get("fault", False)),
        "SENSOR_VALID": bool(raw.get("sensor_ok", False)),
        "ALARM_ACTIVE": bool(raw.get("alarm", False)),
        "APP_VERSION": raw.get("app_version") or "unknown",
    }


def publish(sample: dict, service: str) -> None:
    request = Request(service, data=json.dumps(sample).encode(), headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=2) as response:
        response.read()


def expected_powerdown_window_s() -> float:
    config_dir = Path(__file__).resolve().parent.parent / "config"
    local_config = config_dir / "acceptance.local.json"
    config_path = local_config if local_config.exists() else config_dir / "acceptance.example.json"
    with config_path.open(encoding="utf-8") as stream:
        config = json.load(stream)
    entry_timeout = config.get("powerdown_entry_timeout_ms")
    maximum_sample_age = config.get("max_sample_age_ms")
    blackout_duration = config.get("defrost_duration_ms")
    blackout_tolerance = config.get("defrost_tolerance_ms")
    required_limits = (entry_timeout, maximum_sample_age, blackout_duration)
    valid_limits = all(
        not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value) and value > 0
        for value in required_limits
    )
    valid_tolerance = (
        not isinstance(blackout_tolerance, bool) and isinstance(blackout_tolerance, (int, float)) and
        math.isfinite(blackout_tolerance) and blackout_tolerance >= 0
    )
    if not valid_limits or not valid_tolerance:
        raise ValueError(f"Invalid T03 power-down window in {config_path}.")
    return (entry_timeout + maximum_sample_age + blackout_duration + blackout_tolerance) / 1000


class DefrostPowerdownGuard:
    def __init__(self, expected_window_s: float = 4.0) -> None:
        if not math.isfinite(expected_window_s) or expected_window_s <= 0:
            raise ValueError("The expected defrost power-down window must be positive.")
        self.expected_window_s = expected_window_s
        self.expected = False
        self.blackout_seen = False
        self.previous_request = False
        self.previous_state: int | None = None
        self.request_started_at: float | None = None

    def observe_sample(self, raw: dict, now: float | None = None) -> None:
        observed_at = time.monotonic() if now is None else now
        self._expire_if_needed(observed_at)
        requested = raw.get("defrost") is True
        state = raw.get("state")
        new_powerdown_event = (requested and not self.previous_request) or (state == 2 and self.previous_state != 2)
        if not self.expected and new_powerdown_event:
            self.expected = True
            self.blackout_seen = False
            self.request_started_at = observed_at
        elif self.expected and self.blackout_seen and raw.get("state") == 1:
            self.expected = False
            self.blackout_seen = False
            self.request_started_at = None
        elif self.expected and not self.blackout_seen and self.request_started_at is not None and \
                observed_at - self.request_started_at > self.expected_window_s:
            self.expected = False
            self.request_started_at = None
        self.previous_request = requested
        self.previous_state = state

    def observe_read_failure(self, now: float | None = None) -> bool:
        observed_at = time.monotonic() if now is None else now
        self._expire_if_needed(observed_at)
        if not self.expected:
            return False
        self.blackout_seen = True
        return True

    def _expire_if_needed(self, now: float) -> None:
        if self.expected and self.request_started_at is not None and \
                now - self.request_started_at > self.expected_window_s:
            self.expected = False
            self.blackout_seen = False
            self.request_started_at = None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--fake", action="store_true", help="publish synthetic values labelled MOCK")
    parser.add_argument("--service", default=SERVICE, help="workflow telemetry URL")
    args = parser.parse_args()
    print(f"Publishing to {args.service} every {PERIOD_S}s. Ctrl+C to stop.")
    powerdown = DefrostPowerdownGuard(expected_powerdown_window_s())
    blackout_logged = False
    while True:
        try:
            raw = fake_controller() if args.fake else read_controller()
        except Exception as exc:  # any read failure must be visible, never a silent old value
            if powerdown.observe_read_failure():
                if not blackout_logged:
                    print(f"Defrost power-down: withholding telemetry after read stopped ({exc})")
                    blackout_logged = True
                time.sleep(PERIOD_S)
                continue
            print(f"Read failed: {exc}")
            sample = normalize(None, "DISCONNECTED")
        else:
            sample = normalize(raw, "MOCK" if args.fake else "LIVE_VALID")
            powerdown.observe_sample(raw)
            blackout_logged = False
        try:
            publish(sample, args.service)
        except OSError as exc:
            print(f"Workflow service not reachable ({exc}). Is 'npm start' running?")
        time.sleep(PERIOD_S)


if __name__ == "__main__":
    main()
