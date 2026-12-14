import type { ITestProgressService } from "../Interfaces/ITestProgressService.js";
import type { ControllerSample } from "../Types/ControllerSample.js";
import type { TestScenario } from "../Types/TestScenario.js";
import type { TestStage } from "../Types/TestStage.js";
import type { TestValidationCheck } from "../Types/TestValidationCheck.js";
import type { TestValidationProgress } from "../Types/TestValidationProgress.js";
import type { TestValidationResult } from "../Types/TestValidationResult.js";
import type { TestValidationSettings } from "../Types/TestValidationSettings.js";
import type { ValidControllerSample } from "../Types/ValidControllerSample.js";
import { TestValidationService } from "./TestValidationService.js";

export class TestProgressService implements ITestProgressService {
    private readonly settings: TestValidationSettings;
    private readonly validator: TestValidationService;
    private readonly readings: ControllerSample[] = [];
    private readonly checks: TestValidationCheck[] = [];
    private previous: ValidControllerSample | null = null;
    private stage: TestStage = "SETUP";
    private message = "Waiting for starting conditions.";
    private stageSince: number;
    private lastNow: number;
    private candidateStartIndex: number | null = null;
    private testStartIndex: number | null = null;
    private baselineEndIndex: number | null = null;
    private result: TestValidationResult | null = null;
    private lastHeartbeat: number | null = null;
    private heartbeatChangedAt: number | null = null;
    private manualResetConfirmed = false;

    constructor(
        private readonly scenario: TestScenario,
        settings: TestValidationSettings,
        private readonly startedAtMilliseconds = Date.now(),
    ) {
        if (!["T01", "T02", "T03", "F01"].includes(scenario)) throw new Error("Unknown test scenario.");
        if (scenario === "F01" && !settings.v1) throw new Error("Fault recovery requires V1 criteria.");
        if (!Number.isFinite(startedAtMilliseconds)) throw new Error("The test start time must be finite.");
        this.settings = structuredClone(settings);
        this.validator = new TestValidationService(this.settings);
        this.stageSince = startedAtMilliseconds;
        this.lastNow = startedAtMilliseconds;
    }

    addReading(reading: ControllerSample, now = Date.now()): TestValidationProgress {
        if (this.result) return this.getProgress();
        const sample = structuredClone(reading);
        this.readings.push(sample);
        const previous = this.previous;
        const duplicate = previous !== null && sample?.receivedAtMilliseconds === previous.receivedAtMilliseconds;
        const intentionalFault = this.scenario === "F01" && this.stage !== "SETUP" && this.stage !== "BASELINE" &&
            (this.stage !== "STIMULUS" || sample.FAULT_REQUEST === true);
        const checked = this.validator.checkReadings(previous && !duplicate ? [previous, sample] : [sample], intentionalFault);
        this.recordChecks(checked.checks);
        if (checked.verdict === "ERROR") return this.complete(checked);
        const valid = sample as ValidControllerSample;
        if (valid.recordedAtMilliseconds > now) return this.error("The reading was recorded in the future.", "Observation timestamp");
        if (now - valid.receivedAtMilliseconds > this.settings.maximumReadingAgeMilliseconds) {
            return this.error("Controller readings are missing or stale.", "Reading freshness");
        }
        if (this.settings.v1 && !duplicate) {
            if (valid.HEARTBEAT === undefined || valid.HEARTBEAT === null) return this.error("Controller heartbeat is unavailable.");
            if (this.lastHeartbeat !== valid.HEARTBEAT) {
                this.lastHeartbeat = valid.HEARTBEAT;
                this.heartbeatChangedAt = now;
            } else if (this.heartbeatChangedAt !== null && now - this.heartbeatChangedAt > this.settings.maximumReadingAgeMilliseconds) {
                return this.error("Controller heartbeat stopped updating.", "Controller heartbeat");
            }
        }
        const timed = this.tick(now);
        if (timed.status === "COMPLETED") return timed;
        if (checked.verdict !== "PASS") return this.complete(checked);
        if (duplicate) {
            this.readings.pop();
            return this.getProgress();
        }
        this.previous = valid;

        if (this.stage === "SETUP" || this.stage === "BASELINE") {
            return this.collectBaseline(valid);
        }
        if (this.scenario === "F01") return this.observeFaultRecovery(valid, now);
        if (this.scenario === "T02") return this.observeHighSuperheat(valid);
        return this.observeDefrost(valid, previous);
    }

    tick(now = Date.now()): TestValidationProgress {
        if (this.result) return this.getProgress();
        if (!Number.isFinite(now) || now < this.lastNow) return this.error("The application clock is invalid or moved backwards.", "Application clock");
        this.recordCheck("Application clock", true, "Application time is finite and has not moved backwards.");
        this.lastNow = now;
        const lastReceived = this.previous?.receivedAtMilliseconds ?? this.startedAtMilliseconds;
        if (now - lastReceived > this.settings.maximumReadingAgeMilliseconds) {
            return this.error("Controller readings are missing or stale.", "Reading freshness");
        }
        if (this.settings.v1 && this.heartbeatChangedAt !== null &&
            now - this.heartbeatChangedAt > this.settings.maximumReadingAgeMilliseconds) {
            return this.error("Controller heartbeat stopped updating.", "Controller heartbeat");
        }
        if ((this.stage === "SETUP" || this.stage === "BASELINE") && now - this.startedAtMilliseconds > this.settings.setupTimeoutMilliseconds) {
            return this.error("Starting conditions were not established before the setup timeout.", "Setup deadline");
        }
        if (this.stage === "STIMULUS" && now - this.stageSince > this.settings.setupTimeoutMilliseconds) {
            return this.error("The required operator action was not observed before the setup timeout.", "Operator action deadline");
        }
        if (this.stage === "RESPONSE" && this.scenario !== "F01") {
            const limit = this.scenario === "T02"
                ? this.settings.highSuperheat.maximumResponseTimeMilliseconds
                : this.settings.defrost.maximumEntryTimeMilliseconds;
            if (now - this.stageSince > limit) {
                if (this.scenario === "T02") {
                    if (!this.checks.some(check => check.name === "Superheat increase")) this.recordCheck("Superheat increase", false, "The required superheat increase was not observed before the deadline.");
                    if (!this.checks.some(check => check.name === "Valve opening increase")) this.recordCheck("Valve opening increase", false, "The required valve-opening increase was not observed before the deadline.");
                    this.recordCheck("Combined opening response", false, "Both required increases were not observed together before the deadline.");
                }
                return this.fail(
                    this.scenario === "T02" ? "The controller did not respond before the response deadline." : "The controller did not enter DEFROST before the entry deadline.",
                    this.scenario === "T02" ? "Response deadline" : "Defrost entry deadline",
                );
            }
        }
        if (this.stage === "DEFROST" && now - this.stageSince > this.settings.defrost.maximumDurationMilliseconds) {
            return this.fail("The controller did not return to NORMAL within the allowed defrost duration.", "Defrost duration");
        }
        return this.getProgress();
    }

    cancel(): TestValidationProgress {
        if (this.result) return this.getProgress();
        return this.complete({ verdict: "ABORTED", reasons: ["The operator cancelled the test."], checks: [] });
    }

    confirmManualReset(now: number): void {
        if (this.scenario !== "F01" || this.stage !== "RESET" || this.result) {
            throw new Error("Confirm manual reset only after fault removal has been observed while FAULT remains latched.");
        }
        if (!Number.isFinite(now) || now < this.lastNow) throw new Error("Invalid reset confirmation time.");
        this.manualResetConfirmed = true;
    }

    private observeFaultRecovery(sample: ValidControllerSample, now: number): TestValidationProgress {
        const rules = this.settings.v1;
        if (!rules) return this.error("Fault recovery requires V1 criteria.");
        if (sample.VALVE_CMD < 0 || sample.VALVE_CMD > 100) return this.fail("Valve command must remain between 0 and 100 percent.");
        if (sample.DEFROST_ACTIVE !== (sample.STATE === "DEFROST")) return this.fail("Defrost active flag disagrees with controller state.");
        if (sample.DEFROST_REQUEST || sample.DEFROST_ACTIVE) return this.fail("Defrost must remain off during fault recovery.");
        if (this.stage === "STIMULUS") {
            if (!sample.FAULT_REQUEST) return this.getProgress();
            this.move("RESPONSE", now, "Sensor fault requested; waiting for FAULT.");
        }
        if (this.stage === "RESPONSE") {
            if (sample.STATE !== "FAULT") return this.getProgress();
            if (!sample.ALARM_ACTIVE) return this.fail("FAULT must raise an alarm.");
            if (!sample.FAULT_REQUEST) return this.error("Fault input was removed before its active FAULT state was observed.");
            this.move("FAULT", now, "FAULT and alarm observed. Remove the sensor fault without resetting.");
        }
        if (this.stage === "FAULT") {
            if (sample.STATE !== "FAULT" || !sample.ALARM_ACTIVE) return this.fail("Removing the sensor fault must not automatically clear latched FAULT.");
            if (Math.abs(sample.VALVE_CMD) > rules.closed_valve_tolerance_pct) return this.fail("FAULT valve command is outside the closed-valve tolerance.");
            if (!sample.FAULT_REQUEST) {
                this.recordCheck("Fault latch", true, "A fresh reading still reports FAULT and alarm after FAULT_REQUEST was released.");
                this.move("RESET", now, "Fault removed; FAULT remains latched. Perform manual reset, release it, then confirm.");
            }
            return this.getProgress();
        }
        if (this.stage === "RESET") {
            if (sample.FAULT_REQUEST) return this.fail("Fault input must remain removed during reset.");
            if (sample.STATE === "FAULT") {
                if (!sample.ALARM_ACTIVE || Math.abs(sample.VALVE_CMD) > rules.closed_valve_tolerance_pct) return this.fail("Latched FAULT must keep its alarm and closed valve command.");
                return this.getProgress();
            }
            if (sample.STATE !== "NORMAL") return this.fail("Manual reset must recover to NORMAL.");
            if (!this.manualResetConfirmed) {
                this.message = "NORMAL observed. Confirm that you performed manual reset; the reset pulse is not required in telemetry.";
                return this.getProgress();
            }
            this.move("RECOVERY", now, "Operator-confirmed manual reset; observing NORMAL recovery.");
        }
        if (this.stage === "RECOVERY") {
            if (sample.RESET_REQUEST === true) return this.error("Release the reset input before observing recovery.");
            const result = this.validator.validateRecovery([sample]);
            this.recordChecks(result.checks);
            if (result.verdict !== "PASS") return this.complete(result);
            if (now - this.stageSince >= this.settings.defrost.minimumRecoveryDurationMilliseconds) {
                this.recordCheck("Manual reset evidence", true, "Operator confirmed performing reset; no claim of independently observing the short reset pulse.");
                this.recordCheck("Continuous fault recovery", true, "NORMAL, valid sensors, no fault/alarm and proportional regulation remained valid for the recovery hold.");
                return this.complete({ verdict: "PASS", reasons: ["Fault stayed latched after input removal; operator-confirmed manual reset restored continuous NORMAL regulation."], checks: [] });
            }
        }
        return this.getProgress();
    }

    finish(result: TestValidationResult): TestValidationProgress {
        if (this.result) return this.getProgress();
        return this.complete(result);
    }

    getProgress(): TestValidationProgress {
        if (this.result) {
            return {
                status: "COMPLETED", stage: "COMPLETE", result: structuredClone(this.result),
                testStartIndex: this.testStartIndex, baselineEndIndex: this.baselineEndIndex,
            };
        }
        return {
            status: "RUNNING", stage: this.stage, message: this.message,
            checks: structuredClone(this.checks),
            testStartIndex: this.testStartIndex, baselineEndIndex: this.baselineEndIndex,
        };
    }

    getReadings(): ControllerSample[] {
        return structuredClone(this.readings);
    }

    private collectBaseline(sample: ValidControllerSample): TestValidationProgress {
        if (!this.hasStartingInputs(sample) || sample.STATE !== "NORMAL" || sample.DEFROST_REQUEST) {
            this.candidateStartIndex = null;
            this.stage = "SETUP";
            this.message = "Waiting for starting conditions.";
            return this.getProgress();
        }
        if (this.candidateStartIndex === null) this.candidateStartIndex = this.readings.length - 1;
        this.stage = "BASELINE";
        this.message = "Collecting the normal baseline.";
        const baseline = this.readings.slice(this.candidateStartIndex);
        const first = baseline[0];
        if (!first || first.recordedAtMilliseconds === null) return this.error("The baseline start time is missing.");
        if (baseline.length < 3 || sample.recordedAtMilliseconds - first.recordedAtMilliseconds < this.settings.normalSuperheat.minimumDurationMilliseconds) {
            return this.getProgress();
        }
        this.testStartIndex = this.candidateStartIndex;
        this.baselineEndIndex = this.readings.length - 1;
        const result = this.validator.validateNormalSuperheat(baseline);
        this.recordChecks(result.checks);
        if (result.verdict !== "PASS") return this.complete(result);
        if (this.scenario === "T01") return this.complete(result);
        this.move("STIMULUS", sample.recordedAtMilliseconds,
            this.scenario === "T02" ? "Waiting for the temperature increase." : "Waiting for a new defrost request.");
        return this.getProgress();
    }

    private observeHighSuperheat(sample: ValidControllerSample): TestValidationProgress {
        const baseline = this.baselineEndIndex === null ? undefined : this.readings[this.baselineEndIndex];
        if (!baseline || baseline.T_SUCTION === null || baseline.SH === null || baseline.VALVE_CMD === null || this.testStartIndex === null || this.baselineEndIndex === null) {
            return this.error("The accepted baseline is missing.");
        }
        if (!this.hasStartingPressure(sample)) return this.settings.v1
            ? this.fail("Keep pressure at the configured starting pressure during T02.", "Pressure kept at target")
            : this.error("Keep pressure at the configured starting pressure during T02.", "Pressure kept at target");
        if (this.settings.v1) {
            const pressures = this.readings.slice(this.testStartIndex).map(reading => reading.P_EVAP!);
            if (Math.max(...pressures) - Math.min(...pressures) > this.settings.v1.high_pressure_variation_bar + 1e-9) {
                return this.fail("Pressure variation exceeded the T02 limit.", "T02 pressure variation");
            }
        }
        this.recordCheck("Pressure kept at target", true, "Pressure remains within its configured starting tolerance.");
        if (sample.STATE !== "NORMAL" || sample.DEFROST_REQUEST) {
            return this.fail("The controller must remain in NORMAL without a defrost request during T02.", "NORMAL response state");
        }
        this.recordCheck("NORMAL response state", true, "The response is in NORMAL with no defrost request.");
        const rules = this.settings.highSuperheat;
        const temperatureIncreased = this.settings.v1
            ? Math.abs(sample.T_SUCTION - (this.settings.initialConditions.temperatureCelsius + rules.minimumTemperatureIncreaseKelvin)) <= this.settings.initialConditions.temperatureToleranceCelsius + 1e-9
            : sample.T_SUCTION - baseline.T_SUCTION >= rules.minimumTemperatureIncreaseKelvin;
        if (this.stage === "STIMULUS" && temperatureIncreased) {
            this.recordCheck("Temperature increase observed", true, `Measured increase ${sample.T_SUCTION - baseline.T_SUCTION} K; minimum ${rules.minimumTemperatureIncreaseKelvin} K.`);
            this.move("RESPONSE", sample.recordedAtMilliseconds, "Waiting for the controller response.");
        }
        if (this.stage === "RESPONSE") {
            if (!temperatureIncreased) return this.error("Keep the increased temperature in place while observing the response.", "Temperature increase maintained");
            this.recordCheck("Temperature increase maintained", true, "The accepted temperature increase remains in place.");
            const superheatIncreased = sample.SH - baseline.SH >= rules.minimumSuperheatIncreaseKelvin;
            const valveIncreased = sample.VALVE_CMD - baseline.VALVE_CMD >= rules.minimumValveOpeningIncreasePercent;
            if (superheatIncreased) this.recordCheck("Superheat increase", true, `Observed increase ${sample.SH - baseline.SH} K; minimum ${rules.minimumSuperheatIncreaseKelvin} K.`);
            if (valveIncreased) this.recordCheck("Valve opening increase", true, `Observed increase ${sample.VALVE_CMD - baseline.VALVE_CMD} percentage points; minimum ${rules.minimumValveOpeningIncreasePercent}.`);
            if (superheatIncreased && valveIncreased) {
                return this.complete(this.validator.validateHighSuperheat(
                    this.readings.slice(this.testStartIndex), this.baselineEndIndex - this.testStartIndex,
                ));
            }
        }
        return this.getProgress();
    }

    private observeDefrost(sample: ValidControllerSample, previous: ValidControllerSample | null): TestValidationProgress {
        const pressed = sample.DEFROST_REQUEST && previous !== null && !previous.DEFROST_REQUEST;
        if (this.stage !== "STIMULUS" && pressed) {
            return this.error("Only one defrost request is allowed during T03.", "Single defrost request");
        }
        if (this.stage === "STIMULUS") {
            if (pressed) {
                this.recordCheck("Single defrost request", true, "One new defrost request was observed after a released input.");
                this.move("RESPONSE", sample.recordedAtMilliseconds, "Waiting for DEFROST with telemetry still available.");
            } else if (sample.STATE !== "NORMAL") return this.fail("The controller left NORMAL before the defrost request.", "Defrost state sequence");
        }
        if (this.stage === "RESPONSE") {
            if (sample.STATE === "DEFROST") {
                const elapsed = sample.recordedAtMilliseconds - this.stageSince;
                if (elapsed > this.settings.defrost.maximumEntryTimeMilliseconds) {
                    return this.fail("The controller entered DEFROST too late.", "Defrost entry deadline");
                }
                this.recordCheck("Defrost entry deadline", true, `DEFROST entered in ${elapsed} ms; limit ${this.settings.defrost.maximumEntryTimeMilliseconds} ms.`);
                this.move("DEFROST", sample.recordedAtMilliseconds, "Observing DEFROST, including drip-off: fresh telemetry, inactive alarms, valid sensors and 0% valve command.");
            } else if (sample.STATE !== "NORMAL") {
                return this.fail("Unexpected controller state while waiting for DEFROST.", "Defrost state sequence");
            }
        }
        if (this.stage === "DEFROST") {
            const rules = this.settings.defrost;
            if (sample.STATE === "DEFROST") {
                if (Math.abs(sample.VALVE_CMD) > (this.settings.v1?.closed_valve_tolerance_pct ?? 0)) return this.fail("The valve command is outside the closed-valve tolerance during DEFROST.", "Defrost valve command");
                this.recordCheck("Defrost valve command", true, "The valve command is 0% during DEFROST.");
            } else if (sample.STATE === "NORMAL") {
                const duration = sample.recordedAtMilliseconds - this.stageSince;
                if (duration < rules.minimumDurationMilliseconds || duration > rules.maximumDurationMilliseconds) {
                    return this.fail("Defrost duration is outside the configured limits.", "Defrost duration");
                }
                this.recordCheck("Defrost duration", true, `DEFROST lasted ${duration} ms; allowed ${rules.minimumDurationMilliseconds}-${rules.maximumDurationMilliseconds} ms.`);
                this.move("RECOVERY", sample.recordedAtMilliseconds, `NORMAL returned. Observing superheat and valve recovery for another ${rules.minimumRecoveryDurationMilliseconds / 1000} seconds.`);
            } else {
                return this.fail("Unexpected controller state during DEFROST.", "Defrost state sequence");
            }
        }
        if (this.stage === "RECOVERY") {
            if (sample.STATE !== "NORMAL") {
                return this.fail(
                    "The controller did not remain in NORMAL after defrost.",
                    sample.STATE === "DEFROST" ? "No repeated cycle after recovery" : "Recovery NORMAL state",
                );
            }
            this.recordCheck("Recovery NORMAL state", true, "The controller is in NORMAL during recovery observation.");
            if (sample.recordedAtMilliseconds - this.stageSince >= this.settings.defrost.minimumRecoveryDurationMilliseconds) {
                if (this.testStartIndex === null) return this.error("The accepted test recording is missing.");
                return this.complete(this.validator.validateDefrost(this.readings.slice(this.testStartIndex)));
            }
        }
        return this.getProgress();
    }

    private hasStartingPressure(sample: ValidControllerSample): boolean {
        const initial = this.settings.initialConditions;
        return sample.P_EVAP >= initial.pressureBarAbsolute - initial.pressureToleranceBar &&
            sample.P_EVAP <= initial.pressureBarAbsolute + initial.pressureToleranceBar;
    }

    private hasStartingInputs(sample: ValidControllerSample): boolean {
        const initial = this.settings.initialConditions;
        return this.hasStartingPressure(sample) &&
            sample.T_SUCTION >= initial.temperatureCelsius - initial.temperatureToleranceCelsius &&
            sample.T_SUCTION <= initial.temperatureCelsius + initial.temperatureToleranceCelsius;
    }

    private move(stage: TestStage, at: number, message: string): void {
        this.stage = stage;
        this.stageSince = at;
        this.message = message;
    }

    private recordCheck(name: string, passed: boolean, reason: string): void {
        this.recordChecks([{ name, passed, reason }]);
    }

    private recordChecks(checks: TestValidationCheck[]): void {
        for (const check of checks) {
            const index = this.checks.findIndex(existing => existing.name === check.name);
            if (index === -1) this.checks.push(structuredClone(check));
            else if (this.checks[index]?.passed) this.checks[index] = structuredClone(check);
        }
    }

    private error(message: string, name = "Input data"): TestValidationProgress {
        return this.complete({ verdict: "ERROR", reasons: [message], checks: [{ name, passed: false, reason: message }] });
    }

    private fail(message: string, name = "Fault recovery behaviour"): TestValidationProgress {
        return this.complete({ verdict: "FAIL", reasons: [message], checks: [{ name, passed: false, reason: message }] });
    }

    private complete(result: TestValidationResult): TestValidationProgress {
        this.recordChecks(result.checks);
        this.result = { ...structuredClone(result), checks: structuredClone(this.checks) };
        this.stage = "COMPLETE";
        return this.getProgress();
    }
}
