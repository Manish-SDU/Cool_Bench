import type { ITestValidationService } from "../Interfaces/ITestValidationService.js";
import type { ControllerSample } from "../Types/ControllerSample.js";
import type { TestValidationCheck } from "../Types/TestValidationCheck.js";
import type { TestValidationResult } from "../Types/TestValidationResult.js";
import type { TestValidationSettings } from "../Types/TestValidationSettings.js";
import type { ValidControllerSample } from "../Types/ValidControllerSample.js";
import { ReadingProcessingService } from "./ReadingProcessingService.js";

export class TestValidationService implements ITestValidationService {
    private readonly settings: TestValidationSettings;
    private readonly readingProcessor = new ReadingProcessingService();

    constructor(settings: TestValidationSettings) {
        this.settings = structuredClone(settings);
    }

    checkReadings(readings: ControllerSample[]): TestValidationResult {
        const checks: TestValidationCheck[] = [];
        const errors = this.getInputErrors(readings, 1, checks);
        if (errors.length > 0) return { verdict: "ERROR", reasons: errors, checks };
        const failures = this.getControllerStatusFailures(readings as ValidControllerSample[], checks);
        return { verdict: failures.length === 0 ? "PASS" : "FAIL", reasons: failures, checks };
    }

    validateNormalSuperheat(readings: ControllerSample[]): TestValidationResult {
        const checks: TestValidationCheck[] = [];
        const inputErrors = this.getInputErrors(readings, 3, checks);
        if (inputErrors.length > 0) return { verdict: "ERROR", reasons: inputErrors, checks };

        const samples = readings as ValidControllerSample[];
        const statusFailures = this.getControllerStatusFailures(samples, checks);
        if (statusFailures.length > 0) return { verdict: "FAIL", reasons: statusFailures, checks };
        const setupErrors = this.getNormalSetupErrors(samples, checks);
        if (setupErrors.length > 0) return { verdict: "ERROR", reasons: setupErrors, checks };

        const failures = this.getCalculationFailures(samples, checks);
        failures.push(...this.getNormalBehaviourFailures(samples, checks));
        return { verdict: failures.length === 0 ? "PASS" : "FAIL", reasons: failures, checks };
    }

    validateHighSuperheat(readings: ControllerSample[], baselineEndIndex?: number): TestValidationResult {
        const checks: TestValidationCheck[] = [];
        const inputErrors = this.getInputErrors(readings, 3, checks);
        if (inputErrors.length > 0) return { verdict: "ERROR", reasons: inputErrors, checks };

        const samples = readings as ValidControllerSample[];
        const statusFailures = this.getControllerStatusFailures(samples, checks);
        if (statusFailures.length > 0) return { verdict: "FAIL", reasons: statusFailures, checks };
        if (baselineEndIndex !== undefined && (!Number.isInteger(baselineEndIndex) || baselineEndIndex < 0 || baselineEndIndex >= samples.length)) {
            this.addCheck(checks, "Accepted baseline window", ["The baseline end index is outside the recording."], "");
            return { verdict: "ERROR", reasons: ["The baseline end index is outside the recording."], checks };
        }
        if (baselineEndIndex !== undefined) this.addCheck(checks, "Accepted baseline window", [], "The supplied baseline boundary exists in the recording.");
        const first = samples[baselineEndIndex ?? 0];
        const last = samples[samples.length - 1];
        if (!first || !last || first.SH === null) return { verdict: "ERROR", reasons: ["No usable baseline controller readings received."], checks };
        const rules = this.settings.highSuperheat;

        let changeIndex = -1;
        for (const [index, reading] of samples.entries()) {
            if (index <= (baselineEndIndex ?? 0)) continue;
            const temperatureIncrease = reading.T_SUCTION - first.T_SUCTION;
            if (temperatureIncrease >= rules.minimumTemperatureIncreaseKelvin) {
                changeIndex = index;
                break;
            }
        }
        const changedReading = samples[changeIndex];
        if (!changedReading) {
            this.addCheck(checks, "Temperature increase observed", ["The required temperature increase was not observed."], "");
            return { verdict: "ERROR", reasons: ["The required temperature increase was not observed. Adjust the temperature knob before judging T02."], checks };
        }
        this.addCheck(checks, "Temperature increase observed", [], `Measured increase ${changedReading.T_SUCTION - first.T_SUCTION} K; minimum ${rules.minimumTemperatureIncreaseKelvin} K.`);

        const baseline = samples.slice(0, baselineEndIndex === undefined ? changeIndex : baselineEndIndex + 1);
        const setupErrors = this.getNormalSetupErrors(baseline, checks);
        const initial = this.settings.initialConditions;
        const pressureErrors: string[] = [];
        for (const reading of samples) {
            if (reading.P_EVAP < initial.pressureBarAbsolute - initial.pressureToleranceBar ||
                reading.P_EVAP > initial.pressureBarAbsolute + initial.pressureToleranceBar) {
                pressureErrors.push("Keep pressure at the configured starting pressure during T02.");
                break;
            }
        }
        setupErrors.push(...this.addCheck(checks, "Pressure kept at target", pressureErrors, `Pressure stayed at ${initial.pressureBarAbsolute} +/- ${initial.pressureToleranceBar} bar(a).`));

        const changedReadings = samples.slice(changeIndex);
        const changeTime = changedReading.recordedAtMilliseconds;
        const stimulusErrors: string[] = [];
        for (const reading of changedReadings) {
            if (reading.T_SUCTION - first.T_SUCTION < rules.minimumTemperatureIncreaseKelvin) {
                stimulusErrors.push("Keep the increased temperature in place while observing the response.");
                break;
            }
        }
        setupErrors.push(...this.addCheck(checks, "Temperature increase maintained", stimulusErrors, "The accepted temperature increase remained in place during response observation."));
        if (setupErrors.length > 0) return { verdict: "ERROR", reasons: setupErrors, checks };

        const failures = this.getCalculationFailures(samples, checks);
        failures.push(...this.getNormalBehaviourFailures(baseline, checks));
        const stateFailures: string[] = [];
        for (const reading of changedReadings) {
            if (reading.STATE !== "NORMAL" || reading.DEFROST_REQUEST) {
                stateFailures.push("The controller must remain in NORMAL without a defrost request during T02.");
                break;
            }
        }
        failures.push(...this.addCheck(checks, "NORMAL response state", stateFailures, "The response stayed in NORMAL with no defrost request."));
        let responseIndex = -1;
        let maximumSuperheatIncrease = -Infinity;
        let maximumValveIncrease = -Infinity;
        for (const [index, reading] of samples.entries()) {
            if (index < changeIndex) continue;
            if (reading.SH === null) continue;
            const superheatIncrease = reading.SH - first.SH;
            const valveIncrease = reading.VALVE_CMD - first.VALVE_CMD;
            maximumSuperheatIncrease = Math.max(maximumSuperheatIncrease, superheatIncrease);
            maximumValveIncrease = Math.max(maximumValveIncrease, valveIncrease);
            if (superheatIncrease >= rules.minimumSuperheatIncreaseKelvin && valveIncrease >= rules.minimumValveOpeningIncreasePercent) {
                responseIndex = index;
                break;
            }
        }
        const responseReading = samples[responseIndex];
        this.addCheck(checks, "Superheat increase", maximumSuperheatIncrease < rules.minimumSuperheatIncreaseKelvin ? ["The required superheat increase was not observed."] : [], `Observed increase at least ${rules.minimumSuperheatIncreaseKelvin} K.`);
        this.addCheck(checks, "Valve opening increase", maximumValveIncrease < rules.minimumValveOpeningIncreasePercent ? ["The required valve-opening increase was not observed."] : [], `Observed increase at least ${rules.minimumValveOpeningIncreasePercent} percentage points.`);
        this.addCheck(checks, "Combined opening response", responseReading ? [] : ["The required superheat and valve increases were not observed together."], "Both required increases occurred in the same reading.");
        if (!responseReading) {
            if (last.recordedAtMilliseconds - changeTime < rules.maximumResponseTimeMilliseconds && failures.length === 0) {
                this.addCheck(checks, "Response observation complete", ["Recording ended before the response deadline. Keep recording."], "");
                return { verdict: "ERROR", reasons: ["Recording ended before the response deadline. Keep recording."], checks };
            }
            if (last.recordedAtMilliseconds - changeTime >= rules.maximumResponseTimeMilliseconds) {
                this.addCheck(checks, "Response deadline", ["No combined response was observed within the allowed response time."], "");
            }
            failures.push("Superheat and valve opening did not both increase by the required amounts.");
        } else {
            const responseTime = responseReading.recordedAtMilliseconds;
            const timingFailures = responseTime - changeTime > rules.maximumResponseTimeMilliseconds ? ["The valve-opening response occurred too late."] : [];
            failures.push(...this.addCheck(checks, "Response deadline", timingFailures, `Response observed in ${responseTime - changeTime} ms; limit ${rules.maximumResponseTimeMilliseconds} ms.`));
        }
        return { verdict: failures.length === 0 ? "PASS" : "FAIL", reasons: failures, checks };
    }

    validateDefrost(readings: ControllerSample[]): TestValidationResult {
        const checks: TestValidationCheck[] = [];
        const inputErrors = this.getInputErrors(readings, 3, checks);
        if (inputErrors.length > 0) return { verdict: "ERROR", reasons: inputErrors, checks };

        const samples = readings as ValidControllerSample[];
        const statusFailures = this.getControllerStatusFailures(samples, checks);
        if (statusFailures.length > 0) return { verdict: "FAIL", reasons: statusFailures, checks };
        const rules = this.settings.defrost;
        const first = samples[0];
        const last = samples.at(-1);
        if (!first || !last) return { verdict: "ERROR", reasons: ["No controller readings received."], checks };

        let requestIndex = -1;
        let requestCount = 0;
        for (const [index, reading] of samples.entries()) {
            const previous = samples[index - 1];
            if (previous && reading.DEFROST_REQUEST && !previous.DEFROST_REQUEST) {
                requestIndex = index;
                requestCount++;
            }
        }
        const requestReading = samples[requestIndex];
        if (first.DEFROST_REQUEST || requestCount !== 1 || !requestReading) {
            this.addCheck(checks, "Single defrost request", ["Start with the defrost button released, then issue exactly one defrost request."], "");
            return { verdict: "ERROR", reasons: ["Start with the defrost button released, then issue exactly one defrost request."], checks };
        }
        this.addCheck(checks, "Single defrost request", [], "Exactly one new defrost request was observed after a released input.");

        const baseline = samples.slice(0, requestIndex);
        const setupErrors = this.getNormalSetupErrors(baseline, checks);
        if (setupErrors.length > 0) return { verdict: "ERROR", reasons: setupErrors, checks };

        const requestTime = requestReading.recordedAtMilliseconds;
        const defrostIndex = samples.findIndex((reading, index) => index >= requestIndex && reading.STATE === "DEFROST");
        const defrostFirst = samples[defrostIndex];
        if (!defrostFirst) {
            const incomplete = last.recordedAtMilliseconds - requestTime <= rules.maximumEntryTimeMilliseconds;
            const reason = incomplete ? "Keep recording until the DEFROST entry deadline." : "The controller did not enter DEFROST after the request.";
            this.addCheck(checks, "Defrost entry deadline", [reason], "");
            return { verdict: incomplete ? "ERROR" : "FAIL", reasons: [reason], checks };
        }
        const entryTime = defrostFirst.recordedAtMilliseconds - requestTime;
        const entryFailures = entryTime > rules.maximumEntryTimeMilliseconds ? ["The controller entered DEFROST too late."] : [];
        this.addCheck(checks, "Defrost entry deadline", entryFailures, `DEFROST entered in ${entryTime} ms; limit ${rules.maximumEntryTimeMilliseconds} ms.`);
        const recoveryIndex = samples.findIndex((reading, index) => index > defrostIndex && reading.STATE === "NORMAL");
        const recoveryFirst = samples[recoveryIndex];
        if (!recoveryFirst) {
            const incomplete = last.recordedAtMilliseconds - defrostFirst.recordedAtMilliseconds <= rules.maximumDurationMilliseconds;
            const reason = incomplete ? "Keep recording until DEFROST returns to NORMAL." : "The controller did not return to NORMAL within the allowed defrost duration.";
            this.addCheck(checks, "Defrost duration", [reason], "");
            return { verdict: incomplete ? "ERROR" : "FAIL", reasons: [reason], checks };
        }
        const duration = recoveryFirst.recordedAtMilliseconds - defrostFirst.recordedAtMilliseconds;
        const durationFailures = duration < rules.minimumDurationMilliseconds || duration > rules.maximumDurationMilliseconds
            ? [`DEFROST lasted ${duration} ms, outside the configured duration limits.`] : [];
        this.addCheck(checks, "Defrost duration", durationFailures, `DEFROST lasted ${duration} ms; allowed ${rules.minimumDurationMilliseconds}-${rules.maximumDurationMilliseconds} ms.`);

        const recovery = samples.slice(recoveryIndex);
        const recoveryDuration = last.recordedAtMilliseconds - recoveryFirst.recordedAtMilliseconds;
        const recoveryErrors = recoveryDuration < rules.minimumRecoveryDurationMilliseconds
            ? ["Continue recording NORMAL telemetry after defrost to check recovery."] : [];
        this.addCheck(
            checks,
            "Recovery observation duration",
            recoveryErrors,
            `NORMAL telemetry was observed for ${recoveryDuration} ms after defrost.`,
        );
        const sequenceFailures = samples.flatMap((reading, index) => {
            const expected = index >= defrostIndex && index < recoveryIndex ? "DEFROST" : "NORMAL";
            return reading.STATE === expected ? [] : [`Reading ${index + 1}: expected ${expected}.`];
        });
        const commandFailures = samples.slice(defrostIndex, recoveryIndex).flatMap((reading, index) =>
            reading.VALVE_CMD === 0 ? [] : [`DEFROST reading ${index + 1}: valve command must be 0%.`],
        );
        this.addCheck(checks, "Defrost state sequence", sequenceFailures, "Observed NORMAL, one DEFROST interval, then NORMAL.");
        this.addCheck(checks, "Defrost valve command", commandFailures, "Every observed DEFROST valve command is 0%.");
        const recoveryStateFailures = recovery.flatMap((reading, index) =>
            reading.STATE === "NORMAL" ? [] : [`Recovery reading ${index + 1}: expected NORMAL.`],
        );
        const repeatedCycleFailures = recovery.flatMap((reading, index) =>
            reading.STATE === "DEFROST" ? [`Recovery reading ${index + 1}: a second DEFROST state was observed.`] : [],
        );
        this.addCheck(checks, "Recovery NORMAL state", recoveryStateFailures, "All recovery readings remain in NORMAL.");
        this.addCheck(checks, "No repeated cycle after recovery", repeatedCycleFailures, "No new DEFROST state was observed during recovery.");
        const calculationFailures = this.getCalculationFailures([...baseline, ...recovery], checks);
        const baselineFailures = this.getNormalBehaviourFailures(baseline, checks);
        const recoveryFailures = this.getNormalBehaviourFailures(recovery, checks, "Recovery", false);
        const failures = [
            ...entryFailures,
            ...durationFailures,
            ...sequenceFailures,
            ...commandFailures,
            ...recoveryStateFailures,
            ...repeatedCycleFailures,
            ...calculationFailures,
            ...baselineFailures,
            ...recoveryFailures,
        ];
        if (failures.length > 0) {
            return { verdict: "FAIL", reasons: failures, checks };
        }
        if (recoveryErrors.length > 0) {
            return { verdict: "ERROR", reasons: recoveryErrors, checks };
        }
        return { verdict: "PASS", reasons: [], checks };
    }

    private getInputErrors(
        readings: ControllerSample[],
        minimumReadingCount: number,
        checks: TestValidationCheck[],
    ): string[] {
        if (readings.length === 0) {
            return this.addCheck(checks, "Readings available", ["No controller readings received."], "");
        }
        const settingsErrors = this.getSettingsErrors();
        this.addCheck(checks, "Test settings", settingsErrors, "The configured limits and reference table are usable.");
        if (settingsErrors.length > 0) return settingsErrors;

        const fieldErrors: string[] = [];
        for (let index = 0; index < readings.length; index++) {
            const reading = readings[index];
            const validation = reading?.readingValidationResult;
            if (!validation || !validation.valid) {
                const messages = validation?.errors.length ? validation.errors : ["Reading is not usable."];
                for (const message of messages) fieldErrors.push(`Reading ${index + 1}: ${message}`);
            }
            const checked = this.readingProcessor.process(reading);
            for (const message of checked.readingValidationResult.errors) {
                const reason = `Reading ${index + 1}: ${message}`;
                if (!fieldErrors.includes(reason)) fieldErrors.push(reason);
            }
        }
        this.addCheck(checks, "Required reading fields", fieldErrors, "Required fields have the expected types and finite values.");
        if (fieldErrors.length > 0) return fieldErrors;

        const samples = readings as ValidControllerSample[];
        const countErrors = samples.length < minimumReadingCount
            ? [`Record at least ${minimumReadingCount} readings so we can observe behaviour over time.`] : [];
        const qualityErrors: string[] = [];
        const sensorErrors: string[] = [];
        const versionErrors: string[] = [];
        const ageErrors: string[] = [];
        const referenceErrors: string[] = [];
        const sequenceErrors: string[] = [];
        for (const [index, reading] of samples.entries()) {
            if (reading.transport_quality !== this.settings.expectedQuality) {
                qualityErrors.push(`Reading ${index + 1}: transport quality is ${reading.transport_quality}; expected ${this.settings.expectedQuality}.`);
            }
            if (!reading.SENSOR_VALID) sensorErrors.push(`Reading ${index + 1}: sensor readings are marked invalid.`);
            if (reading.APP_VERSION !== this.settings.expectedControllerAppVersion) {
                versionErrors.push(`Reading ${index + 1}: controller version is ${reading.APP_VERSION}; expected ${this.settings.expectedControllerAppVersion}.`);
            }
            const age = reading.recordedAtMilliseconds - reading.receivedAtMilliseconds;
            if (age < 0 || age > this.settings.maximumReadingAgeMilliseconds) ageErrors.push(`Reading ${index + 1}: invalid or stale timestamp.`);
            if (this.getReferenceTemperature(reading.P_EVAP) === null) referenceErrors.push(`Reading ${index + 1}: pressure is outside the reference table.`);
            const previous = samples[index - 1];
            if (previous) {
                const gap = reading.recordedAtMilliseconds - previous.recordedAtMilliseconds;
                if (gap <= 0 || gap > this.settings.maximumReadingGapMilliseconds ||
                    reading.receivedAtMilliseconds <= previous.receivedAtMilliseconds) {
                    sequenceErrors.push(`Reading ${index + 1}: duplicate, out-of-order or missing readings.`);
                }
            }
        }
        this.addCheck(checks, "Reading count", countErrors, "Enough readings were supplied for this validation step.");
        this.addCheck(checks, "Connection quality", qualityErrors, `Readings use the required ${this.settings.expectedQuality} quality.`);
        this.addCheck(checks, "Sensor validity", sensorErrors, "The controller marks the required sensor readings valid.");
        this.addCheck(checks, "Controller application version", versionErrors, `Readings match ${this.settings.expectedControllerAppVersion}.`);
        this.addCheck(checks, "Reading freshness", ageErrors, "Readings were fresh when collected.");
        this.addCheck(checks, "Reference table coverage", referenceErrors, "Pressure values are covered by the independent reference table.");
        if (samples.length > 1) this.addCheck(checks, "Reading sequence", sequenceErrors, "Timestamps increase without excessive gaps.");
        return [...countErrors, ...qualityErrors, ...sensorErrors, ...versionErrors, ...ageErrors, ...referenceErrors, ...sequenceErrors];
    }

    private getControllerStatusFailures(readings: ValidControllerSample[], checks: TestValidationCheck[]): string[] {
        const alarmFailures: string[] = [];
        const switchFailures: string[] = [];
        const stateFailures: string[] = [];
        const valveFailures: string[] = [];
        for (const [index, reading] of readings.entries()) {
            if (reading.ALARM_ACTIVE) alarmFailures.push(`Reading ${index + 1}: an alarm is active during a guided non-fault test.`);
            if (reading.FAULT_REQUEST) switchFailures.push(`Reading ${index + 1}: the fault switch is active during a guided non-fault test.`);
            if (reading.STATE === "FAULT") stateFailures.push(`Reading ${index + 1}: the controller entered FAULT during a guided non-fault test.`);
            if (reading.VALVE_CMD < 0 || reading.VALVE_CMD > 100) valveFailures.push(`Reading ${index + 1}: valve command must be between 0 and 100 percent.`);
        }
        this.addCheck(checks, "Alarms inactive", alarmFailures, "No alarm is active during the guided test.");
        this.addCheck(checks, "Fault switch inactive", switchFailures, "The fault switch is not active during the guided test.");
        this.addCheck(checks, "Controller outside FAULT", stateFailures, "The controller has not entered FAULT.");
        this.addCheck(checks, "Valve command bounds", valveFailures, "Valve commands are between 0 and 100 percent.");
        return [...alarmFailures, ...switchFailures, ...stateFailures, ...valveFailures];
    }

    private getNormalSetupErrors(readings: ValidControllerSample[], checks: TestValidationCheck[]): string[] {
        const first = readings[0];
        const last = readings[readings.length - 1];
        const countErrors = readings.length < 3 || !first || !last ? ["Record at least three normal baseline readings."] : [];
        this.addCheck(checks, "Baseline reading count", countErrors, `${readings.length} baseline readings were recorded.`);
        if (!first || !last || countErrors.length > 0) return countErrors;
        const duration = last.recordedAtMilliseconds - first.recordedAtMilliseconds;
        const durationErrors = duration < this.settings.normalSuperheat.minimumDurationMilliseconds ? ["Record the normal baseline for longer."] : [];
        const temperatureErrors: string[] = [];
        const pressureErrors: string[] = [];
        const rangeErrors: string[] = [];
        const initial = this.settings.initialConditions;
        for (const reading of readings) {
            if (reading.T_SUCTION < initial.temperatureCelsius - initial.temperatureToleranceCelsius ||
                reading.T_SUCTION > initial.temperatureCelsius + initial.temperatureToleranceCelsius) {
                temperatureErrors.push("Set suction temperature to the configured starting temperature before starting the test.");
            }
            if (reading.P_EVAP < initial.pressureBarAbsolute - initial.pressureToleranceBar ||
                reading.P_EVAP > initial.pressureBarAbsolute + initial.pressureToleranceBar) {
                pressureErrors.push("Set pressure to the configured starting pressure before starting the test.");
            }
            const expectedSuperheat = reading.T_SUCTION - this.getReferenceTemperature(reading.P_EVAP)!;
            if (expectedSuperheat < this.settings.normalSuperheat.minimumSuperheatKelvin || expectedSuperheat > this.settings.normalSuperheat.maximumSuperheatKelvin) {
                rangeErrors.push("Set the knobs to the configured normal-superheat range before starting the test.");
            }
        }
        this.addCheck(checks, "Baseline duration", durationErrors, `Baseline recorded for ${duration} ms; minimum ${this.settings.normalSuperheat.minimumDurationMilliseconds} ms.`);
        this.addCheck(checks, "Starting temperature", temperatureErrors, `Temperature stayed at ${initial.temperatureCelsius} +/- ${initial.temperatureToleranceCelsius} C.`);
        this.addCheck(checks, "Starting pressure", pressureErrors, `Pressure stayed at ${initial.pressureBarAbsolute} +/- ${initial.pressureToleranceBar} bar(a).`);
        this.addCheck(checks, "Baseline input range", rangeErrors, "Starting inputs produce the configured normal-superheat range.");
        return [...durationErrors, ...temperatureErrors, ...pressureErrors, ...rangeErrors];
    }

    private getNormalBehaviourFailures(readings: ValidControllerSample[], checks: TestValidationCheck[], prefix = "Baseline", requireReleasedButton = true): string[] {
        const stateFailures: string[] = [];
        const requestFailures: string[] = [];
        const superheatFailures: string[] = [];
        const valveFailures: string[] = [];
        const normal = this.settings.normalSuperheat;
        for (const [index, reading] of readings.entries()) {
            if (reading.STATE !== "NORMAL") stateFailures.push(`Reading ${index + 1}: expected NORMAL state.`);
            if (requireReleasedButton && reading.DEFROST_REQUEST) requestFailures.push(`Reading ${index + 1}: defrost must not be requested during the normal baseline.`);
            if (reading.SH === null || reading.SH < normal.minimumSuperheatKelvin || reading.SH > normal.maximumSuperheatKelvin) {
                superheatFailures.push(`Reading ${index + 1}: normal superheat is outside the configured range.`);
            }
            if (reading.VALVE_CMD < normal.minimumValveOpeningPercent || reading.VALVE_CMD > normal.maximumValveOpeningPercent) {
                valveFailures.push(`Reading ${index + 1}: normal valve opening is outside the configured range.`);
            }
        }
        this.addCheck(checks, `${prefix} NORMAL state`, stateFailures, "All observed readings are in NORMAL.");
        if (requireReleasedButton) this.addCheck(checks, `${prefix} defrost request released`, requestFailures, "No defrost request is active during the baseline.");
        this.addCheck(checks, `${prefix} superheat band`, superheatFailures, `Reported superheat is within ${normal.minimumSuperheatKelvin}-${normal.maximumSuperheatKelvin} K.`);
        this.addCheck(checks, `${prefix} valve command`, valveFailures, `Valve commands are within ${normal.minimumValveOpeningPercent}-${normal.maximumValveOpeningPercent} percent.`);
        return [...stateFailures, ...requestFailures, ...superheatFailures, ...valveFailures];
    }

    private getCalculationFailures(readings: ValidControllerSample[], checks: TestValidationCheck[]): string[] {
        const saturationFailures: string[] = [];
        const superheatFailures: string[] = [];
        const consistencyFailures: string[] = [];
        for (const [index, reading] of readings.entries()) {
            if (reading.STATE === "DEFROST") continue;
            const expectedSaturation = this.getReferenceTemperature(reading.P_EVAP)!;
            const expectedSuperheat = reading.T_SUCTION - expectedSaturation;
            if (Math.abs(reading.T_SAT - expectedSaturation) > this.settings.calculationToleranceKelvin) {
                saturationFailures.push(`Reading ${index + 1}: expected saturation temperature near ${expectedSaturation} C, received ${reading.T_SAT} C.`);
            }
            if (Math.abs(reading.SH - expectedSuperheat) > this.settings.calculationToleranceKelvin) {
                superheatFailures.push(`Reading ${index + 1}: expected superheat near ${expectedSuperheat} K, received ${reading.SH} K.`);
            }
            if (Math.abs(reading.SH - (reading.T_SUCTION - reading.T_SAT)) > this.settings.calculationToleranceKelvin) {
                consistencyFailures.push(`Reading ${index + 1}: reported superheat does not match the reported temperatures.`);
            }
        }
        this.addCheck(checks, "Saturation temperature calculation", saturationFailures, "Reported saturation temperatures match the independent reference within tolerance.");
        this.addCheck(checks, "Superheat calculation", superheatFailures, "Reported superheat matches the independent calculation within tolerance.");
        this.addCheck(checks, "Reported-value consistency", consistencyFailures, "Reported superheat agrees with the reported temperatures within tolerance.");
        return [...saturationFailures, ...superheatFailures, ...consistencyFailures];
    }

    private addCheck(checks: TestValidationCheck[], name: string, failures: string[], successReason: string): string[] {
        const reasons = [...new Set(failures)];
        checks.push({
            name,
            passed: reasons.length === 0,
            reason: reasons.length > 0 ? reasons.join(" ") : successReason,
        });
        return reasons;
    }

    private getReferenceTemperature(pressure: number): number | null {
        const points = this.settings.pressureTemperatureReference;
        const first = points[0];
        const last = points[points.length - 1];
        if (!first || !last || pressure < first.pressureBarAbsolute || pressure > last.pressureBarAbsolute) return null;
        for (const [index, upper] of points.entries()) {
            const lower = points[index - 1];
            if (!lower) continue;
            if (pressure <= upper.pressureBarAbsolute) {
                const fraction = (pressure - lower.pressureBarAbsolute) / (upper.pressureBarAbsolute - lower.pressureBarAbsolute);
                return lower.saturationTemperatureCelsius + fraction * (upper.saturationTemperatureCelsius - lower.saturationTemperatureCelsius);
            }
        }
        return null;
    }

    private getSettingsErrors(): string[] {
        const settings = this.settings;
        if (!settings || !settings.initialConditions || !settings.normalSuperheat || !settings.highSuperheat || !settings.defrost) return ["Test settings are required."];
        if (settings.expectedQuality !== "MOCK" && settings.expectedQuality !== "LIVE_VALID") {
            return ["Expected transport quality must be MOCK or LIVE_VALID."];
        }
        if (typeof settings.expectedControllerAppVersion !== "string" || !settings.expectedControllerAppVersion.trim()) {
            return ["The expected controller application version is required."];
        }
        const initial = settings.initialConditions;
        const normal = settings.normalSuperheat;
        const high = settings.highSuperheat;
        const defrost = settings.defrost;
        const positiveSettings = [
            settings.setupTimeoutMilliseconds,
            settings.maximumReadingGapMilliseconds, normal.minimumDurationMilliseconds,
            high.minimumTemperatureIncreaseKelvin, high.minimumSuperheatIncreaseKelvin,
            high.minimumValveOpeningIncreasePercent, high.maximumResponseTimeMilliseconds,
            defrost.maximumEntryTimeMilliseconds,
            defrost.minimumDurationMilliseconds, defrost.maximumDurationMilliseconds,
            defrost.minimumRecoveryDurationMilliseconds,
        ];
        const nonnegativeSettings = [
            settings.maximumReadingAgeMilliseconds, settings.calculationToleranceKelvin,
            initial.temperatureToleranceCelsius, initial.pressureToleranceBar,
        ];
        const bounds = [initial.temperatureCelsius, initial.pressureBarAbsolute, normal.minimumSuperheatKelvin, normal.maximumSuperheatKelvin, normal.minimumValveOpeningPercent, normal.maximumValveOpeningPercent];
        for (const value of positiveSettings) {
            if (!Number.isFinite(value) || value <= 0) return ["Test durations and required increases must be finite positive numbers."];
        }
        for (const value of nonnegativeSettings) {
            if (!Number.isFinite(value) || value < 0) return ["Test tolerances must be finite, nonnegative numbers."];
        }
        for (const value of bounds) {
            if (!Number.isFinite(value)) return ["Test range limits must be finite numbers."];
        }
        if (initial.pressureBarAbsolute <= 0 || normal.minimumSuperheatKelvin >= normal.maximumSuperheatKelvin ||
            normal.minimumValveOpeningPercent < 0 ||
            normal.maximumValveOpeningPercent > 100 ||
            normal.minimumValveOpeningPercent >= normal.maximumValveOpeningPercent ||
            defrost.minimumDurationMilliseconds > defrost.maximumDurationMilliseconds) {
            return ["Test range limits are reversed or outside their allowed bounds."];
        }

        const points = settings.pressureTemperatureReference;
        if (typeof settings.referenceName !== "string" || !settings.referenceName.trim() || !Array.isArray(points) || points.length < 2) {
            return ["A named independent pressure-temperature reference with at least two points is required."];
        }
        for (let index = 0; index < points.length; index++) {
            const point = points[index];
            const previous = points[index - 1];
            if (!point || !Number.isFinite(point.pressureBarAbsolute) ||
                point.pressureBarAbsolute <= 0 || !Number.isFinite(point.saturationTemperatureCelsius) ||
                (index > 0 && (!previous || point.pressureBarAbsolute <= previous.pressureBarAbsolute))) {
                return ["Reference pressures must be positive and strictly increasing; all reference values must be finite."];
            }
        }
        return [];
    }
}
