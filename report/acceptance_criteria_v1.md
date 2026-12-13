# Appendix: COOL-BENCH acceptance criteria V1.0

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

## Implementation clarification needed

The supplied baseline does not define numerical tolerances for values described
as approximate, a stale-data time limit, the approved pressure-to-saturation
reference table, or what must be checked during the five-second recovery
observation. Confirm these with JP before turning them into mandatory verdict
thresholds. Also confirm the timing origin for the defrost entry deadline and
which signals must remain available during defrost.

The app's existing mock criteria are a previous draft, not this V1.0 baseline.
In particular, they use a 20–80% normal valve band, a 5 K minimum T02
superheat increase and an exact 0% defrost command. Those differ from the
values above and must not be presented as V1.0 acceptance logic.
