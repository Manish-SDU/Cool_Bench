"""Marks's controller-to-PC adapter (starter).

Reads the Alsmart controller, maps raw values to the logical COOL-BENCH variables
and publishes one normalized sample to the local workflow service.

    python adapter/marks_adapter.py --fake     # test the plumbing, no controller
    python adapter/marks_adapter.py --host HOST --id  # raw app-version words
    python adapter/marks_adapter.py --port 5020 --blocks --repeat  # diagnostic only
    python adapter/marks_adapter.py --mapped-blocks  # JP's map, diagnostic only
    python adapter/marks_adapter.py            # read and publish the mapped controller values

The map is a candidate and must still be confirmed against the controller. Never
write to the controller.
"""

import argparse
import json
import math
import random
import struct
import time
from datetime import datetime, timezone
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

CONTROLLER_HOST = "127.0.0.1" # IP address of the Modbus TCP controller
CONTROLLER_PORT = 502 # Usual Modbus TCP port; We can change if it is an incorrect port.
UNIT_ID = 255  # Modbus unit ID of the controller

SERVICE = "http://127.0.0.1:8765/api/telemetry"
PERIOD_S = 0.25
DIAGNOSTIC_BLOCKS = ((5001, 7), (6050, 27))
STALE_AFTER_S = 3.0
LIVE_STALE_AFTER_S = 1.0
STATE_CODES = {0: "INIT", 1: "NORMAL", 2: "DEFROST", 3: "FAULT"}  # provisional, baseline v0.2 section 3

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
ADDR_SMV_POS = 7303       # float32 (2 registers: 7303-7304), 0-100%
ADDR_SMV_ENABLED = 7305   # 16-bit bool
ADDR_SMV_CFG_ERR = 7306   # 16-bit bool
ADDR_PHYS_SENSOR_OK = 7307  # 16-bit bool (physical sensor validity)
ADDR_SIM_MODE = 7308      # 16-bit bool
ADDR_DEFROST_REQUEST = 7310  # 16-bit bool; distinct from defrost active
ADDR_FAULT_REQUEST = 7311    # 16-bit bool; distinct from controller state
ADDR_RESET_REQUEST = 7312    # 16-bit bool
VALVE_SCALE = 1.0         # set to 0.1 etc. if the map says the valve is scaled
EXPECTED_APP_VERSION = None   # e.g. "7.8.0.123"

# Each block is (documented start, count). Documented 7290 (wire 7289) is
# unreadable, so the block is split around it. Blocks must start and end on
# whole-variable boundaries, or the controller answers "illegal data address".
# NOTE: (5003, 7) worked with offset 0 earlier. With offset 1 it reads wire
# 5002-5008; if that fails, give this block its own offset or check the map.
FAN_BLOCK = (7313, 12)
MAPPED_BLOCKS = ((5003, 7), (7286, 4), (7291, 18), (7310, 3), FAN_BLOCK)

PRESSURE_IS_GAUGE = False  # True: controller gives bar(g), convert to bar(a)
ATMOSPHERIC_BAR = 1.013

_last_hb = None
_last_change = None


def create_modbus_client(host: str, port: int):
    try:
        from pymodbus.client import ModbusTcpClient
    except ImportError as exc:
        raise RuntimeError("Modbus reads require: python -m pip install -r adapter\\requirements.txt") from exc
    return ModbusTcpClient(host=host, port=port, timeout=2)


def validate_register_request(port: int, address: int, count: int, unit_id: int) -> None:
    if not 0 <= address <= 65535 or not 1 <= count <= 125 or address + count > 65536:
        raise ValueError("Invalid Modbus address or register count.")
    if not 0 <= unit_id <= 255 or not 1 <= port <= 65535:
        raise ValueError("Invalid Modbus unit ID or TCP port.")


def read_blocks(host: str, port: int, blocks: tuple[tuple[int, int], ...],
                unit_id: int = UNIT_ID, address_offset: int = 0) -> dict[int, int]:
    """Read diagnostic blocks on one connection; keys use the supplied addresses."""
    for address, count in blocks:
        validate_register_request(port, address + address_offset, count, unit_id)
    client = create_modbus_client(host, port)
    try:
        if not client.connect():
            raise ConnectionError(f"Failed to connect to Modbus server at {host}:{port}")
        values = {}
        for address, count in blocks:
            response = client.read_holding_registers(address=address + address_offset, count=count, device_id=unit_id)
            if response.isError():
                # Older firmware rejects the expansion block with Illegal Data Address.
                if blocks == MAPPED_BLOCKS and (address, count) == FAN_BLOCK and response.exception_code == 2:
                    continue
                raise OSError(f"Modbus read error at address {address + address_offset}: {response}")
            registers = response.registers
            if len(registers) != count or any(type(word) is not int or not 0 <= word <= 65535 for word in registers):
                raise ValueError(f"Invalid Modbus register response at address {address + address_offset}.")
            values.update({address + index: word for index, word in enumerate(registers)})
        return values
    finally:
        client.close()


def read_registers(host: str, port: int, address: int, count: int, unit_id: int = UNIT_ID) -> list[int]:
    """Read raw holding-register words without guessing their engineering encoding."""
    values = read_blocks(host, port, ((address, count),), unit_id)
    return [values[address + index] for index in range(count)]


def decode_candidate_float(values: dict[int, int], address: int, word_order: str) -> float:
    words = (values[address], values[address + 1])
    if word_order == "little":
        words = words[::-1]
    return struct.unpack(">f", struct.pack(">HH", *words))[0]


def decode_float(values: dict[int, int], address: int, word_order: str) -> float:
    value = decode_candidate_float(values, address, word_order)
    if not math.isfinite(value):
        raise ValueError(f"Non-finite float at register {address}.")
    return value


def decode_bool(values: dict[int, int], address: int) -> bool:
    value = values[address]
    if value not in (0, 1):
        raise ValueError(f"Invalid boolean value {value!r} at register {address}; expected 0 or 1.")
    return value == 1


def decode_expansion(values: dict[int, int], word_order: str) -> dict:
    if 7313 not in values:
        return {"FAN_ERROR": "Expansion registers 7313-7324 unavailable. Check the loaded Alsmart project."}
    try:
        sensors = decode_bool(values, 7323)
        valid = decode_bool(values, 7324)
        command = values[7321]
        if not 0 <= command <= 100:
            raise ValueError(f"Fan command {command} at 7321 is outside 0-100%.")
        return {"FAN": {
            "condensing_pressure_bar": decode_float(values, 7313, word_order) if sensors else None,
            "liquid_temperature_c": decode_float(values, 7315, word_order) if sensors else None,
            "condensing_temperature_c": decode_float(values, 7317, word_order) if sensors else None,
            "subcooling_k": decode_float(values, 7319, word_order) if sensors and valid else None,
            "fan_command_pct": command,
            "fan_active": decode_bool(values, 7322),
            "expansion_sensor_valid": sensors,
            "subcooling_valid": valid,
        }}
    except (ValueError, KeyError) as exc:
        return {"FAN_ERROR": f"Invalid expansion registers: {exc}"}


def diagnostic_blocks(host: str, port: int, unit_id: int, address_offset: int,
                      word_order: str, clock_address: int | None,
                      previous_clock: tuple[int, float] | None) -> tuple[dict, tuple[int, float] | None]:
    started = time.monotonic()
    values = read_blocks(host, port, DIAGNOSTIC_BLOCKS, unit_id, address_offset)
    finished = time.monotonic()
    elapsed = finished - started
    if elapsed > STALE_AFTER_S:
        raise TimeoutError(f"Modbus diagnostic read took {elapsed:.2f}s (limit {STALE_AFTER_S}s).")
    result = {
        "mode": "diagnostic only; candidate decoding is unverified and is not live telemetry",
        "address_offset": address_offset,
        "word_order": word_order,
        "read_ms": round(elapsed * 1000),
        "registers": values,
        "candidate_float32": {
            "T_SUCTION_6054": decode_candidate_float(values, 6054, word_order),
            "P_EVAP_6056_raw": decode_candidate_float(values, 6056, word_order),
            "VALVE_6063": decode_candidate_float(values, 6063, word_order),
        },
    }
    if clock_address is not None:
        words = (values[clock_address], values[clock_address + 1])
        if word_order == "little":
            words = words[::-1]
        clock = (words[0] << 16) | words[1]
        if previous_clock is None or clock != previous_clock[0]:
            previous_clock = (clock, finished)
        elif finished - previous_clock[1] > STALE_AFTER_S:
            raise TimeoutError(f"Candidate heartbeat {clock_address} unchanged for over {STALE_AFTER_S}s.")
        result["candidate_heartbeat"] = {"address": clock_address, "value": clock}
    return result, previous_clock


def mapped_diagnostic_blocks(host: str, port: int, unit_id: int, address_offset: int,
                             word_order: str, previous_heartbeat: tuple[int, float] | None
                             ) -> tuple[dict, tuple[int, float]]:
    started = time.monotonic()
    values = read_blocks(host, port, MAPPED_BLOCKS, unit_id, address_offset)
    finished = time.monotonic()
    if finished - started > STALE_AFTER_S:
        raise TimeoutError(f"Modbus diagnostic read took {finished - started:.2f}s (limit {STALE_AFTER_S}s).")
    if values[7287] != 1234:
        raise ValueError(f"Sentinel register 7287 is {values[7287]}, expected 1234: address map is off.")
    state = values[7288]
    if state not in STATE_CODES:
        raise ValueError(f"Unknown controller state code {state!r}; confirm the mapping.")
    heartbeat = values[7289]
    if previous_heartbeat is None or heartbeat != previous_heartbeat[0]:
        previous_heartbeat = (heartbeat, finished)
    elif finished - previous_heartbeat[1] > STALE_AFTER_S:
        raise TimeoutError(f"Heartbeat 7289 unchanged for over {STALE_AFTER_S}s.")
    build_words = (values[5006], values[5007])
    if word_order == "little":
        build_words = build_words[::-1]
    build = (build_words[0] << 16) | build_words[1]
    result = {
        "mode": "diagnostic only; mapping is unverified and is not live telemetry",
        "address_offset": address_offset,
        "word_order": word_order,
        "read_ms": round((finished - started) * 1000),
        "registers": values,
        "candidate_values": {
            **decode_expansion(values, word_order),
            "APP_VERSION": f"{values[5003]}.{values[5004]}.{values[5005]}.{build}",
            "HEARTBEAT": heartbeat,
            "STATE": STATE_CODES[state],
            "T_SUCTION": decode_candidate_float(values, 7291, word_order),
            "P_EVAP_raw": decode_candidate_float(values, 7293, word_order),
            "T_SAT": decode_candidate_float(values, 7295, word_order),
            "SH": decode_candidate_float(values, 7297, word_order),
            "VALVE_CMD_raw": values[7299],
            "ALARM_ACTIVE_raw": values[7300],
            "DEFROST_ACTIVE_raw": values[ADDR_DEFROST],
            "SENSOR_VALID_raw": values[7302],
            "SMV_POS": decode_candidate_float(values, ADDR_SMV_POS, word_order),
            "SMV_ENABLED_raw": values[ADDR_SMV_ENABLED],
            "SMV_CONFIG_ERROR_raw": values[ADDR_SMV_CFG_ERR],
            "PHYSICAL_SENSOR_VALID_raw": values[ADDR_PHYS_SENSOR_OK],
            "SIMULATION_MODE_raw": values[ADDR_SIM_MODE],
            "DEFROST_REQUEST_raw": values[ADDR_DEFROST_REQUEST],
            "FAULT_REQUEST_raw": values[ADDR_FAULT_REQUEST],
            "RESET_REQUEST_raw": values[ADDR_RESET_REQUEST],
        },
    }
    return result, previous_heartbeat


def read_controller(host: str, port: int, unit_id: int = UNIT_ID,
                    address_offset: int = -1, word_order: str = "big") -> dict:
    """Read one mapped controller sample; this adapter never writes to the PLC."""
    global _last_hb, _last_change

    started = time.monotonic()
    values = read_blocks(host, port, MAPPED_BLOCKS, unit_id, address_offset)
    finished = time.monotonic()
    elapsed = finished - started
    if elapsed > LIVE_STALE_AFTER_S:
        raise TimeoutError(f"Modbus live read took {elapsed:.2f}s (limit {LIVE_STALE_AFTER_S}s).")
    if values[7287] != 1234:
        raise ValueError(f"Sentinel register 7287 is {values[7287]}, expected 1234: address map is off.")

    state = values[ADDR_STATE]
    if state not in STATE_CODES:
        raise ValueError(f"Unknown controller state code {state!r}; confirm the mapping.")

    heartbeat = values[ADDR_HEARTBEAT]
    if _last_hb is None or heartbeat != _last_hb:
        _last_hb, _last_change = heartbeat, finished
    elif finished - _last_change > LIVE_STALE_AFTER_S:
        raise TimeoutError(
            f"Heartbeat {ADDR_HEARTBEAT} unchanged for over {LIVE_STALE_AFTER_S}s."
        )

    app_build_words = (values[5006], values[5007])
    if word_order == "little":
        app_build_words = app_build_words[::-1]
    app_build = (app_build_words[0] << 16) | app_build_words[1]
    pressure = decode_float(values, ADDR_P_EVAP, word_order)
    if PRESSURE_IS_GAUGE:
        pressure += ATMOSPHERIC_BAR
    result = {
        **decode_expansion(values, word_order),
        "t_suction": decode_float(values, ADDR_T_SUCTION, word_order),
        "p_evap": pressure,
        "t_sat": decode_float(values, ADDR_T_SAT, word_order),
        "sh": decode_float(values, ADDR_SH, word_order),
        "valve": values[ADDR_VALVE] * VALVE_SCALE,
        "state": state,
        "defrost": decode_bool(values, ADDR_DEFROST),
        "defrost_request": decode_bool(values, ADDR_DEFROST_REQUEST),
        "fault_request": decode_bool(values, ADDR_FAULT_REQUEST),
        "reset_request": decode_bool(values, ADDR_RESET_REQUEST),
        "sensor_ok": decode_bool(values, ADDR_SENSOR_OK),
        "alarm": decode_bool(values, ADDR_ALARM),
        "heartbeat": heartbeat,
        "smv_pos": decode_float(values, ADDR_SMV_POS, word_order),
        "smv_enabled": decode_bool(values, ADDR_SMV_ENABLED),
        "smv_config_error": decode_bool(values, ADDR_SMV_CFG_ERR),
        "physical_sensor_valid": decode_bool(values, ADDR_PHYS_SENSOR_OK),
        "simulation_mode": decode_bool(values, ADDR_SIM_MODE),
        "app_version": f"{values[5003]}.{values[5004]}.{values[5005]}.{app_build}",
    }
    if not 0 <= result["valve"] <= 100:
        raise ValueError(f"VALVE_CMD {result['valve']!r} is outside 0-100 percent.")
    if not 0 <= result["smv_pos"] <= 100:
        raise ValueError(f"SMV_POS {result['smv_pos']!r} is outside 0-100 percent.")
    if EXPECTED_APP_VERSION is not None and result["app_version"] != EXPECTED_APP_VERSION:
        raise ValueError(
            f"Controller application version {result['app_version']} does not match "
            f"expected {EXPECTED_APP_VERSION}."
        )
    return result


def fake_controller() -> dict:
    t_sat = -5.0
    t_suction = 3.0 + random.uniform(-0.05, 0.05)
    return {"t_suction": t_suction, "p_evap": 3.0, "t_sat": t_sat, "sh": t_suction - t_sat,
            "valve": 40.0, "state": 1, "defrost": False, "defrost_request": False,
            "fault_request": False, "reset_request": False,
            "sensor_ok": True, "alarm": False, "smv_pos": 40.0, "smv_enabled": True,
            "smv_config_error": False, "physical_sensor_valid": True, "simulation_mode": True,
            "heartbeat": None, "app_version": "fake-adapter"}


def normalize(raw: dict | None, quality: str) -> dict:
    if raw and raw.get("state") not in STATE_CODES:
        raise ValueError(f"Unknown controller state code {raw.get('state')!r}; update STATE_CODES.")
    raw = raw or {}
    return {
        **{key: raw[key] for key in ("FAN", "FAN_ERROR") if key in raw},
        "sample_received_at": datetime.now(timezone.utc).isoformat(),
        "transport_quality": quality,
        "T_SUCTION": raw.get("t_suction"),
        "P_EVAP": raw.get("p_evap"),
        "T_SAT": raw.get("t_sat"),
        "SH": raw.get("sh"),
        "VALVE_CMD": raw.get("valve"),
        "STATE": STATE_CODES.get(raw.get("state"), "INIT"),
        "DEFROST_ACTIVE": bool(raw.get("defrost", False)),
        "DEFROST_REQUEST": bool(raw.get("defrost_request", False)),
        "FAULT_REQUEST": bool(raw.get("fault_request", False)),
        "RESET_REQUEST": bool(raw.get("reset_request", False)),
        "HEARTBEAT": raw.get("heartbeat"),
        "SENSOR_VALID": bool(raw.get("sensor_ok", False)),
        "ALARM_ACTIVE": bool(raw.get("alarm", False)),
        "SMV_POS": raw.get("smv_pos"),
        "SMV_ENABLED": None if raw.get("smv_enabled") is None else bool(raw["smv_enabled"]),
        "SMV_CONFIG_ERROR": None if raw.get("smv_config_error") is None else bool(raw["smv_config_error"]),
        "PHYSICAL_SENSOR_VALID": None if raw.get("physical_sensor_valid") is None else bool(raw["physical_sensor_valid"]),
        "SIMULATION_MODE": None if raw.get("simulation_mode") is None else bool(raw["simulation_mode"]),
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
    modes.add_argument("--blocks", action="store_true", help="read candidate blocks as diagnostics; never publish them")
    modes.add_argument("--mapped-blocks", action="store_true", help="read JP's newer mapped blocks as diagnostics; never publish them")
    parser.add_argument("--service", default=SERVICE, help="workflow telemetry URL")
    parser.add_argument("--host", default=CONTROLLER_HOST, help="Modbus TCP host")
    parser.add_argument("--port", type=int, default=CONTROLLER_PORT, help="Modbus TCP port")
    parser.add_argument("--unit-id", type=int, default=UNIT_ID, help="Modbus device ID (default 255; verify on controller)")
    modes.add_argument("--id", action="store_true", help="read six raw version words at 5001-5006 and exit")
    modes.add_argument("--read-address", type=int, help="read raw holding registers once and exit; no telemetry is published")
    parser.add_argument("--count", type=int, default=1, help="number of 16-bit words for --read-address")
    parser.add_argument("--address-offset", type=int, choices=(-1, 0), default=None,
                        help="add to documented addresses (default -1 for live/--mapped-blocks, otherwise 0)")
    parser.add_argument("--repeat", action="store_true", help="repeat block diagnostics until interrupted")
    parser.add_argument("--period", type=float, default=PERIOD_S, help="poll interval in seconds (default 0.25)")
    parser.add_argument("--word-order", choices=("big", "little"), default="big",
                        help="assumed candidate float32 and heartbeat word order for --blocks")
    parser.add_argument("--clock-address", type=int, help="optional candidate two-word heartbeat address inside --blocks")
    args = parser.parse_args()

    if not math.isfinite(args.period) or args.period <= 0:
        parser.error("--period must be a positive finite number")
    if args.repeat and not (args.blocks or args.mapped_blocks):
        parser.error("--repeat requires --blocks or --mapped-blocks")
    if args.clock_address is not None and (
        not args.blocks or not any(start <= args.clock_address and args.clock_address + 1 < start + count
                                   for start, count in DIAGNOSTIC_BLOCKS)
    ):
        parser.error("--clock-address requires --blocks and two words inside a diagnostic block")

    address_offset = args.address_offset if args.address_offset is not None else (-1 if args.mapped_blocks else 0)
    if args.blocks or args.mapped_blocks:
        previous_clock = None
        while True:
            started = time.monotonic()
            try:
                if args.mapped_blocks:
                    result, previous_clock = mapped_diagnostic_blocks(
                        args.host, args.port, args.unit_id, address_offset, args.word_order, previous_clock,
                    )
                else:
                    result, previous_clock = diagnostic_blocks(
                        args.host, args.port, args.unit_id, address_offset, args.word_order,
                        args.clock_address, previous_clock,
                    )
                print(json.dumps(result, allow_nan=False), flush=True)
            except (OSError, ValueError, KeyError, struct.error) as exc:
                if not args.repeat:
                    parser.exit(1, f"Diagnostic read failed: {exc}\n")
                print(f"Diagnostic read failed: {exc}", flush=True)
            if not args.repeat:
                return
            time.sleep(max(0, args.period - (time.monotonic() - started)))

    if args.id or args.read_address is not None:
        address = (5001 if args.id else args.read_address) + address_offset
        count = 6 if args.id else args.count
        try:
            regs = read_registers(args.host, args.port, address, count, args.unit_id)
        except Exception as exc:
            parser.exit(1, f"Register read failed: {exc}\n")
        print(json.dumps({"host": args.host, "port": args.port, "unit_id": args.unit_id,
                          "address": address, "registers": regs}))
        return

    print(f"Publishing to {args.service} every {args.period}s. Ctrl+C to stop.")
    service_receiving = False
    while True:
        started = time.monotonic()
        try:
            raw = fake_controller() if args.fake else read_controller(
                args.host, args.port, args.unit_id,
                args.address_offset if args.address_offset is not None else -1,
                args.word_order,
            )
            sample = normalize(raw, "MOCK" if args.fake else "LIVE_VALID")
        except Exception as exc:  # any read failure must be visible, never a silent old value
            print(f"Read failed: {exc}")
            sample = normalize(None, "DISCONNECTED")
        if sample["transport_quality"] == "DISCONNECTED":
            print("[DISCONNECTED] No controller readings available.", flush=True)
        else:
            print(
                f"[{sample['transport_quality']}] STATE={sample['STATE']} "
                f"T_SUCTION={sample['T_SUCTION']} P_EVAP={sample['P_EVAP']} "
                f"T_SAT={sample['T_SAT']} SH={sample['SH']} "
                f"VALVE_CMD={sample['VALVE_CMD']} DEFROST_ACTIVE={sample['DEFROST_ACTIVE']} "
                f"DEFROST_REQUEST={sample['DEFROST_REQUEST']} "
                f"FAULT_REQUEST={sample['FAULT_REQUEST']} RESET_REQUEST={sample['RESET_REQUEST']} "
                f"HEARTBEAT={sample['HEARTBEAT']} "
                f"ALARM_ACTIVE={sample['ALARM_ACTIVE']} SENSOR_VALID={sample['SENSOR_VALID']} "
                f"APP_VERSION={sample['APP_VERSION']} FAN={sample.get('FAN', sample.get('FAN_ERROR', 'unavailable'))}",
                flush=True,
            )
        try:
            publish(sample, args.service)
            if not service_receiving:
                print(f"[SERVICE_RECEIVED] Telemetry accepted by {args.service}. "
                      "Check Live controller readings in the local browser. Tests do not require approval.", flush=True)
            service_receiving = True
        except HTTPError as exc:
            service_receiving = False
            print(f"Workflow service rejected telemetry (HTTP {exc.code}): {exc.read().decode('utf-8', errors='replace')}")
        except (URLError, TimeoutError, OSError) as exc:
            service_receiving = False
            print(f"Workflow service request to {args.service} failed ({exc}). Check npm start, the URL and local network/proxy settings.")
        time.sleep(max(0, args.period - (time.monotonic() - started)))


if __name__ == "__main__":
    main()
