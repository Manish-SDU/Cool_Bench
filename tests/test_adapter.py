import unittest
<<<<<<< HEAD
from unittest.mock import patch

from adapter.marks_adapter import main, normalize
=======
from unittest.mock import MagicMock, patch

from adapter.marks_adapter import main, normalize, read_controller, read_registers
>>>>>>> 295c0d447ec801f15cb0e66c9e78c8c073ef7f4c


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
        for field in ("T_SUCTION", "P_EVAP", "T_SAT", "SH", "VALVE_CMD"):
            self.assertIsNone(sample[field])

<<<<<<< HEAD
=======
    def test_selected_connection_is_passed_to_reader(self):
        with patch("sys.argv", ["marks_adapter.py", "--host", "192.0.2.1", "--port", "1502", "--unit-id", "7"]), \
                patch("adapter.marks_adapter.read_controller", side_effect=OSError("offline")) as read, \
                patch("adapter.marks_adapter.publish"), \
                patch("adapter.marks_adapter.time.sleep", side_effect=KeyboardInterrupt), \
                patch("builtins.print"):
            with self.assertRaises(KeyboardInterrupt):
                main()
        read.assert_called_once_with("192.0.2.1", 1502, 7)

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

    def test_unverified_mapping_cannot_publish_live_measurements(self):
        with self.assertRaisesRegex(NotImplementedError, "Live mapping is incomplete"):
            read_controller("192.0.2.1", 502)


class RegisterReadTests(unittest.TestCase):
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

>>>>>>> 295c0d447ec801f15cb0e66c9e78c8c073ef7f4c

if __name__ == "__main__":
    unittest.main()
