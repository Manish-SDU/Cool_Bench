import io
import json
import struct
import unittest
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError, URLError

from adapter.marks_adapter import (
    MAPPED_BLOCKS, diagnostic_blocks, main, mapped_diagnostic_blocks, normalize, read_blocks,
    read_controller, read_registers,
)
from server.app import validate_sample


class PoweredOnDefrostAdapterTests(unittest.TestCase):
    def test_defrost_state_and_closed_valve_are_published(self):
        raw = {"state": 2, "defrost": True, "valve": 0, "sensor_ok": True,
               "app_version": "controller-test"}
        with patch("sys.argv", ["marks_adapter.py"]), \
                patch("adapter.marks_adapter.read_controller", return_value=raw), \
                patch("adapter.marks_adapter.publish") as publish, \
                patch("adapter.marks_adapter.time.sleep", side_effect=KeyboardInterrupt):
            with self.assertRaises(KeyboardInterrupt):
                main()
        sample = publish.call_args.args[0]
        self.assertEqual(sample["STATE"], "DEFROST")
        self.assertEqual(sample["VALVE_CMD"], 0)
        self.assertEqual(sample["transport_quality"], "LIVE_VALID")

    def test_read_failure_after_defrost_is_never_withheld(self):
        raw = {"state": 2, "defrost": True, "valve": 0}
        with patch("sys.argv", ["marks_adapter.py"]), \
                patch("adapter.marks_adapter.read_controller", side_effect=[raw, OSError("read lost")]), \
                patch("adapter.marks_adapter.publish") as publish, \
                patch("adapter.marks_adapter.time.sleep", side_effect=[None, KeyboardInterrupt]), \
                patch("builtins.print") as log:
            with self.assertRaises(KeyboardInterrupt):
                main()
        self.assertEqual(publish.call_count, 2)
        self.assertEqual(publish.call_args.args[0]["transport_quality"], "DISCONNECTED")
        log.assert_any_call("Read failed: read lost")

    def test_read_failure_outside_defrost_is_published(self):
        with patch("sys.argv", ["marks_adapter.py"]), \
                patch("adapter.marks_adapter.read_controller", side_effect=OSError("offline")), \
                patch("adapter.marks_adapter.publish") as publish, \
                patch("adapter.marks_adapter.time.sleep", side_effect=KeyboardInterrupt), \
                patch("builtins.print"):
            with self.assertRaises(KeyboardInterrupt):
                main()
        self.assertEqual(publish.call_args.args[0]["transport_quality"], "DISCONNECTED")

    def test_failed_values_are_never_replaced_with_fabricated_measurements(self):
        sample = normalize(None, "DISCONNECTED")
        for field in ("T_SUCTION", "P_EVAP", "T_SAT", "SH", "VALVE_CMD", "SMV_POS",
                      "SMV_ENABLED", "SMV_CONFIG_ERROR", "PHYSICAL_SENSOR_VALID", "SIMULATION_MODE"):
            self.assertIsNone(sample[field])
        self.assertFalse(sample["DEFROST_ACTIVE"])
        self.assertFalse(sample["RESET_REQUEST"])
        self.assertIsNone(sample["HEARTBEAT"])
        validate_sample(sample)

    def test_selected_connection_is_passed_to_reader(self):
        with patch("sys.argv", ["marks_adapter.py", "--host", "192.0.2.1", "--port", "1502", "--unit-id", "7", "--word-order", "little"]), \
                patch("adapter.marks_adapter.read_controller", side_effect=OSError("offline")) as read, \
                patch("adapter.marks_adapter.publish"), \
                patch("adapter.marks_adapter.time.sleep", side_effect=KeyboardInterrupt), \
                patch("builtins.print"):
            with self.assertRaises(KeyboardInterrupt):
                main()
        read.assert_called_once_with("192.0.2.1", 1502, 7, -1, "little")

    def test_mapping_errors_publish_disconnected_without_retrying_read(self):
        with patch("sys.argv", ["marks_adapter.py"]), \
                patch("adapter.marks_adapter.read_controller", return_value={"state": 99}) as read, \
                patch("adapter.marks_adapter.publish") as publish, \
                patch("adapter.marks_adapter.time.sleep", side_effect=KeyboardInterrupt), \
                patch("builtins.print"):
            with self.assertRaises(KeyboardInterrupt):
                main()
        read.assert_called_once()
        self.assertEqual(publish.call_args.args[0]["transport_quality"], "DISCONNECTED")

    def test_publisher_reports_quality_and_readings(self):
        raw = {"state": 1, "t_suction": -4.0, "p_evap": 2.25, "t_sat": -10.0,
               "sh": 6.0, "valve": 40, "defrost": False, "alarm": False,
               "sensor_ok": True, "app_version": "7.8.0.123"}
        with patch("sys.argv", ["marks_adapter.py"]), \
                patch("adapter.marks_adapter.read_controller", return_value=raw), \
                patch("adapter.marks_adapter.publish"), \
                patch("adapter.marks_adapter.time.sleep", side_effect=KeyboardInterrupt), \
                patch("sys.stdout", new_callable=io.StringIO) as output:
            with self.assertRaises(KeyboardInterrupt):
                main()
        line = output.getvalue()
        for expected in ("[LIVE_VALID]", "STATE=NORMAL", "T_SUCTION=-4.0", "P_EVAP=2.25",
                         "T_SAT=-10.0", "SH=6.0", "VALVE_CMD=40", "DEFROST_REQUEST=False",
                         "ALARM_ACTIVE=False", "SENSOR_VALID=True", "APP_VERSION=7.8.0.123"):
            self.assertIn(expected, line)

    def test_service_receipt_is_reported_once_and_after_recovery(self):
        with patch("sys.argv", ["marks_adapter.py", "--fake"]), \
                patch("adapter.marks_adapter.publish", side_effect=[None, URLError("service stopped"), None, None]), \
                patch("adapter.marks_adapter.time.sleep", side_effect=[None, None, None, KeyboardInterrupt]), \
                patch("sys.stdout", new_callable=io.StringIO) as output:
            with self.assertRaises(KeyboardInterrupt):
                main()
        lines = output.getvalue().splitlines()
        receipts = [i for i, line in enumerate(lines) if line.startswith("[SERVICE_RECEIVED]")]
        failures = [i for i, line in enumerate(lines) if "service stopped" in line]
        self.assertEqual(len(receipts), 2)
        self.assertEqual(len(failures), 1)
        self.assertLess(receipts[0], failures[0])
        self.assertLess(failures[0], receipts[1])

    def test_rejected_telemetry_never_reports_service_receipt(self):
        rejection = HTTPError("http://127.0.0.1:8765/api/telemetry", 400, "Bad sample", {}, io.BytesIO(b"invalid sample"))
        with patch("sys.argv", ["marks_adapter.py", "--fake"]), \
                patch("adapter.marks_adapter.publish", side_effect=rejection), \
                patch("adapter.marks_adapter.time.sleep", side_effect=KeyboardInterrupt), \
                patch("sys.stdout", new_callable=io.StringIO) as output:
            with self.assertRaises(KeyboardInterrupt):
                main()
        self.assertNotIn("[SERVICE_RECEIVED]", output.getvalue())
        self.assertIn("HTTP 400", output.getvalue())

    def test_disconnected_log_does_not_present_placeholder_as_state(self):
        with patch("sys.argv", ["marks_adapter.py"]), \
                patch("adapter.marks_adapter.read_controller", side_effect=OSError("offline")), \
                patch("adapter.marks_adapter.publish"), \
                patch("adapter.marks_adapter.time.sleep", side_effect=KeyboardInterrupt), \
                patch("sys.stdout", new_callable=io.StringIO) as output:
            with self.assertRaises(KeyboardInterrupt):
                main()
        self.assertIn("[DISCONNECTED] No controller readings available.", output.getvalue())
        self.assertNotIn("STATE=INIT", output.getvalue())


class RegisterReadTests(unittest.TestCase):
    def setUp(self):
        import adapter.marks_adapter as adapter
        adapter._last_hb = None
        adapter._last_change = None

    def client(self, registers):
        client = MagicMock()
        client.connect.return_value = True
        client.read_holding_registers.return_value.isError.return_value = False
        client.read_holding_registers.return_value.registers = registers
        return client

    def test_reads_requested_words_and_closes(self):
        client = self.client([123, 456])
        with patch("adapter.marks_adapter.create_modbus_client", return_value=client):
            self.assertEqual(read_registers("192.0.2.1", 502, 6054, 2, 7), [123, 456])
        client.read_holding_registers.assert_called_once_with(address=6054, count=2, device_id=7)
        client.close.assert_called_once()

    def test_all_read_failures_close_client(self):
        for failure in ("connect", "protocol", "exception", "short", "invalid"):
            with self.subTest(failure=failure):
                client = self.client([123, 456])
                if failure == "connect":
                    client.connect.return_value = False
                elif failure == "protocol":
                    client.read_holding_registers.return_value.isError.return_value = True
                elif failure == "exception":
                    client.read_holding_registers.side_effect = OSError("read lost")
                elif failure == "short":
                    client.read_holding_registers.return_value.registers = [123]
                else:
                    client.read_holding_registers.return_value.registers = [123, -1]
                with patch("adapter.marks_adapter.create_modbus_client", return_value=client):
                    with self.assertRaises((OSError, ValueError)):
                        read_registers("192.0.2.1", 502, 6054, 2)
                client.close.assert_called_once()

    def test_invalid_requests_do_not_connect(self):
        for address, count in [(-1, 1), (65535, 2), (0, 0), (0, 126)]:
            with self.subTest(address=address, count=count), \
                    patch("adapter.marks_adapter.create_modbus_client") as create:
                with self.assertRaises(ValueError):
                    read_registers("192.0.2.1", 502, address, count)
                create.assert_not_called()

    def test_id_reads_marks_six_version_words_without_publishing(self):
        with patch("sys.argv", ["marks_adapter.py", "--id", "--address-offset", "-1"]), \
                patch("adapter.marks_adapter.read_registers", return_value=[1, 2, 3, 4, 5, 6]) as read, \
                patch("adapter.marks_adapter.publish") as publish, \
                patch("builtins.print"):
            main()
        read.assert_called_once_with("127.0.0.1", 502, 5000, 6, 255)
        publish.assert_not_called()

    def test_raw_probe_does_not_decode_or_publish(self):
        with patch("sys.argv", ["marks_adapter.py", "--read-address", "6054", "--count", "2"]), \
                patch("adapter.marks_adapter.read_registers", return_value=[123, 456]) as read, \
                patch("adapter.marks_adapter.publish") as publish, \
                patch("builtins.print"):
            main()
        read.assert_called_once_with("127.0.0.1", 502, 6054, 2, 255)
        publish.assert_not_called()

    def test_probe_failure_exits_nonzero(self):
        with patch("sys.argv", ["marks_adapter.py", "--id"]), \
                patch("adapter.marks_adapter.read_registers", side_effect=OSError("offline")), \
                patch("sys.stderr"):
            with self.assertRaises(SystemExit) as error:
                main()
        self.assertEqual(error.exception.code, 1)

    def test_multiple_blocks_use_one_connection_and_address_offset(self):
        client = self.client([123, 456])
        client.read_holding_registers.return_value.registers = [123, 456]
        with patch("adapter.marks_adapter.create_modbus_client", return_value=client):
            values = read_blocks("192.0.2.1", 502, ((5001, 2), (6050, 2)), 7, -1)
        self.assertEqual(values, {5001: 123, 5002: 456, 6050: 123, 6051: 456})
        self.assertEqual(client.read_holding_registers.call_count, 2)
        client.read_holding_registers.assert_any_call(address=5000, count=2, device_id=7)
        client.read_holding_registers.assert_any_call(address=6049, count=2, device_id=7)
        client.close.assert_called_once()

    def test_diagnostics_decode_candidates_and_detect_frozen_heartbeat(self):
        values = {address: 0 for address in range(5001, 5008)}
        values.update({address: 0 for address in range(6050, 6077)})
        for address, value in ((6054, -4.0), (6056, 2.25), (6063, 40.0)):
            values[address], values[address + 1] = struct.unpack(">HH", struct.pack(">f", value))
        values[6076] = 123
        with patch("adapter.marks_adapter.read_blocks", return_value=values), \
                patch("adapter.marks_adapter.time.monotonic", side_effect=[0, 0.1, 4, 4.1]):
            result, heartbeat = diagnostic_blocks("localhost", 502, 255, 0, "big", 6075, None)
            self.assertEqual(result["candidate_float32"]["P_EVAP_6056_raw"], 2.25)
            self.assertEqual(result["candidate_heartbeat"]["value"], 123)
            with self.assertRaisesRegex(TimeoutError, "heartbeat 6075 unchanged"):
                diagnostic_blocks("localhost", 502, 255, 0, "big", 6075, heartbeat)

    def test_repeated_diagnostics_never_publish_telemetry(self):
        with patch("sys.argv", ["marks_adapter.py", "--blocks", "--repeat"]), \
                patch("adapter.marks_adapter.diagnostic_blocks", return_value=({"mode": "diagnostic"}, None)), \
                patch("adapter.marks_adapter.publish") as publish, \
                patch("adapter.marks_adapter.time.sleep", side_effect=KeyboardInterrupt), \
                patch("builtins.print"):
            with self.assertRaises(KeyboardInterrupt):
                main()
        publish.assert_not_called()

    def test_jp_mapping_diagnostics_decode_readings_without_inventing_fault_input(self):
        values = {address: 0 for start, count in MAPPED_BLOCKS
                  for address in range(start, start + count)}
        values.update({5003: 1, 5004: 2, 5005: 3, 5006: 0, 5007: 42,
                       7287: 1234, 7288: 1, 7289: 5, 7299: 40, 7302: 1,
                       7305: 1, 7306: 0, 7307: 1, 7308: 1})
        for address, value in ((7291, -4.0), (7293, 2.25), (7295, -10.0),
                               (7297, 6.0), (7303, 55.5)):
            values[address], values[address + 1] = struct.unpack(">HH", struct.pack(">f", value))
        with patch("adapter.marks_adapter.read_blocks", return_value=values) as read, \
                patch("adapter.marks_adapter.time.monotonic", side_effect=[0, 0.1, 4, 4.1]):
            result, heartbeat = mapped_diagnostic_blocks("localhost", 502, 255, -1, "big", None)
            read.assert_called_with("localhost", 502, MAPPED_BLOCKS, 255, -1)
            decoded = result["candidate_values"]
            self.assertEqual(decoded["APP_VERSION"], "1.2.3.42")
            self.assertEqual(decoded["T_SUCTION"], -4.0)
            self.assertEqual(decoded["P_EVAP_raw"], 2.25)
            self.assertEqual(decoded["T_SAT"], -10.0)
            self.assertEqual(decoded["SH"], 6.0)
            self.assertEqual(decoded["VALVE_CMD_raw"], 40)
            self.assertEqual(decoded["SMV_POS"], 55.5)
            self.assertEqual(decoded["SMV_ENABLED_raw"], 1)
            self.assertEqual(decoded["SMV_CONFIG_ERROR_raw"], 0)
            self.assertEqual(decoded["PHYSICAL_SENSOR_VALID_raw"], 1)
            self.assertEqual(decoded["SIMULATION_MODE_raw"], 1)
            self.assertEqual(decoded["DEFROST_ACTIVE_raw"], 0)
            self.assertEqual(decoded["DEFROST_REQUEST_raw"], 0)
            self.assertEqual(decoded["FAULT_REQUEST_raw"], 0)
            self.assertEqual(decoded["RESET_REQUEST_raw"], 0)
            self.assertNotIn("FAULT_REQUEST", decoded)
            with self.assertRaisesRegex(TimeoutError, "Heartbeat 7289 unchanged"):
                mapped_diagnostic_blocks("localhost", 502, 255, -1, "big", heartbeat)

    def test_jp_mapping_rejects_bad_sentinel_and_never_publishes(self):
        values = {7287: 123}
        with patch("adapter.marks_adapter.read_blocks", return_value=values), \
                patch("adapter.marks_adapter.time.monotonic", side_effect=[0, 0.1]):
            with self.assertRaisesRegex(ValueError, "Sentinel register 7287"):
                mapped_diagnostic_blocks("localhost", 502, 255, -1, "big", None)
        with patch("sys.argv", ["marks_adapter.py", "--mapped-blocks"]), \
                patch("adapter.marks_adapter.mapped_diagnostic_blocks",
                      return_value=({"mode": "diagnostic only"}, (1, 0))) as read, \
                patch("adapter.marks_adapter.publish") as publish, \
                patch("builtins.print"):
            main()
        read.assert_called_once_with("127.0.0.1", 502, 255, -1, "big", None)
        publish.assert_not_called()

    @staticmethod
    def live_values(heartbeat=5, fault_state=1):
        values = {address: 0 for start, count in MAPPED_BLOCKS
                  for address in range(start, start + count)}
        values.update({
            5003: 7, 5004: 8, 5005: 0, 5006: 0, 5007: 42,
            7287: 1234, 7288: fault_state, 7289: heartbeat,
            7299: 40, 7300: 0, 7301: 1, 7302: 1,
            7305: 1, 7306: 0, 7307: 1, 7308: 1,
            7310: 1, 7311: 0, 7312: 1,
        })
        for address, value in ((7291, -4.0), (7293, 2.25), (7295, -10.0),
                               (7297, 6.0), (7303, 55.5)):
            values[address], values[address + 1] = struct.unpack(">HH", struct.pack(">f", value))
        return values

    def test_expansion_read_and_invalid_subcooling(self):
        for order in ("big", "little"):
            values = self.live_values()
            for address, value in ((7313, 10), (7315, 30), (7317, 37.4483), (7319, 7.4483)):
                words = struct.unpack(">HH", struct.pack(">f", value))
                values[address], values[address + 1] = words if order == "big" else words[::-1]
            values.update({7321: 50, 7322: 1, 7323: 1, 7324: 1})
            with patch("adapter.marks_adapter.read_blocks", return_value=values):
                def read():
                    sample = normalize(read_controller("localhost", 502, word_order=order), "LIVE_VALID")
                    validate_sample(sample)
                    return sample
                fan = read()["FAN"]
                self.assertEqual(fan["condensing_pressure_bar"], 10)
                self.assertEqual(fan["liquid_temperature_c"], 30)
                self.assertAlmostEqual(fan["condensing_temperature_c"], 37.4483, places=4)
                self.assertAlmostEqual(fan["subcooling_k"], 7.4483, places=4)
                self.assertEqual(fan["fan_command_pct"], 50)
                self.assertTrue(fan["fan_active"])
                values.update({7319: 0, 7320: 0})
                self.assertEqual(read()["FAN"]["subcooling_k"], 0)
                values[7324] = 0
                invalid = read()
                self.assertIsNone(invalid["FAN"]["subcooling_k"])
                invalid["FAN"]["subcooling_k"] = 0
                with self.assertRaisesRegex(ValueError, "subcooling_k"):
                    validate_sample(invalid)
                values[7323] = 0
                self.assertIsNone(read()["FAN"]["liquid_temperature_c"])
                for address, word in ((7321, 101), (7322, 2), (7323, 2), (7324, 2)):
                    with patch.dict(values, {address: word}):
                        self.assertIn(str(address), read()["FAN_ERROR"])

    def test_old_firmware_rejects_only_expansion_block(self):
        values = self.live_values()
        client = self.client([])
        def response(address, count, device_id):
            reply = MagicMock()
            reply.isError.return_value = address == 7312
            reply.exception_code = 2
            reply.registers = [values[address + 1 + i] for i in range(count)]
            return reply
        client.read_holding_registers.side_effect = response
        with patch("adapter.marks_adapter.create_modbus_client", return_value=client):
            sample = normalize(read_controller("localhost", 502), "LIVE_VALID")
        client.read_holding_registers.assert_any_call(address=7312, count=12, device_id=255)
        self.assertEqual(sample["T_SUCTION"], -4)
        self.assertNotIn("FAN", sample)
        self.assertIn("7313", sample["FAN_ERROR"])

    def test_live_reader_decodes_all_fields_and_distinct_requests(self):
        values = self.live_values(fault_state=3)
        with patch("adapter.marks_adapter.read_blocks", return_value=values) as read, \
                patch("adapter.marks_adapter.time.monotonic", side_effect=[0, 0.1]):
            raw = read_controller("localhost", 502, 255)
        read.assert_called_once_with("localhost", 502, MAPPED_BLOCKS, 255, -1)
        self.assertEqual(raw["app_version"], "7.8.0.42")
        self.assertEqual(raw["t_suction"], -4.0)
        self.assertEqual(raw["p_evap"], 2.25)
        self.assertEqual(raw["t_sat"], -10.0)
        self.assertEqual(raw["sh"], 6.0)
        self.assertEqual(raw["valve"], 40)
        self.assertEqual(raw["state"], 3)
        self.assertTrue(raw["defrost"])
        self.assertTrue(raw["defrost_request"])
        self.assertFalse(raw["fault_request"])
        self.assertTrue(raw["reset_request"])
        self.assertEqual(raw["heartbeat"], 5)
        sample = normalize(raw, "LIVE_VALID")
        self.assertEqual(sample["STATE"], "FAULT")
        self.assertTrue(sample["DEFROST_ACTIVE"])
        self.assertTrue(sample["DEFROST_REQUEST"])
        self.assertFalse(sample["FAULT_REQUEST"])
        self.assertTrue(sample["RESET_REQUEST"])
        self.assertEqual(sample["HEARTBEAT"], 5)
        validate_sample(sample)

    def test_live_reader_allows_explicit_address_offset(self):
        with patch("adapter.marks_adapter.read_blocks", return_value=self.live_values()) as read, \
                patch("adapter.marks_adapter.time.monotonic", side_effect=[0, 0.1]):
            read_controller("localhost", 502, 7, address_offset=0)
        read.assert_called_once_with("localhost", 502, MAPPED_BLOCKS, 7, 0)

    def test_live_reader_accepts_heartbeat_rollover(self):
        values = self.live_values(heartbeat=65535)
        next_values = self.live_values(heartbeat=0)
        with patch("adapter.marks_adapter.read_blocks", side_effect=[values, next_values]), \
                patch("adapter.marks_adapter.time.monotonic", side_effect=[0, 0.1, 0.2, 0.3]):
            self.assertEqual(read_controller("localhost", 502)["heartbeat"], 65535)
            self.assertEqual(read_controller("localhost", 502)["heartbeat"], 0)

    def test_live_reader_fails_on_frozen_heartbeat_and_slow_read(self):
        values = self.live_values()
        with patch("adapter.marks_adapter.read_blocks", return_value=values), \
                patch("adapter.marks_adapter.time.monotonic", side_effect=[0, 0.1, 1.1, 1.2]):
            read_controller("localhost", 502)
            with self.assertRaisesRegex(TimeoutError, "Heartbeat 7289 unchanged"):
                read_controller("localhost", 502)
        with patch("adapter.marks_adapter.read_blocks", return_value=values), \
                patch("adapter.marks_adapter.time.monotonic", side_effect=[0, 1.01]):
            with self.assertRaisesRegex(TimeoutError, "live read took"):
                read_controller("localhost", 502)

    def test_live_reader_rejects_nonfinite_float_and_non_boolean_register(self):
        values = self.live_values()
        values[7291], values[7292] = struct.unpack(">HH", struct.pack(">f", float("nan")))
        with patch("adapter.marks_adapter.read_blocks", return_value=values), \
                patch("adapter.marks_adapter.time.monotonic", side_effect=[0, 0.1]):
            with self.assertRaisesRegex(ValueError, "Non-finite float"):
                read_controller("localhost", 502)
        values = self.live_values()
        values[7311] = 2
        with patch("adapter.marks_adapter.read_blocks", return_value=values), \
                patch("adapter.marks_adapter.time.monotonic", side_effect=[0, 0.1]):
            with self.assertRaisesRegex(ValueError, "expected 0 or 1"):
                read_controller("localhost", 502)

    def test_http_rejection_is_reported_as_rejection_not_connection_failure(self):
        error = HTTPError("http://127.0.0.1:8765/api/telemetry", 400, "Bad Request", {},
                          io.BytesIO(json.dumps({"error": "invalid sample"}).encode()))
        with patch("sys.argv", ["marks_adapter.py", "--fake"]), \
                patch("adapter.marks_adapter.publish", side_effect=error), \
                patch("adapter.marks_adapter.time.sleep", side_effect=KeyboardInterrupt), \
                patch("builtins.print") as log:
            with self.assertRaises(KeyboardInterrupt):
                main()
        self.assertTrue(any("HTTP 400" in str(call) and "invalid sample" in str(call)
                            for call in log.call_args_list))


if __name__ == "__main__":
    unittest.main()
