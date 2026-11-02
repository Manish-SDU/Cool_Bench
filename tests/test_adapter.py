import unittest

from adapter.marks_adapter import DefrostPowerdownGuard, normalize


class DefrostPowerdownGuardTests(unittest.TestCase):
    def test_read_failure_outside_defrost_is_not_withheld(self):
        guard = DefrostPowerdownGuard()

        self.assertFalse(guard.observe_read_failure())

    def test_request_allows_powerdown_gap_until_normal_telemetry_returns(self):
        guard = DefrostPowerdownGuard(expected_window_s=4)
        guard.observe_sample({"defrost": True, "state": 1}, now=10)

        self.assertTrue(guard.observe_read_failure(now=11))
        self.assertTrue(guard.observe_read_failure(now=12))

        guard.observe_sample({"defrost": True, "state": 1}, now=20)
        self.assertFalse(guard.observe_read_failure(now=21))

    def test_defrost_state_also_starts_expected_powerdown(self):
        guard = DefrostPowerdownGuard(expected_window_s=4)
        guard.observe_sample({"defrost": False, "state": 2}, now=10)
        guard.observe_sample({"defrost": False, "state": 2}, now=14)

        self.assertFalse(guard.observe_read_failure(now=15))

    def test_powerdown_guard_expires_after_maximum_blackout_window(self):
        guard = DefrostPowerdownGuard(expected_window_s=4)
        guard.observe_sample({"defrost": True, "state": 1}, now=10)

        self.assertTrue(guard.observe_read_failure(now=11))
        self.assertFalse(guard.observe_read_failure(now=15))

    def test_request_does_not_suppress_later_unrelated_failures(self):
        guard = DefrostPowerdownGuard(expected_window_s=4)
        guard.observe_sample({"defrost": True, "state": 1}, now=10)

        self.assertFalse(guard.observe_read_failure(now=15))

    def test_failed_values_are_never_replaced_with_fabricated_measurements(self):
        sample = normalize(None, "DISCONNECTED")

        self.assertEqual(sample["transport_quality"], "DISCONNECTED")
        for field in ("T_SUCTION", "P_EVAP", "T_SAT", "SH", "VALVE_CMD"):
            self.assertIsNone(sample[field])


if __name__ == "__main__":
    unittest.main()
