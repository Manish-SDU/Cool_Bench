"""Marks's controller-to-PC adapter (starter).

Reads the Alsmart controller, maps raw values to the logical COOL-BENCH variables
and publishes one normalized sample to the local workflow service.

    python adapter/marks_adapter.py --fake     # test the plumbing, no controller
    python adapter/marks_adapter.py --host HOST --id  # raw app-version words
    python adapter/marks_adapter.py            # live publishing remains blocked pending mapping

Only read_controller() needs real work. Never write to the controller from here.
"""

import argparse
import json
import random
import time
from datetime import datetime, timezone
from urllib.request import Request, urlopen

CONTROLLER_HOST = "127.0.0.1" # IP address of the Modbus TCP controller
CONTROLLER_PORT = 502 # Usual Modbus TCP port; We can change if it is an incorrect port.
UNIT_ID = 255  # Modbus unit ID of the controller

SERVICE = "http://127.0.0.1:8765/api/telemetry"
PERIOD_S = 0.5
STATE_CODES = {0: "INIT", 1: "NORMAL", 2: "DEFROST", 3: "FAULT"}  # provisional, baseline v0.2 section 3

def create_modbus_client(host: str, port: int):
    try:
        from pymodbus.client import ModbusTcpClient
    except ImportError as exc:
        raise RuntimeError("Modbus reads require: python -m pip install -r adapter\\requirements.txt") from exc
    return ModbusTcpClient(host=host, port=port, timeout=2)


def read_registers(host: str, port: int, address: int, count: int, unit_id: int = UNIT_ID) -> list[int]:
    """Read raw holding-register words without guessing their engineering encoding."""
    if not 0 <= address <= 65535 or not 1 <= count <= 125 or address + count > 65536:
        raise ValueError("Invalid Modbus address or register count.")
    if not 0 <= unit_id <= 255 or not 1 <= port <= 65535:
        raise ValueError("Invalid Modbus unit ID or TCP port.")
    client = create_modbus_client(host, port)
    try:
        if not client.connect():
            raise ConnectionError(f"Failed to connect to Modbus server at {host}:{port}")
        response = client.read_holding_registers(address=address, count=count, device_id=unit_id)
        if response.isError():
            raise OSError(f"Modbus read error at address {address}: {response}")
        registers = response.registers
        if len(registers) != count or any(type(word) is not int or not 0 <= word <= 65535 for word in registers):
            raise ValueError(f"Invalid Modbus register response at address {address}.")
        return registers
    finally:
        client.close()


def read_controller(host: str, port: int, unit_id: int = UNIT_ID) -> dict:
    """Return engineering values only after the complete mapping is verified."""
    raise NotImplementedError(
        "Live mapping is incomplete: confirm register encoding/units, STATE, DEFROST_REQUEST, "
        "SENSOR_VALID, fault-input semantics and controller versus computed T_SAT/SH. "
        "Use --id or --read-address for raw read-only diagnostics."
    )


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
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--fake", action="store_true", help="publish synthetic values labelled MOCK")
    parser.add_argument("--service", default=SERVICE, help="workflow telemetry URL")
    parser.add_argument("--host", default=CONTROLLER_HOST, help="Modbus TCP host")
    parser.add_argument("--port", type=int, default=CONTROLLER_PORT, help="Modbus TCP port")
    parser.add_argument("--unit-id", type=int, default=UNIT_ID, help="Modbus device ID (default 255; verify on controller)")
    modes.add_argument("--id", action="store_true", help="read six raw version words at 5001-5006 and exit")
    modes.add_argument("--read-address", type=int, help="read raw holding registers once and exit; no telemetry is published")
    parser.add_argument("--count", type=int, default=1, help="number of 16-bit words for --read-address")
    parser.add_argument("--address-offset", type=int, choices=(-1, 0), default=0,
                        help="add to documented addresses before reading; verify zero/one-based addressing")
    args = parser.parse_args()

    if args.id or args.read_address is not None:
        address = (5001 if args.id else args.read_address) + args.address_offset
        count = 6 if args.id else args.count
        try:
            regs = read_registers(args.host, args.port, address, count, args.unit_id)
        except Exception as exc:
            parser.exit(1, f"Register read failed: {exc}\n")
        print(json.dumps({"host": args.host, "port": args.port, "unit_id": args.unit_id,
                          "address": address, "registers": regs}))
        return

    print(f"Publishing to {args.service} every {PERIOD_S}s. Ctrl+C to stop.")
    while True:
        try:
<<<<<<< HEAD
            raw = fake_controller() if args.fake else read_controller()
=======
            raw = fake_controller() if args.fake else read_controller(args.host, args.port, args.unit_id)
            sample = normalize(raw, "MOCK" if args.fake else "LIVE_VALID")
>>>>>>> 295c0d447ec801f15cb0e66c9e78c8c073ef7f4c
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
