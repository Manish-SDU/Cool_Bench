"""Marks's controller-to-PC adapter (starter).

Reads the Alsmart controller, maps raw values to the logical COOL-BENCH variables
and publishes one normalized sample to the local workflow service.

    python adapter/marks_adapter.py --fake     # test the plumbing, no controller
    python adapter/marks_adapter.py            # real controller (after read_controller is done)

Only read_controller() needs real work. Never write to the controller from here.
"""
from email import parser
import struct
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
ADDRESS_OFFSET = 1

PERIOD_S = 0.5  # polling interval
STALE_AFTER_S = 3.0  # read slower than this is considered stale  

SERVICE = "http://127.0.0.1:8765/api/telemetry"
STATE_CODES = {0: "INIT", 1: "NORMAL", 2: "DEFROST", 3: "FAULT"}  # provisional, baseline v0.2 section 3
WORD_ORDER = "big" 
ADDR_T_SUCTION = 6054   # STVar_RegulationTemperatureValue, float32  (alt: 41000)
ADDR_P_EVAP    = 6056   # STVar_SupplyPressureValue, float32         (alt: 41014)
ADDR_VALVE     = 6063   # STVar_ValvePositionValue, float32          (alt: 41012)
ADDR_ALARMS    = (6058, 6059, 6060, 6061)   # serious / high / medium / low
ADDR_SERIOUS = 6058
ADDR_CLOCK     = 6075   # STVar_ActualRTCTimeValue, used as the heartbeat
ADDR_VERSION   = 5003   # major, minor, patch, then build (32-bit) at 5006

ADDR_STATE     = None   # actual state code
ADDR_DEFROST   = None   # defrost active/requested, as the controller reports it
ADDR_SENSOR_OK = None   # sensor validity 
EXPECTED_APP_VERSION = None   # e.g. "7.8.0.123" 
SATURATION_FN = None          

BLOCKS = [(5001, 7), (6050, 27)] # List of registers from which the count starts and the count of registers to read. Each block is a tuple (start, count).

HEARTBEAT_TIMEOUT_S = 3.0
PRESSURE_IS_GAUGE = True  # If True, the pressure is in bar(g), otherwise in bar(a)
ATMOSPHERIC_BAR = 1.013  

_last_rtc = None
_last_change = None

def read_registers(host, port, address, count) -> list[int]:
    """Read registers from the Modbus TCP controller and return a list of values."""
    client = ModbusTcpClient(host= host, port=port, timeout=3)
    if not client.connect():
        raise ConnectionError(f"Failed to connect to Modbus server at {host}:{port}")
    try:
       rr = client.read_holding_registers(address=address - ADDRESS_OFFSET, count=count, device_id=UNIT_ID)
       if rr.isError():
           raise IOError(f"Modbus read error at register {address}: {rr}")
       return rr.registers
    except ModbusException as e:
        raise ConnectionError(f"Modbus failure at host {address}:{rr} ") from e
    finally:
        client.close()



def read_blocks(host, port, blocks) -> dict[int, int]:
    client = ModbusTcpClient(host= host, port=port, timeout=3)
    if not client.connect():
        raise ConnectionError(f"Failed to connect to Modbus server at {host}:{port}")
    values = {}
    try: 
        for start, count in blocks:
            rr = client.read_holding_registers(address=start - ADDRESS_OFFSET, count=count, device_id=255)
            if rr.isError():
                raise IOError(f"Modbus read error at register {start}: {rr}")
            values.update({start + i: value for i, value in enumerate(rr.registers)})
        return values
    except ModbusException as e:
        raise ConnectionError(f"Modbus failure at host {host}:{port} ") from e
    finally:    
        client.close()

def to_u32(values, addr):
    a, b = values[addr], values[addr + 1]
    if WORD_ORDER == "big":
        high, low = a, b
    else:
        high, low = b, a
    return (high << 16) | low

def to_f32(values, addr):
    raw = to_u32(values, addr)
    return struct.unpack(">f", struct.pack(">I", raw))[0]

def check_heartbeat(rtc: int) -> None:
    global _last_rtc, _last_change
    now = time.monotonic()
    if rtc != _last_rtc:
        _last_rtc, _last_change = rtc, now
    elif now - _last_change > HEARTBEAT_TIMEOUT_S:
        raise RuntimeError(f"Controller clock frozen at {rtc} for over {HEARTBEAT_TIMEOUT_S}s")

def app_version(values: dict) -> str:
    major, minor, patch = values[ADDR_VERSION], values[ADDR_VERSION + 1], values[ADDR_VERSION + 2]
    return f"{major}.{minor}.{patch}.{to_u32(values, ADDR_VERSION + 3)}"

def decode(values: dict) -> dict:
    p = to_f32(values, ADDR_P_EVAP)
    if PRESSURE_IS_GAUGE:
        p += ATMOSPHERIC_BAR
    t_suction = to_f32(values, ADDR_T_SUCTION)
    out = {
        "t_suction": t_suction,
        "p_evap": p,
        "valve": to_f32(values, ADDR_VALVE),
        "alarm": any(values[a] for a in ADDR_ALARMS),
        "fault": bool(values[ADDR_SERIOUS]),
        "app_version": app_version(values),
    }
    if ADDR_STATE is not None:
        out["state"] = values[ADDR_STATE]
    else:
        out["state"] = 0  # temporary default while state register is unmapped
    if SATURATION_FN:
        out["t_sat"] = SATURATION_FN(p)
        out["sh"] = t_suction - out["t_sat"]
    if ADDR_STATE is not None:
        out["state"] = values[ADDR_STATE]
    if ADDR_DEFROST is not None:
        out["defrost"] = bool(values[ADDR_DEFROST])
    if ADDR_SENSOR_OK is not None:
        out["sensor_ok"] = bool(values[ADDR_SENSOR_OK])
    return out

def read_controller(host, port) -> dict:
    started = time.monotonic()
    values = read_blocks(host, port, BLOCKS)
    read_s = time.monotonic() - started
    if read_s > STALE_AFTER_S:
        raise RuntimeError(f"Read took {read_s:.2f}s (limit {STALE_AFTER_S}s): too old to call live")
    clock = to_u32(values, ADDR_CLOCK)
    check_heartbeat(clock)
    sample = decode(values)
    sample["read_ms"] = round(read_s * 1000)
    sample["controller_clock"] = clock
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
    parser.add_argument("--blocks", action="store_true", help="read BLOCKS once, print raw and decoded values, exit")
    parser.add_argument("--read", type=int, metavar="ADDR", help="read raw registers from ADDR, print them, exit")
    parser.add_argument("--count", type=int, default=1, help="how many registers to read with --read")
    parser.add_argument("--period", type=float, default=PERIOD_S, help="publish interval in seconds")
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

    period = args.period
    next_tick = time.monotonic()
    print(f"Publishing to {args.service} every {period}s. Ctrl+C to stop.")
    while True:
        next_tick += period
        delay = next_tick - time.monotonic()
        if delay > 0:
            time.sleep(delay)
        else:
            next_tick = time.monotonic()   # running late: don't catch up in a burst

        try:
            sample = normalize(fake_controller(), "MOCK") if args.fake else normalize(read_controller(args.host, args.port), "LIVE_VALID")
        except Exception as exc:  # any read failure must be visible, never a silent old value
            print(f"Read failed: {exc}")
            sample = normalize(None, "DISCONNECTED")
        try:
            publish(sample, args.service)
        except OSError as exc:
            print(f"Workflow service not reachable ({exc}). Is 'npm start' running?")
        


if __name__ == "__main__":
    main()
