import unittest
from unittest.mock import patch

from adapter.marks_adapter import main, normalize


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


if __name__ == "__main__":
    unittest.main()
