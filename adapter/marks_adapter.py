"""Marks's controller-to-PC adapter.

Reads the Alsmart controller, maps raw values to the logical COOL-BENCH variables
and publishes one normalized sample to the local workflow service.

    python adapter/marks_adapter.py --fake     # test the plumbing, no controller
    python adapter/marks_adapter.py --blocks   # read once, print raw + decoded, exit
    python adapter/marks_adapter.py            # real controller

Read-only: never write to the controller from here.
"""

import argparse
import json
import random
import struct
import time
from datetime import datetime, timezone
from urllib.request import Request, urlopen

from pymodbus import ModbusException
from pymodbus.client import ModbusTcpClient

CONTROLLER_HOST = "127.0.0.1"
CONTROLLER_PORT = 502
UNIT_ID = 255

# The documented addresses below are 1-based; the wire is 0-based.
# Confirmed by the scan: documented 7287 (sentinel 1234) is wire 7286.
ADDRESS_OFFSET = 1

PERIOD_S = 0.5
STALE_AFTER_S = 3.0
HEARTBEAT_TIMEOUT_S = 3.0

SERVICE = "http://127.0.0.1:8765/api/telemetry"
STATE_CODES = {0: "INIT", 1: "NORMAL", 2: "DEFROST", 3: "FAULT"}  # provisional
FAULT_STATE = 3
WORD_ORDER = "big"

# Documented (1-based) addresses.
ADDR_VERSION = 5003       # major, minor, patch (16-bit each), then build (32-bit)
TEST_VALUE = 7287         # sentinel, should read 1234
ADDR_STATE = 7288         # 16-bit
ADDR_HEARTBEAT = 7289     # 16-bit, must tick; verify by running --blocks twice
ADDR_T_SUCTION = 7291     # float32 (2 registers)
ADDR_P_EVAP = 7293        # float32
ADDR_T_SAT = 7295         # float32
ADDR_SH = 7297            # float32
ADDR_VALVE = 7299         # 16-bit (NOT float32: 7300 is the alarm register)
ADDR_ALARM = 7300         # 16-bit
ADDR_DEFROST = 7301       # 16-bit
ADDR_SENSOR_OK = 7302     # 16-bit; check the map for whether 0 or 1 means OK
ADDR_SMV_POS = 7303         # float32 (2 registers: 7303-7304), 0-100%
ADDR_SMV_ENABLED = 7305     # 16-bit bool
ADDR_SMV_CFG_ERR = 7306     # 16-bit bool
ADDR_PHYS_SENSOR_OK = 7307  # 16-bit bool (physical sensor validity)
ADDR_SIM_MODE = 7308
ADDR_DEFROST_REQUEST = 7310  # 16-bit bool
ADDR_FAULT_REQUEST = 7311    # 16-bit bool
ADDR_RESET_REQUEST = 7312    # 16-bit bool
ADDR_P_COND = 7313          # float32 (2 registers: 7313-7314)
ADDR_T_LIQUID = 7315        # float32 (2 registers: 7315-7316)
ADDR_T_COND_SAT = 7317      # float32 (2 registers: 7317-7318)
ADDR_SUBCOOLING = 7319      # float32 (2 registers: 7319-7320)
ADDR_FAN_CMD = 7321         # UINT (16-bit)
ADDR_FAN_ACTIVE = 7322      # 16-bit bool
ADDR_EXP_SENSOR_OK = 7323   # 16-bit bool
ADDR_SUBCOOLING_OK = 7324
VALVE_SCALE = 1.0         # set to 0.1 etc. if the map says the valve is scaled
EXPECTED_APP_VERSION = None   # e.g. "7.8.0.123"

# Each block is (documented start, count). Documented 7290 (wire 7289) is
# unreadable, so the block is split around it. Blocks must start and end on
# whole-variable boundaries, or the controller answers "illegal data address".
# NOTE: (5003, 7) worked with offset 0 earlier. With offset 1 it reads wire
# 5002-5008; if that fails, give this block its own offset or check the map.
BLOCKS = [(5003, 7), (7286, 4), (7291, 18), (7310, 15)]  

PRESSURE_IS_GAUGE = False  # True: controller gives bar(g), convert to bar(a)
ATMOSPHERIC_BAR = 1.013

_last_hb = None
_last_change = None


def read_registers(host, port, address, count) -> list[int]:
    """Read `count` holding registers starting at a documented address."""
    client = ModbusTcpClient(host=host, port=port, timeout=3)
    if not client.connect():
        raise ConnectionError(f"Failed to connect to Modbus server at {host}:{port}")
    try:
        rr = client.read_holding_registers(
            address=address - ADDRESS_OFFSET, count=count, device_id=UNIT_ID
        )
        if rr.isError():
            raise IOError(f"Modbus read error at register {address}: {rr}")
        return rr.registers
    except ModbusException as e:
        raise ConnectionError(f"Modbus failure at {host}:{port}, register {address}") from e
    finally:
        client.close()


def read_blocks(host, port, blocks) -> dict[int, int]:
    """Read all blocks over one connection; return {documented address: value}."""
    client = ModbusTcpClient(host=host, port=port, timeout=3)
    if not client.connect():
        raise ConnectionError(f"Failed to connect to Modbus server at {host}:{port}")
    values = {}
    try:
        for start, count in blocks:
            rr = client.read_holding_registers(
                address=start - ADDRESS_OFFSET, count=count, device_id=UNIT_ID
            )
            if rr.isError():
                raise IOError(f"Modbus read error at register {start} (count {count}): {rr}")
            values.update({start + i: v for i, v in enumerate(rr.registers)})
        return values
    except ModbusException as e:
        raise ConnectionError(f"Modbus failure at {host}:{port}") from e
    finally:
        client.close()


def scan(host, port, start, end, input_regs=False):
    """Read each register on its own and print the value or ERR. Read-only."""
    client = ModbusTcpClient(host=host, port=port, timeout=3)
    if not client.connect():
        raise ConnectionError(f"Failed to connect to {host}:{port}")
    read = client.read_input_registers if input_regs else client.read_holding_registers
    kind = "input" if input_regs else "holding"
    print(f"Scanning {kind} registers {start}-{end} (offset {ADDRESS_OFFSET})")
    try:
        for addr in range(start, end + 1):
            rr = read(address=addr - ADDRESS_OFFSET, count=1, device_id=UNIT_ID)
            print(f"  {addr}: " + (f"ERR ({rr})" if rr.isError() else str(rr.registers[0])))
    finally:
        client.close()


def to_u32(values, addr):
    a, b = values[addr], values[addr + 1]
    high, low = (a, b) if WORD_ORDER == "big" else (b, a)
    return (high << 16) | low


def to_f32(values, addr):
    return struct.unpack(">f", struct.pack(">I", to_u32(values, addr)))[0]


def check_heartbeat(hb: int) -> None:
    """Raise if the heartbeat register has not changed for HEARTBEAT_TIMEOUT_S."""
    global _last_hb, _last_change
    now = time.monotonic()
    if hb != _last_hb:
        _last_hb, _last_change = hb, now
    elif now - _last_change > HEARTBEAT_TIMEOUT_S:
        raise RuntimeError(f"Controller heartbeat frozen at {hb} for over {HEARTBEAT_TIMEOUT_S}s")


def app_version(values: dict) -> str:
    major, minor, patch = (values[ADDR_VERSION + i] for i in range(3))
    return f"{major}.{minor}.{patch}.{to_u32(values, ADDR_VERSION + 3)}"


def decode(values: dict) -> dict:
    p = to_f32(values, ADDR_P_EVAP)
    p_cond = to_f32(values, ADDR_P_COND)
    if PRESSURE_IS_GAUGE:
        p += ATMOSPHERIC_BAR
        p_cond += ATMOSPHERIC_BAR
    state = values[ADDR_STATE]
    return {
        "t_suction": to_f32(values, ADDR_T_SUCTION),
        "p_evap": p,
        "t_sat": to_f32(values, ADDR_T_SAT),
        "sh": to_f32(values, ADDR_SH),
        "valve": values[ADDR_VALVE] * VALVE_SCALE,
        "alarm": bool(values[ADDR_ALARM]),
        "fault": state == FAULT_STATE,
        "state": state,
        "defrost": bool(values[ADDR_DEFROST]),
        "defrost_request": bool(values[ADDR_DEFROST_REQUEST]),
        "sensor_ok": bool(values[ADDR_SENSOR_OK]),
        "fault_request": bool(values[ADDR_FAULT_REQUEST]),
        "reset_request": bool(values[ADDR_RESET_REQUEST]),
        "smv_pos": to_f32(values, ADDR_SMV_POS),
        "smv_enabled": bool(values[ADDR_SMV_ENABLED]),
        "smv_config_error": bool(values[ADDR_SMV_CFG_ERR]),
        "physical_sensor_valid": bool(values[ADDR_PHYS_SENSOR_OK]),
        "simulation_mode": bool(values[ADDR_SIM_MODE]),
        "p_cond": p_cond,
        "t_liquid": to_f32(values, ADDR_T_LIQUID),
        "t_cond_sat": to_f32(values, ADDR_T_COND_SAT),
        "subcooling": to_f32(values, ADDR_SUBCOOLING),
        "fan_cmd": int(values[ADDR_FAN_CMD]),
        "fan_active": bool(values[ADDR_FAN_ACTIVE]),
        "expansion_sensor_valid": bool(values[ADDR_EXP_SENSOR_OK]),
        "subcooling_valid": bool(values[ADDR_SUBCOOLING_OK]),
        "app_version": app_version(values),
    }


def read_controller(host, port) -> dict:
    started = time.monotonic()
    values = read_blocks(host, port, BLOCKS)
    read_s = time.monotonic() - started
    if read_s > STALE_AFTER_S:
        raise RuntimeError(f"Read took {read_s:.2f}s (limit {STALE_AFTER_S}s): too old to call live")
    if values[TEST_VALUE] != 1234:
        raise RuntimeError(f"Sentinel register {TEST_VALUE} is {values[TEST_VALUE]}, expected 1234: address map is off")
    hb = values[ADDR_HEARTBEAT]
    check_heartbeat(hb)
    sample = decode(values)
    sample["read_ms"] = round(read_s * 1000)
    sample["controller_clock"] = hb
    if EXPECTED_APP_VERSION and sample["app_version"] != EXPECTED_APP_VERSION:
        raise RuntimeError(f"App version {sample['app_version']} does not match expected {EXPECTED_APP_VERSION}")
    return sample


def fake_controller() -> dict:
    t_sat = -5.0
    t_suction = 3.0 + random.uniform(-0.05, 0.05)
    return {"t_suction": t_suction, "p_evap": 3.0, "t_sat": t_sat, "sh": t_suction - t_sat,
            "valve": 40.0, "state": 1, "defrost": False, "fault": False,
            "sensor_ok": True, "alarm": False, "app_version": "fake-adapter"}


def normalize(raw: dict | None, quality: str) -> dict:
    if raw and raw.get("state") is not None and raw.get("state") not in STATE_CODES:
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
        "STATE": STATE_CODES.get(raw.get("state"), "UNKNOWN"),
        "DEFROST_ACTIVE": bool(raw.get("defrost", False)),
        "DEFROST_REQUEST": bool(raw.get("defrost_request", False)),
        "FAULT_REQUEST": bool(raw.get("fault", False)),
        "RESET_REQUEST": bool(raw.get("reset", False)),
        "SENSOR_VALID": bool(raw.get("sensor_ok", False)),
        "ALARM_ACTIVE": bool(raw.get("alarm", False)),
        "SMV_POS": raw.get("smv_pos"),
        "SMV_ENABLED": bool(raw.get("smv_enabled", False)),
        "SMV_CONFIG_ERROR": bool(raw.get("smv_config_error", False)),
        "PHYSICAL_SENSOR_VALID": bool(raw.get("physical_sensor_valid", False)),
        "SIMULATION_MODE": bool(raw.get("simulation_mode", False)),
        "CONDENSING_PRESSURE": raw.get("p_cond"),
        "LIQUID_TEMPERATURE": raw.get("t_liquid"),
        "CONDENSING_SATURATION_TEMPERATURE": raw.get("t_cond_sat"),
        "SUBCOOLING": raw.get("subcooling"),
        "FAN_COMMAND": raw.get("fan_cmd"),
        "FAN_ACTIVE": bool(raw.get("fan_active", False)),
        "EXPANSION_SENSOR_VALID": bool(raw.get("expansion_sensor_valid", False)),
        "SUBCOOLING_VALID": bool(raw.get("subcooling_valid", False)),
        "APP_VERSION": raw.get("app_version") or "unknown",
    }


def publish(sample: dict, service: str) -> None:
    request = Request(service, data=json.dumps(sample).encode(),
                      headers={"Content-Type": "application/json"})
    with urlopen(request, timeout=2) as response:
        response.read()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--fake", action="store_true", help="publish synthetic values labelled MOCK")
    parser.add_argument("--service", default=SERVICE, help="workflow telemetry URL")
    parser.add_argument("--host", default=CONTROLLER_HOST, help="Modbus TCP host")
    parser.add_argument("--port", type=int, default=CONTROLLER_PORT, help="Modbus TCP port")
    parser.add_argument("--id", action="store_true", help="read the controller app ID once, print it, and exit")
    parser.add_argument("--blocks", action="store_true", help="read BLOCKS once, print raw and decoded values, exit")
    parser.add_argument("--read", type=int, metavar="ADDR", help="read raw registers from documented ADDR, print them, exit")
    parser.add_argument("--count", type=int, default=1, help="how many registers to read with --read")
    parser.add_argument("--period", type=float, default=PERIOD_S, help="publish interval in seconds")
    parser.add_argument("--scan", nargs=2, type=int, metavar=("START", "END"),
                        help="read each register in START..END individually")
    parser.add_argument("--input", action="store_true",
                        help="use input registers (function 4) instead of holding (function 3)")
    args = parser.parse_args()

    if args.read is not None:
        regs = read_registers(args.host, args.port, args.read, args.count)
        print(f"Connected to {args.host}:{args.port}")
        for i, value in enumerate(regs):
            print(f"  register {args.read + i}: {value}")
        return

    if args.id:
        regs = read_registers(args.host, args.port, 5002, 2)
        print(f"Connected to {args.host}:{args.port}")
        for i, value in enumerate(regs):
            print(f"Register {5002 + i}: {value}")
        return

    if args.blocks:
        values = read_blocks(args.host, args.port, BLOCKS)
        print(f"Connected to {args.host}:{args.port}")
        print("Raw registers:")
        for addr in sorted(values):
            print(f"  {addr}: {values[addr]}")
        print("Decoded:")
        print(decode(values))
        return

    if args.scan:
        scan(args.host, args.port, args.scan[0], args.scan[1], input_regs=args.input)
        return

    period = args.period
    next_tick = time.monotonic()
    print(f"Publishing to {args.service} every {period}s. Ctrl+C to stop.")
    while True:
        next_tick += period
        delay = next_tick - time.monotonic()
        if delay > 0:
            time.sleep(delay)
        else:
            next_tick = time.monotonic()  # running late: don't catch up in a burst
        
        try:
            if args.fake:
                sample = normalize(fake_controller(), "MOCK")
            else:
                sample = normalize(read_controller(args.host, args.port), "LIVE_VALID")
        except Exception as exc:  # any read failure must be visible, never a silent old value
            print(f"Read failed: {exc}")
            sample = normalize(None, "DISCONNECTED")
        print(f"[{sample['transport_quality']}] "
            f"STATE={sample['STATE']} "
            f"T_SUCTION={sample['T_SUCTION']} "
            f"P_EVAP={sample['P_EVAP']} "
            f"T_SAT={sample['T_SAT']} "
            f"SH={sample['SH']} "
            f"VALVE={sample['VALVE_CMD']} "
            f"DEFROST={sample['DEFROST_REQUEST']} "
            f"ALARM={sample['ALARM_ACTIVE']}\n "
            f"SENSOR_OK={sample['SENSOR_VALID']}"
            f" RESET_REQUEST={sample['RESET_REQUEST']}"
            )
        try:
            publish(sample, args.service)
        except OSError as exc:
            print(f"Workflow service not reachable ({exc}). Is 'npm start' running?")


if __name__ == "__main__":
    main()