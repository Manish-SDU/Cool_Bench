"""Marks's controller-to-PC adapter (starter).

Reads the Alsmart controller, maps raw values to the logical COOL-BENCH variables
and publishes one normalized sample to the local workflow service.

    python adapter/marks_adapter.py --fake     # test the plumbing, no controller
    python adapter/marks_adapter.py            # real controller (after read_controller is done)

Only read_controller() needs real work. Never write to the controller from here.
"""

import argparse
import json
import random
import time
from datetime import datetime, timezone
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


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--fake", action="store_true", help="publish synthetic values labelled MOCK")
    parser.add_argument("--service", default=SERVICE, help="workflow telemetry URL")
    args = parser.parse_args()
    print(f"Publishing to {args.service} every {PERIOD_S}s. Ctrl+C to stop.")
    while True:
        try:
            raw = fake_controller() if args.fake else read_controller()
        except Exception as exc:  # any read failure must be visible, never a silent old value
            print(f"Read failed: {exc}")
            sample = normalize(None, "DISCONNECTED")
        else:
            sample = normalize(raw, "MOCK" if args.fake else "LIVE_VALID")
        try:
            publish(sample, args.service)
        except OSError as exc:
            print(f"Workflow service not reachable ({exc}). Is 'npm start' running?")
        time.sleep(PERIOD_S)


if __name__ == "__main__":
    main()
