"""Marks's controller-to-PC adapter (starter).

Reads the Alsmart controller, maps raw values to the logical COOL-BENCH variables
and publishes one normalized sample to the local workflow service.

    python adapter/marks_adapter.py --fake     # test the plumbing, no controller
    python adapter/marks_adapter.py            # real controller (after read_controller is done)

Only read_controller() needs real work. Never write to the controller from here.
"""

import argparse
from itertools import count
import json
from multiprocessing import connection
import random
import time
from datetime import datetime, timezone
from urllib.request import Request, urlopen
from pymodbus.client import ModbusTcpClient
from pymodbus import (FramerType, ModbusException, pymodbus_apply_logging_config)




CONTROLLER_HOST = "127.0.0.1" # IP address of the Modbus TCP controller
CONTROLLER_PORT = 502 # Usual Modbus TCP port; We can change if it is an incorrect port.
UNIT_ID = 255  # Modbus unit ID of the controller

SERVICE = "http://127.0.0.1:8765/api/telemetry"
PERIOD_S = 0.5
STATE_CODES = {0: "INIT", 1: "NORMAL", 2: "DEFROST", 3: "FAULT"}  # provisional, baseline v0.2 section 3

def read_registers(host, port, address, count, framer = FramerType.SOCKET) -> list[int]:
    """Read registers from the Modbus TCP controller and return a list of values."""
    client = ModbusTcpClient(host= host, port=port, timeout=2)
    if not client.connect():
        raise ConnectionError(f"Failed to connect to Modbus server at {host}:{port}")
    try:
       rr = client.read_holding_registers(address=address, count=count, device_id=255)
       if rr.isError():
           raise IOError(f"Modbus read error: {address}:{rr}")
       return rr.registers
    except ModbusException as e:
        raise ConnectionError(f"Modbus failure at host {address}:{rr} ") from e
    finally:
        client.close()

def read_controller(host, port) -> dict:
    #"""TODO (Marks): read the real controller via Modbus or MQTT and return raw values.
    #
    #Return engineering units already scaled: temperatures in C, pressure in bar(a),
    #SH in K, valve command in 0-100 %, state as the raw integer code, flags as bools.
    #Raise an exception if the read fails; the loop then publishes DISCONNECTED.
    #"""
    regs = read_registers(host, port, 6000, 1)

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
    parser.add_argument("--host", default=CONTROLLER_HOST, help="Modbus TCP host")
    parser.add_argument("--port", type=int, default=CONTROLLER_PORT, help="Modbus TCP port")
    parser.add_argument("--id", action="store_true", help = "read the controller app ID once, print it, and exit")
    args = parser.parse_args()

    if args.id:
        regs = read_registers(args.host, args.port, 6000, 2)
        print(f"Connected to {args.host}:{args.port}")
        print(f"Raw registers at 6000: {regs}")
        return

    print(f"Publishing to {args.service} every {PERIOD_S}s. Ctrl+C to stop.")
    while True:
        try:
            sample = normalize(fake_controller(), "MOCK") if args.fake else normalize(read_controller(), "LIVE_VALID")
        except Exception as exc:  # any read failure must be visible, never a silent old value
            print(f"Read failed: {exc}")
            sample = normalize(read_controller(args.host, args.port), "LIVE_VALID")
        try:
            publish(sample, args.service)
        except OSError as exc:
            print(f"Workflow service not reachable ({exc}). Is 'npm start' running?")
        time.sleep(PERIOD_S)


if __name__ == "__main__":
    main()
