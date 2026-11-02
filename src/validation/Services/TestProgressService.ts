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
    private defrostRequestAt: number | null = null;
    private result: TestValidationResult | null = null;

    constructor(
        private readonly scenario: TestScenario,
        settings: TestValidationSettings,
        private readonly startedAtMilliseconds = Date.now(),
    ) {
        if (!["T01", "T02", "T03"].includes(scenario)) throw new Error("Unknown test scenario.");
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
        if (this.scenario === "T03" && this.stage === "RESPONSE" && previous &&
            sample.receivedAtMilliseconds !== null &&
            sample.receivedAtMilliseconds - previous.receivedAtMilliseconds > this.settings.maximumReadingGapMilliseconds) {
            const blackout = this.observeTelemetryLoss(previous.receivedAtMilliseconds, now);
            if (blackout.status === "COMPLETED") return blackout;
        }
        const checked = this.validator.checkReadings(
            this.stage === "DEFROST" ? [sample] : previous && !duplicate ? [previous, sample] : [sample],
        );
        this.recordChecks(checked.checks);
        if (checked.verdict === "ERROR") return this.complete(checked);
        const valid = sample as ValidControllerSample;
        if (valid.recordedAtMilliseconds > now) return this.error("The reading was recorded in the future.", "Observation timestamp");
        if (this.stage !== "DEFROST" && now - valid.receivedAtMilliseconds > this.settings.maximumReadingAgeMilliseconds) {
            return this.error("Controller readings are missing or stale.", "Reading freshness");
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
        if (this.scenario === "T02") return this.observeHighSuperheat(valid);
        return this.observeDefrost(valid, previous);
    }

    observeTelemetryLoss(lastFreshReceivedAtMilliseconds: number, now = Date.now()): TestValidationProgress {
        if (this.result) return this.getProgress();
        if (!Number.isFinite(now) || now < this.lastNow) return this.error("The application clock is invalid or moved backwards.", "Application clock");
        this.lastNow = now;
        if (this.scenario !== "T03" || this.stage !== "RESPONSE" || !this.previous) {
            return this.error("Telemetry loss is only expected after the T03 defrost request.", "Defrost power-down");
        }
        if (lastFreshReceivedAtMilliseconds !== this.previous.receivedAtMilliseconds ||
            now - lastFreshReceivedAtMilliseconds <= this.settings.maximumReadingAgeMilliseconds) {
            return this.error("The last fresh telemetry sample does not establish a power-down.", "Defrost power-down");
        }
        const requestAt = this.defrostRequestAt;
        if (requestAt === null) return this.error("The T03 defrost request time is missing.", "Single defrost request");
        const entryTime = lastFreshReceivedAtMilliseconds - requestAt;
        if (entryTime > this.settings.defrost.maximumPowerdownEntryTimeMilliseconds) {
            return this.fail("Telemetry continued beyond the allowed power-down entry time.", "Power-down entry deadline");
        }
        this.recordCheck("Telemetry blackout observed", true, "Fresh controller telemetry stopped after the defrost request.");
        this.recordCheck(
            "Power-down entry deadline",
            true,
            `The last fresh sample was ${entryTime} ms after the request; limit ${this.settings.defrost.maximumPowerdownEntryTimeMilliseconds} ms.`,
        );
        this.move("DEFROST", lastFreshReceivedAtMilliseconds, "Telemetry is unavailable during defrost. Waiting for fresh NORMAL readings to return.");
        return this.getProgress();
    }

    tick(now = Date.now()): TestValidationProgress {
        if (this.result) return this.getProgress();
        if (!Number.isFinite(now) || now < this.lastNow) return this.error("The application clock is invalid or moved backwards.", "Application clock");
        this.recordCheck("Application clock", true, "Application time is finite and has not moved backwards.");
        this.lastNow = now;
        const lastReceived = this.previous?.receivedAtMilliseconds ?? this.startedAtMilliseconds;
        if (this.scenario === "T03" && this.stage === "RESPONSE" &&
            now - lastReceived > this.settings.maximumReadingAgeMilliseconds) {
            return this.observeTelemetryLoss(lastReceived, now);
        }
        if (this.stage !== "DEFROST" && now - lastReceived > this.settings.maximumReadingAgeMilliseconds) {
            return this.error("Controller readings are missing or stale.", "Reading freshness");
        }
        if ((this.stage === "SETUP" || this.stage === "BASELINE") && now - this.startedAtMilliseconds > this.settings.setupTimeoutMilliseconds) {
            return this.error("Starting conditions were not established before the setup timeout.", "Setup deadline");
        }
        if (this.stage === "STIMULUS" && now - this.stageSince > this.settings.setupTimeoutMilliseconds) {
            return this.error("The required operator action was not observed before the setup timeout.", "Operator action deadline");
        }
        if (this.stage === "RESPONSE") {
            const limit = this.scenario === "T02"
                ? this.settings.highSuperheat.maximumResponseTimeMilliseconds
                : this.settings.defrost.maximumPowerdownEntryTimeMilliseconds + this.settings.maximumReadingAgeMilliseconds;
            if (now - this.stageSince > limit) {
                if (this.scenario === "T02") {
                    if (!this.checks.some(check => check.name === "Superheat increase")) this.recordCheck("Superheat increase", false, "The required superheat increase was not observed before the deadline.");
                    if (!this.checks.some(check => check.name === "Valve opening increase")) this.recordCheck("Valve opening increase", false, "The required valve-opening increase was not observed before the deadline.");
                    this.recordCheck("Combined opening response", false, "Both required increases were not observed together before the deadline.");
                }
                return this.fail(
                    this.scenario === "T02" ? "The controller did not respond before the response deadline." : "Telemetry continued after the allowed defrost power-down entry window.",
                    this.scenario === "T02" ? "Response deadline" : "Power-down entry deadline",
                );
            }
        }
        if (this.stage === "DEFROST" && now - this.stageSince > this.settings.defrost.maximumDurationMilliseconds) {
            return this.fail("Fresh telemetry did not return within the allowed blackout duration.", "Telemetry blackout duration");
        }
        return this.getProgress();
    }

    cancel(): TestValidationProgress {
        if (this.result) return this.getProgress();
        return this.complete({ verdict: "ABORTED", reasons: ["The operator cancelled the test."], checks: [] });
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
        if (!this.hasStartingPressure(sample)) return this.error("Keep pressure at the configured starting pressure during T02.", "Pressure kept at target");
        this.recordCheck("Pressure kept at target", true, "Pressure remains within its configured starting tolerance.");
        if (sample.STATE !== "NORMAL" || sample.DEFROST_REQUEST) {
            return this.fail("The controller must remain in NORMAL without a defrost request during T02.", "NORMAL response state");
        }
        this.recordCheck("NORMAL response state", true, "The response is in NORMAL with no defrost request.");
        const rules = this.settings.highSuperheat;
        const temperatureIncreased = sample.T_SUCTION - baseline.T_SUCTION >= rules.minimumTemperatureIncreaseKelvin;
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
        if (!this.hasStartingInputs(sample)) return this.error("Keep temperature and pressure at their starting values during T03.", "Defrost inputs held");
        this.recordCheck("Defrost inputs held", true, "Temperature and pressure remain within their starting tolerances.");
        const pressed = sample.DEFROST_REQUEST && previous !== null && !previous.DEFROST_REQUEST;
        if (this.stage !== "STIMULUS" && pressed) {
            return this.error("A second defrost request was observed outside the telemetry blackout.", "Single defrost request");
        }
        if (this.stage === "STIMULUS") {
            if (pressed) {
                this.defrostRequestAt = sample.receivedAtMilliseconds;
                this.recordCheck("Single defrost request", true, "One new defrost request was observed after a released input.");
                this.move("RESPONSE", sample.recordedAtMilliseconds, "Waiting for telemetry to stop during defrost.");
            } else if (sample.STATE !== "NORMAL") return this.fail("The controller left NORMAL before the defrost request.", "Defrost state sequence");
        }
        if (this.stage === "RESPONSE") {
            if (sample.STATE !== "NORMAL" && sample.STATE !== "DEFROST") {
                return this.fail("The controller returned an unexpected state before power-down.", "Defrost state sequence");
            }
            return this.getProgress();
        }
        if (this.stage === "DEFROST") {
            const rules = this.settings.defrost;
            if (sample.STATE !== "NORMAL") {
                return this.fail("Telemetry returned before the controller reached NORMAL.", "Recovery NORMAL state");
            }
            const duration = sample.receivedAtMilliseconds - this.stageSince;
            if (duration < rules.minimumDurationMilliseconds || duration > rules.maximumDurationMilliseconds) {
                return this.fail("The telemetry blackout duration is outside the configured limits.", "Telemetry blackout duration");
            }
            this.recordCheck(
                "Telemetry blackout duration",
                true,
                `No fresh telemetry was received for ${duration} ms; allowed ${rules.minimumDurationMilliseconds}-${rules.maximumDurationMilliseconds} ms.`,
            );
            this.move("RECOVERY", sample.recordedAtMilliseconds, "Fresh NORMAL telemetry returned. Observing recovery.");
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

    private fail(message: string, name: string): TestValidationProgress {
        return this.complete({ verdict: "FAIL", reasons: [message], checks: [{ name, passed: false, reason: message }] });
    }

    private complete(result: TestValidationResult): TestValidationProgress {
        this.recordChecks(result.checks);
        this.result = { ...structuredClone(result), checks: structuredClone(this.checks) };
        this.stage = "COMPLETE";
        return this.getProgress();
    }
}
