# How the test service works

The public methods all follow the same order:

1. Check that the data and settings are usable. Otherwise return ERROR.
2. Check that the operator created the requested test conditions. Otherwise return ERROR.
3. Check the controller's response. Return PASS or FAIL, with reasons for failure.

## Normal superheat

Record the configured starting temperature and pressure within their tolerances for the baseline duration. Check NORMAL state, the normal superheat band, the independent temperature/superheat calculations and the configured intermediate valve command.

## High superheat

Record the configured normal baseline first. Detect the temperature increase from the readings. Pressure must stay within tolerance of the configured starting pressure. Check that superheat and valve opening increase within the allowed time. A successful response may pass immediately: JP's v0.4 does not specify an additional response hold. If no response has arrived and the recording ends before the deadline, return ERROR because the recording is incomplete. If the deadline is reached without the required response, return FAIL.

## Defrost

<<<<<<< HEAD
Record normal operation with the button released, then detect one request. JP's powered-on clarification (5 November) supersedes the earlier blackout assumption: Alsmart reports NORMAL → DEFROST → NORMAL with fresh telemetry throughout. The 35-second DEFROST state includes 30 seconds of simulated active defrost and 5 seconds of drip-off, with exactly 0% valve command throughout both phases. The software observes the combined state duration, not the internal phase split. Check entry within the configured deadline and duration with the draft ±2 s tolerance. Only after NORMAL returns, observe another 5 s of recovery with normal valve control resumed. SH calculations and normal bands are evaluated in baseline and recovery, not during DEFROST. JP expects state, valve command, alarm status, sensor validity, temperature and pressure to remain readable. The current telemetry schema still requires finite sensor values and valid sensor status throughout; alarms and faults remain FAIL, invalid sensors and missing/stale telemetry remain ERROR. A second request or repeated DEFROST cycle is rejected. This checks reported state and command, not physical valve movement. Matús review, Alsmart implementation/live verification and engineering approval of limits remain pending.
=======
Record normal operation with the button released, then detect one request. JP's powered-on clarification (5 November) supersedes the earlier blackout assumption: Alsmart reports NORMAL → DEFROST → NORMAL with fresh telemetry throughout. The 35-second DEFROST state includes 30 seconds of simulated active defrost and 5 seconds of drip-off, with exactly 0% valve command throughout both phases. The software observes the combined state duration, not the internal phase split. Check entry within the configured deadline and duration with the draft ±2 s tolerance. Only after NORMAL returns, observe another 5 s of recovery with normal valve control resumed. SH calculations and normal bands are evaluated in baseline and recovery, not during DEFROST. JP expects state, valve command, alarm status, sensor validity, temperature and pressure to remain readable. The current telemetry schema still requires finite sensor values and valid sensor status throughout; alarms and faults remain FAIL, invalid sensors and missing/stale telemetry remain ERROR. A second request or repeated DEFROST cycle is rejected. This checks reported state and command, not physical valve movement. Matús's review fixes are merged; agreement on reported versus computed T_SAT/SH, Alsmart implementation/live verification and engineering approval of limits remain pending.
>>>>>>> 295c0d447ec801f15cb0e66c9e78c8c073ef7f4c

## Settings

Marks's 9 November register list supplies no controller `T_SAT` or `SH` registers:
he reports that both need computing. The current input contract still requires
finite values for both throughout T03, although their calculations are skipped
during DEFROST. External computation is not wired in as controller telemetry:
using the same reference to generate and validate the values would not be an
independent controller-calculation check. JP/Matús must agree the signal contract
and test scope before this requirement changes.

An otherwise healthy completed recording with less than the configured NORMAL
recovery duration is incomplete evidence (ERROR), not a controller failure.
An observed controller failure remains FAIL even when recovery evidence is short.

Use mapTestValidationSettings with the app's Criteria object, then pass the result to TestValidationService:

```ts
const settings = mapTestValidationSettings(config, mode);
const validator = new TestValidationService(settings);
```

The mode argument must be MOCK or LIVE. MOCK requires transport_quality = MOCK; LIVE requires LIVE_VALID. STALE and DISCONNECTED are never accepted. expectedControllerAppVersion comes from Criteria.controller_app_version, without a fallback. Missing or invalid expected-quality/version settings return ERROR.

Both imports are available from the validation index. The mapper validates and copies the app configuration; it does not supply a second set of defaults. The service also copies its settings, so later changes to the original configuration do not change an existing service. Create a new service for a different configuration.

Starting conditions, tolerances, normal bands, T02 increases and deadlines, and T03 timings all come from Criteria. defrost_entry_timeout_ms replaces powerdown_entry_timeout_ms and maps to maximumEntryTimeMilliseconds; duration and tolerance bound the observed DEFROST interval. maximumReadingAgeMilliseconds and maximumReadingGapMilliseconds both use max_sample_age_ms and apply throughout T03 without blackout exceptions. setupTimeoutMilliseconds also comes from Criteria. Approval remains the responsibility of the app; the mapper does not approve a draft or enable live mode.

The development configuration is an unapproved mock draft. Its current R513A reference is provisional until the final refrigerant is confirmed; it must not be used for live acceptance. The normal 20-80% valve band is still provisional; the mapper preserves the configured value. The 3 K / 12 K protection thresholds are not acceptance limits until the team confirms them.

The settings type explains the required durations, tolerances and ranges. The named pressure-temperature table must come from a separate agreed refrigerant reference. The service interpolates between neighbouring points and refuses to extrapolate outside the table. Missing or invalid settings produce ERROR; no example limits are silently used.

Do not build the independent reference table by copying Alsmart's reported saturation temperature. That would let an incorrect calculation validate itself. Mechatronics still needs to agree the refrigerant, absolute-pressure convention, reference/interpolation method and acceptance limits.

## Controller field names

Incoming controller fields use the document names directly:

| Field | Meaning | Unit |
| --- | --- | --- |
| T_SUCTION | Suction temperature | Celsius |
| P_EVAP | Evaporating pressure | bar(a) |
| T_SAT | Reported saturation temperature | Celsius |
| SH | Reported superheat | Kelvin difference |
| VALVE_CMD | Commanded valve opening | Percent |
| STATE | INIT, NORMAL, DEFROST or FAULT | State name |
| DEFROST_REQUEST | Defrost-request status | Boolean |
| FAULT_REQUEST | Fault-switch status | Boolean |
| SENSOR_VALID | Controller sensor-validity status | Boolean |
| ALARM_ACTIVE | Controller alarm status | Boolean |
| APP_VERSION | Controller program version | String |
| transport_quality | MOCK, LIVE_VALID, STALE or DISCONNECTED | Quality name |

The processor, sample types and test service use these same names. The receipt/recording timestamps and readingValidationResult remain local application metadata. Reference-table configuration retains its existing pressureBarAbsolute and saturationTemperatureCelsius entry names.

## Additional reading fields

- receivedAtMilliseconds: PC time when the adapter received a fresh reading.
- recordedAtMilliseconds: PC time when the application recorded that reading.
- DEFROST_REQUEST: current status of the physical defrost-request input.

Both times are milliseconds since Unix epoch, using the same PC clock. Their difference checks age at collection; the difference between neighbouring recorded times checks observation gaps. Neither timestamp should be refreshed when replaying old or cached data. The adapter reports lost connections as DISCONNECTED even during DEFROST. These timestamps do not prove that the controller itself is updating internally.

STATE uses the document names INIT, NORMAL, DEFROST and FAULT. The adapter must normalize the verified controller codes to these names. A recording should contain the whole selected scenario. TestProgressService now collects it and decides when enough evidence exists; Workflow now forwards readings, ticks and cancellation to it and uses its stages and verdicts.

## Scope of this implementation

The three validate methods judge completed recordings. Use TestProgressService for a recording that is still arriving. They do not connect to Alsmart, operate the physical controls, save evidence or measure actual pointer position. Alarm/sensor-health/quality/version fields are now present and checked for their expected data types by the processor. The test service now enforces connection quality, sensor validity and the configured application version before judging controller behaviour. Wrong quality, invalid sensors or a version mismatch return ERROR. With usable data, ALARM_ACTIVE, FAULT_REQUEST or STATE = FAULT return FAIL during T01-T03, including their baseline and recovery periods. Data-quality errors take precedence over controller failures. The separate F01 fault demonstration is outside these guided tests.

TestProgressService.cancel returns a completed ABORTED result. The three completed-recording methods return PASS, FAIL or ERROR.

Test settings used for development must be labelled as mock settings. A development PASS is not evidence of live hardware acceptance. Sampling frequency and timing tolerances must be agreed together, since state transitions are only visible when a sample is recorded.

## Test progress

TestProgressService prepares a recording for one selected T01, T02 or T03 run. It is exported with ITestProgressService, TestScenario, TestStage and TestValidationProgress from the validation index. Workflow now delegates test progress and verdicts to it while retaining the existing UI-facing run object and operator instructions.

```ts
const settings = mapTestValidationSettings(config, mode);
const progress = new TestProgressService("T02", settings);
const processor = new ReadingProcessingService();
const reading = processor.process(bridgeSample);
const state = progress.addReading(reading);
```

Call addReading when a processed reading arrives and tick regularly even when no reading arrives. A new service instance represents a new run. Both methods accept an optional current time in milliseconds for deterministic mock tests; it must use the same PC clock as the recording timestamps.

- RUNNING contains stage and message, without a final verdict.
- COMPLETED contains the final result: PASS, FAIL, ERROR or ABORTED.
- SETUP waits for starting temperature, pressure, NORMAL and a released defrost request.
- BASELINE collects the configured duration of consecutive correct starting inputs. Leaving the input range resets collection without extending the setup deadline. At least three distinct fresh readings are required.
- T01 evaluates the accepted baseline. T02 and T03 then wait in STIMULUS for the operator action, with a separate setup timeout.
- T02 enters RESPONSE only when the measured temperature increase is detected. It compares changes against the last accepted baseline reading and supports gradual knob adjustment before that step. An on-time successful response completes immediately without a hold.
- T03 observes a single request, enters its DEFROST stage on the first reported DEFROST sample, checks the 0% valve command, times the interval to the first reported NORMAL sample, and collects the recovery hold. It does not check normal SH control during DEFROST or prove physical valve movement.

Missing, stale, malformed or out-of-order readings remain ERROR throughout all tests, including DEFROST. Faults, alarms and out-of-bounds valve commands remain FAIL in these guided non-fault tests. Fresh data with no T02 response or T03 DEFROST entry before its deadline is FAIL. A nonzero valve command during DEFROST, incorrect state sequence or duration, or failed NORMAL recovery is FAIL. An operator who never establishes setup or performs the requested action receives ERROR. Incomplete setup, response observation or recovery is RUNNING while its applicable deadlines remain valid.

getReadings returns a copy of the stored readings, including initial adjustments and the reading that caused a terminal data error. Repeated cached timestamps are checked for status/quality but do not count as fresh observations. Completed runs stop accepting readings; later tick, addReading or cancel calls preserve the final result.

testStartIndex and baselineEndIndex refer to the full getReadings array. They identify the first and last readings of the accepted input baseline, retaining all baseline samples rather than discarding its observation period. They remain null until a full baseline can be judged. A failed baseline still records its selected window. These markers let the later UI/database integration preserve setup evidence while identifying the recording used for the test.

checkReadings performs shared data-quality and fault checks without requiring a completed scenario. The batch T02 method optionally accepts baselineEndIndex relative to its supplied recording; TestProgressService supplies this so setup movement after the accepted baseline is not mistaken for an invalid baseline.

## Workflow integration

Workflow version 1.1.0 uses TestProgressService for the test rules and timers. applyProgress translates SETUP into the existing UI BASELINE stage, keeps operator instructions, and calls finish when the service returns a completed result. The existing run object continues through the same UI, evidence API and SQLite store. Workflow still checks the incoming transport shape so its Sample evidence remains compatible with CSV export. Healthy repeated timestamps are skipped; a repeated packet that terminates the run is retained as evidence.

Workflow.finish also calls TestProgressService.finish so external errors such as failed evidence saving stop both objects consistently. The progress service preserves an existing terminal result. App-level stage events record the stages returned to the app; an immediate response can advance through an intermediate internal stage within one update.

TestValidationResult now requires checks: TestValidationCheck[]. Every validation helper records the actual conditions it evaluated, including successful outcomes and failures. Unreached criteria are omitted. TestProgressService retains these outcomes across the run, preserves failures, and includes the list in both running snapshots and completed results. Workflow copies the list into run.checks, which the existing UI renders and the existing SQLite evidence JSON stores. Saving test-window markers and observation timestamps remains a separate next step.

## Individual check results

Each result contains verdict, reasons and checks. A check contains name, passed and reason, matching the app's existing Check shape. A false check means that condition was not met; it does not alone distinguish FAIL from ERROR. The existing verdict rules still make that distinction. An ABORTED run may contain successful checks for stages already observed, while unperformed stages have no entries.

The check list is created during the same comparisons that collect errors/failures. It is not reconstructed by searching error strings. Test settings, required fields, connection quality, sensor validity, application version, timing, reference coverage and controller status each have their own outcomes. Scenario checks add baseline conditions/calculations, T02 increases and their joint deadline, or T03 request/entry/sequence/command/duration/recovery results.

TestProgressService deduplicates entries by name. Later evidence can replace a passing entry with a failure, but a failure is never overwritten by a later pass. A passing baseline is retained when later steps time out or the operator cancels. A timeout records only criteria that have actually been judged; unreached recovery or defrost stages are not marked passed.

Workflow writes snapshots of the accumulated list to run.checks during running updates and completion. This preserves partial checks in SQLite checkpoints and interrupted-run recovery. No database schema or UI layout change is needed because both already support this shape.
