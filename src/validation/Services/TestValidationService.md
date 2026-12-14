# How the test service works

The public methods all follow the same order:

1. Check that the data and settings are usable. Otherwise return ERROR.
2. Check that the operator created the requested test conditions. Otherwise return ERROR.
3. Check the controller's response. Return PASS or FAIL, with reasons for failure.

## Normal superheat

Record the configured starting temperature and pressure within their tolerances for the baseline duration. The current draft targets −4 °C suction and 2.25 bar(a), producing about −10 °C saturation and 6 K SH. Check NORMAL state, the 4–8 K normal superheat band, the independent temperature/superheat calculations and the configured intermediate valve command.

## High superheat

Record the configured normal baseline first. The current draft raises suction temperature from −4 °C to +1 °C while keeping pressure near 2.25 bar(a), targeting roughly 6→11 K SH. Pressure must stay within tolerance of the configured starting pressure. The draft requires at least a 5 K SH increase and a 5-percentage-point valve-command increase within 5 seconds; verify both against the implemented PI controller before accepting them. A successful response may pass immediately. If no response has arrived and the recording ends before the deadline, return ERROR because the recording is incomplete. If the deadline is reached without the required response, return FAIL.

## Defrost

Record normal operation with the request released, then detect one accepted press. JP's intended request flag represents an accepted button press and must not retrigger while held. The powered-on T03 sequence is NORMAL → DEFROST → NORMAL with fresh telemetry. DEFROST lasts 35 seconds (30 seconds simulated active defrost plus 5 seconds simulated drip-off), with exactly 0% valve command, followed by a separate 5-second NORMAL observation. The software measures the combined DEFROST duration, not the internal phase split. The 2-second entry deadline and ±2-second duration tolerance are still proposed criteria, pending controller verification. Normal SH control/calculations are suspended during DEFROST. STATE, valve command, alarm status, sensor validity, suction temperature and pressure are intended to remain available; T_SAT and SH availability is not yet confirmed. The app accepts those two fields as unavailable only during DEFROST, but requires them during NORMAL baseline and recovery. Alarms and fault requests remain FAIL; invalid sensors and missing/stale required telemetry remain ERROR. A second accepted request or repeated DEFROST cycle is rejected. This checks reported state and command, not physical valve movement; Angelo separately verifies the pointer because there is no continuous position sensor. The exact deployed app version, signal mapping, live behavior and final acceptance limits remain pending. Gustavo says physical defrost can take up to 10 minutes; the 35-second sequence is a simulation proposal, not live timing approval.

## Settings

JP identifies the controller as a Danfoss AS-CX06 Pro+ running
`COOL_BENCH_DEV_V01`. The intended state codes are INIT=0, NORMAL=1, DEFROST=2
and FAULT=3; JP still needs to implement and verify them. `DEFROST_REQUEST`
comes from an accepted button press, `FAULT_REQUEST` from the physical fault
switch, and `SENSOR_VALID` reflects the required sensor checks.
`ALARM_ACTIVE` reports an active fault alarm; reset/latching behavior still
needs confirmation. The deployed application version/build ID and register
mapping are pending.

The app requires finite `T_SUCTION` and `P_EVAP` and a valid state/flag set
throughout T03. `T_SAT` and `SH` are required for NORMAL baseline and recovery,
but may be unavailable during DEFROST while the controller behavior is being
confirmed. Do not substitute values computed by the app for Alsmart outputs.

An otherwise healthy completed recording with less than the configured NORMAL
recovery duration is incomplete evidence (ERROR), not a controller failure.
An observed controller failure remains FAIL even when recovery evidence is short.

Use mapTestValidationSettings with the app's Criteria object, then pass the result to TestValidationService:

```ts
const settings = mapTestValidationSettings(config, mode);
const validator = new TestValidationService(settings);
```

The mode argument must be MOCK or LIVE. MOCK requires transport_quality = MOCK; LIVE requires LIVE_VALID. STALE and DISCONNECTED are never accepted. expectedControllerAppVersion comes from Criteria.controller_app_version, without a fallback. Missing or invalid expected-quality/version settings return ERROR.

The app's `liveTestCriteria` prepares controller-test criteria before constructing
the workflow. With no local configuration it uses the built-in JP V1 rules and
captures the first fresh sample's APP_VERSION. This is observation, not independent
build verification. A supplied configuration retains its expected version.
Approval is metadata, not permission to run; all runs remain non-acceptance evidence.

Both imports are available from the validation index. The mapper validates and copies the app configuration; it does not supply a second set of defaults. The service also copies its settings, so later changes to the original configuration do not change an existing service. Create a new service for a different configuration.

Starting conditions, tolerances, normal bands, T02 increases and deadlines, and T03 timings all come from Criteria. defrost_entry_timeout_ms replaces powerdown_entry_timeout_ms and maps to maximumEntryTimeMilliseconds; duration and tolerance bound the observed DEFROST interval. maximumReadingAgeMilliseconds and maximumReadingGapMilliseconds both use max_sample_age_ms and apply throughout T03 without blackout exceptions. setupTimeoutMilliseconds also comes from Criteria. The mapper does not approve a draft or grant physical acceptance.

The development configuration is an unapproved mock draft using R513A with a dew-point saturation reference, as the current working basis. Gustavo's revised reference table and final accepted test values still need review; the mock table must not be used for live acceptance. The 20-80% normal valve band is still provisional; the 5 K T02 superheat response and 5-percentage-point valve response within 5 seconds must be verified against the implemented PI control. The normal valve-command range is unconfirmed. The 3 K / 12 K values are operating limits for now, not automatic sensor faults or approved acceptance limits.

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
| STATE | INIT=0, NORMAL=1, DEFROST=2, FAULT=3 intended mapping | Normalize verified code to the state name |
| DEFROST_REQUEST | Accepted defrost-button press status | Boolean; no repeat while held |
| FAULT_REQUEST | Physical fault-switch status | Boolean |
| SENSOR_VALID | Required controller sensor validity | Boolean |
| ALARM_ACTIVE | Active controller fault alarm | Boolean; reset behavior pending |
| APP_VERSION | Deployed controller application version/build ID | String; value pending |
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
