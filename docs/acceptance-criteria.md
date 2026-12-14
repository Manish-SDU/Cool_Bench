# COOL-BENCH acceptance criteria V1.0

JP provided these criteria on 13 December 2026 as the V1.0 baseline for
application and physical validation using the current two-potentiometer
configuration. Further criteria for any expansion will be introduced separately.

## T01: Normal superheat

- Suction temperature: approximately -4 °C.
- Evaporating pressure: approximately 2.25 bar(a).
- Target superheat: 6 K.
- Acceptable superheat range: 4–8 K.
- Superheat calculation accuracy: ±1 K against the reference.
- State: NORMAL (1).
- Valve command: approximately 0% at the nominal operating point.
- Sensor validity: TRUE.
- Alarm: FALSE.
- Observation period: 3 seconds.

## T02: High superheat

- Increase suction temperature from -4 °C to +1 °C.
- Maintain pressure at approximately 2.25 bar(a).
- Expected superheat: approximately 11 K.
- Minimum superheat increase: 4 K.
- Minimum valve opening increase: 5 percentage points.
- Maximum response time: 5 seconds.
- Expected valve opening at the nominal test conditions: approximately 48–50%.
- State: NORMAL (1).
- Sensor validity: TRUE.
- Alarm: FALSE.

## T03: Defrost

- Initial state: NORMAL (1).
- Maximum time to enter DEFROST: 2 seconds.
- DEFROST state: 2.
- Valve command: 0%.
- Valve command tolerance: ±0.5 percentage points.
- Defrost duration: 35 ± 2 seconds.
- Automatic return to NORMAL.
- Observation period after returning to NORMAL: 5 seconds.
- Alarm: FALSE.

## General validation requirements

- Missing, invalid, stale or disconnected data must produce ERROR.
- Valid data that does not satisfy the acceptance criteria must produce FAIL.
- PASS should only be given when all mandatory checks are satisfied.

## JP's subsequent clarifications

These clarifications supplement the V1.0 criteria above.

### Input tolerances

- Normal suction temperature: -4 °C ± 0.5 °C.
- High-superheat suction temperature: +1 °C ± 0.5 °C.
- Evaporating pressure: 2.25 ± 0.05 bar(a).
- Maximum pressure variation during T02: 0.05 bar.
- Superheat calculation accuracy: ±1 K against the independent reference.

### Valve command

- Normal proportional regulation: valve command = 10 × (SH − 6), limited to
  0–100%.
- Valve command tolerance: ±2 percentage points against the calculated command.
- During DEFROST and FAULT: 0% ± 0.5 percentage points.
- The expected 48–50% opening during T02 is a nominal reference, not a fixed
  acceptance range. Calculate the expected opening using the actual superheat.

### Independent reference

- Use Markel's R513A pressure-temperature reference table with absolute pressure.
- Linearly interpolate between table values to calculate saturation temperature.
- SH_reference = T_suction − T_sat_reference.
- The supplied [R513A_PT_table.pdf](../R513A_PT_table.pdf) was received on
  14 December and its 26 printed bar(a) rows are now configured.
- The PDF spans -20 to +5 °C (1.52 to 3.83 bar(a)), highlighting -15 to -5 °C
  as the operating range. At 2.25 bar(a), T_sat = -10 °C and baseline SH = 6 K.
- Use the printed absolute-pressure values as supplied, not the gauge-pressure
  column or regenerated higher-precision values. No extrapolation is allowed.

### Communication and data freshness

- Polling interval: 250 ms.
- Stale-data limit: 1000 ms.
- Communication loss, invalid data or a heartbeat that stops updating for more
  than 1000 ms must produce ERROR.
- Heartbeat counter rollover must not be treated as a communication failure.

### T01 stability

During the 3-second observation period:

- Superheat variation: maximum 0.5 K peak-to-peak.
- Valve command variation: maximum 3 percentage points peak-to-peak.
- State remains NORMAL, sensors remain valid and no alarm is active.

### Recovery after defrost

For 5 continuous seconds after returning to NORMAL, verify:

- State = 1, DEFROST = FALSE, ALARM = FALSE, FAULT = FALSE and SENSOR_OK = TRUE.
- Valve command follows the normal superheat regulation.
- Communication and heartbeat remain valid.

The valve does not necessarily need to return to its previous opening because
its expected opening depends on the current superheat.

### Fault recovery

- Removing the sensor fault alone must not return the controller to NORMAL.
- A manual reset must be performed.
- After reset, verify NORMAL operation, valid sensors, no alarm and correct
  valve regulation.

### JP's confirmation (14 December, 16:52)

JP explicitly approved operator confirmation of pressing reset, followed by
verification of NORMAL, valid sensors and no active alarm. FAULT must remain
latched after the fault condition is removed and before reset is performed.
No additional Alsmart reset-functionality changes are required at this time.
This confirms the implemented F01 approach; it is not evidence that the
physical controller has passed the test.

JP also confirmed that Markel's prepared R513A pressure-temperature table can
be used and believed it was on Google Drive. The PDF was subsequently supplied,
checked and configured. The locally supplied thermodynamics PDF discusses the
older R-410A concept and is not the R513A reference.

The supplied PDF identifies its source as CoolProp `R513A.mix` dew-point
pressure and instructs linear interpolation. Its SHA-256 is
`462df6051946c76bcba9f10224440fd73d19a1fc9719d19f866511fad480fb8f`.
All 26 bar(a) points were compared exactly with the example configuration and
TypeScript reference. The PDF is retained in the repository as provenance.

## Implementation and remaining acceptance work (14 December)

The reference-file requirement is resolved. Confirm the defrost entry timing origin and signal mapping against
the deployed controller and retain timed traces through defrost and recovery.
Do not silently substitute the candidate mock table for the approved reference.

The current app implements these V1.0 numerical rules. New mock runs use them
with the supplied reference table but synthetic readings. Controller tests are
open without approval or a local configuration: built-in JP V1 rules are used,
and the first fresh controller sample supplies the version pinned for that run.
Optional local settings override the limits and expected version. Results remain
non-acceptance evidence; physical setup verification and formal sign-off are separate.
Historical evidence retains its
original configuration, including earlier v0.4 draft limits.

Marks's December 14 adapter update exposes active defrost at 7301, defrost
request at 7310, fault request at 7311 and reset request at 7312. Recovery uses
active defrost, not the request which may remain latched after automatic return
to NORMAL. A reset pulse may occur between 250 ms polls.

F01 records fault input, a subsequent reading with fault input removed and
FAULT/alarm still latched, operator confirmation that manual reset was
performed, then five continuous seconds of valid NORMAL regulation. The reset
confirmation is stored explicitly as operator evidence; the app does not claim
to have independently observed a reset pulse. JP has not specified a minimum
pre-reset latch-observation duration; the app records observed readings without
inventing one. Intentional sensor-invalid status is allowed only during F01's
fault/reset phases; malformed, stale or disconnected telemetry still gives ERROR.
