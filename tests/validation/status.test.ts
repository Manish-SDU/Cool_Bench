import assert from "node:assert/strict";
import { it } from "vitest";
import { LEGACY_CRITERIA as DEMO_CRITERIA, referenceTemperature } from "../../src/contract.js";
import {
    mapTestValidationSettings, ReadingProcessingService, TestValidationService,
    type ControllerSample, type ITestValidationService,
} from "../../src/validation/index.js";

const config = DEMO_CRITERIA;
const epoch = Date.parse("2026-11-01T12:00:00Z");
const processor = new ReadingProcessingService();
const methods: Array<keyof ITestValidationService> = [
    "validateNormalSuperheat", "validateHighSuperheat", "validateDefrost",
];

function reading(ms: number, overrides: Partial<ControllerSample> = {}): ControllerSample {
    const temperature = overrides.T_SUCTION ?? config.target_temperature_c;
    const saturation = referenceTemperature(config, config.target_pressure_bar);
    return processor.process({
        T_SUCTION: temperature, P_EVAP: config.target_pressure_bar,
        T_SAT: saturation, SH: temperature - saturation, VALVE_CMD: 40,
        STATE: "NORMAL", DEFROST_REQUEST: false, FAULT_REQUEST: false,
        SENSOR_VALID: true, ALARM_ACTIVE: false, SMV_POS: 40, SMV_ENABLED: true,
        SMV_CONFIG_ERROR: false, PHYSICAL_SENSOR_VALID: true, SIMULATION_MODE: false,
        APP_VERSION: config.controller_app_version,
        transport_quality: "MOCK", receivedAtMilliseconds: epoch + ms,
        recordedAtMilliseconds: epoch + ms, ...overrides,
    });
}

it("completed T03 recordings reject nonzero commands, repeated cycles and telemetry gaps", () => {
    const validator = new TestValidationService(mapTestValidationSettings(config, "MOCK"));
    const original = recording("validateDefrost");
    const defrostIndex = original.findIndex(sample => sample.STATE === "DEFROST");
    const recoveryIndex = original.findIndex((sample, index) => index > defrostIndex && sample.STATE === "NORMAL");
    assert.ok(defrostIndex > 0 && recoveryIndex > defrostIndex);
    const command = structuredClone(original);
    command[defrostIndex]!.VALVE_CMD = 0.000001;
    assert.equal(validator.validateDefrost(command).verdict, "FAIL");
    const repeated = structuredClone(original);
    repeated[recoveryIndex + 1]!.STATE = "DEFROST";
    repeated[recoveryIndex + 1]!.VALVE_CMD = 0;
    assert.equal(validator.validateDefrost(repeated).verdict, "FAIL");
    const gap = structuredClone(original);
    gap.splice(defrostIndex + 1, 9);
    assert.equal(validator.validateDefrost(gap).verdict, "ERROR");
});

it("completed T03 recordings skip SH control calculations only during DEFROST", () => {
    const validator = new TestValidationService(mapTestValidationSettings(config, "MOCK"));
    const samples = recording("validateDefrost");
    for (const sample of samples) {
        if (sample.STATE === "DEFROST") {
            sample.T_SUCTION = 5;
            sample.T_SAT = 99;
            sample.SH = 99;
        }
    }
    assert.equal(validator.validateDefrost(samples).verdict, "PASS");
    samples.at(-1)!.SH = 99;
    assert.equal(validator.validateDefrost(samples).verdict, "FAIL");
});

for (const elapsed of [15000, 32000]) {
    for (const [field, value, verdict] of [
        ["ALARM_ACTIVE", true, "FAIL"],
        ["SENSOR_VALID", false, "ERROR"],
        ["VALVE_CMD", 1, "FAIL"],
        ["transport_quality", "DISCONNECTED", "ERROR"],
    ] as const) {
        it(`T03 rejects ${field}=${value} at ${elapsed / 1000} s, including drip-off`, () => {
            const validator = new TestValidationService(mapTestValidationSettings(config, "MOCK"));
            const samples = recording("validateDefrost");
            const first = samples.find(sample => sample.STATE === "DEFROST");
            assert.ok(first);
            const startedAt = first.recordedAtMilliseconds;
            assert.ok(startedAt !== null);
            const affected = samples.find(sample => sample.recordedAtMilliseconds === startedAt + elapsed);
            assert.ok(affected);
            Object.assign(affected, { [field]: value });
            assert.equal(validator.validateDefrost(samples).verdict, verdict);
        });
    }
}

it("T03 reports an unfinished healthy recovery recording as ERROR", () => {
    const validator = new TestValidationService(mapTestValidationSettings(config, "MOCK"));
    const result = validator.validateDefrost(recording("validateDefrost", 2000));
    assert.equal(result.verdict, "ERROR");
    assert.ok(result.reasons.includes("Continue recording NORMAL telemetry after defrost to check recovery."));
    assert.ok(result.checks.some(check => check.name === "Recovery observation duration" && !check.passed));
});

it("T03 keeps an observed controller failure as FAIL when recovery recording is unfinished", () => {
    const validator = new TestValidationService(mapTestValidationSettings(config, "MOCK"));
    const samples = recording("validateDefrost", 2000);
    const defrost = samples.find(sample => sample.STATE === "DEFROST");
    assert.ok(defrost);
    defrost.VALVE_CMD = 1;
    const result = validator.validateDefrost(samples);
    assert.equal(result.verdict, "FAIL");
    assert.ok(result.checks.some(check => check.name === "Defrost valve command" && !check.passed));
    assert.ok(result.checks.some(check => check.name === "Recovery observation duration" && !check.passed));
});

function recording(method: keyof ITestValidationService, recoveryMilliseconds = config.recovery_hold_ms): ControllerSample[] {
    const samples: ControllerSample[] = [];
    for (let ms = 0; ms <= config.baseline_hold_ms; ms += 250) samples.push(reading(ms));
    const stepTime = config.baseline_hold_ms + 250;
    if (method === "validateHighSuperheat") {
        samples.push(reading(stepTime, { T_SUCTION: 1, VALVE_CMD: 55 }));
    } else if (method === "validateDefrost") {
        samples.push(reading(stepTime, { DEFROST_REQUEST: true }));
        const recoveryTime = stepTime + 250 + config.defrost_duration_ms;
        for (let ms = stepTime + 250; ms < recoveryTime; ms += 250) {
            samples.push(reading(ms, { DEFROST_REQUEST: true, STATE: "DEFROST", VALVE_CMD: 0 }));
        }
        for (let ms = recoveryTime; ms <= recoveryTime + recoveryMilliseconds; ms += 250) {
            samples.push(reading(ms, {
                DEFROST_REQUEST: true, STATE: "NORMAL",
            }));
        }
    }
    return samples;
}

it("maps quality from the explicitly selected mode and version from configuration", () => {
    assert.equal(mapTestValidationSettings(config, "MOCK").expectedQuality, "MOCK");
    const live = mapTestValidationSettings(config, "LIVE");
    assert.equal(live.expectedQuality, "LIVE_VALID");
    assert.equal(live.expectedControllerAppVersion, config.controller_app_version);
    const changed = { ...config, controller_app_version: "new-controller-version" };
    assert.equal(mapTestValidationSettings(changed, "LIVE").expectedControllerAppVersion, "new-controller-version");
    assert.throws(() => Reflect.apply(mapTestValidationSettings, undefined, [config, "OTHER"]));
    assert.throws(() => Reflect.apply(mapTestValidationSettings, undefined, [config]));
    assert.equal(config.approval, null);
});

for (const method of methods) {
    const mock = new TestValidationService(mapTestValidationSettings(config, "MOCK"));
    const live = new TestValidationService(mapTestValidationSettings(config, "LIVE"));

    it(`${method}: valid mock and live recordings pass with their matching quality`, () => {
        const samples = recording(method);
        assert.equal(mock[method](samples).verdict, "PASS");
        for (const sample of samples) sample.transport_quality = "LIVE_VALID";
        assert.equal(live[method](samples).verdict, "PASS");
    });

    for (const quality of ["STALE", "DISCONNECTED", "LIVE_VALID"] as const) {
        it(`${method}: ${quality} is ERROR in mock mode even with fresh numeric data`, () => {
            const samples = recording(method);
            const sample = samples[samples.length - 1];
            assert.ok(sample);
            sample.transport_quality = quality;
            const result = mock[method](samples);
            assert.equal(result.verdict, "ERROR");
            assert.ok(result.reasons.some(reason => reason.includes("transport quality")));
        });
    }

    it(`${method}: mock data is ERROR in live mode`, () => {
        assert.equal(live[method](recording(method)).verdict, "ERROR");
    });

    it(`${method}: invalid sensors are ERROR even when numeric values are present`, () => {
        const samples = recording(method);
        const sample = samples[samples.length - 1];
        assert.ok(sample);
        sample.SENSOR_VALID = false;
        const result = mock[method](samples);
        assert.equal(result.verdict, "ERROR");
        assert.ok(result.reasons.some(reason => reason.includes("sensor readings")));
    });

    it(`${method}: a different controller version is ERROR`, () => {
        const samples = recording(method);
        const sample = samples[samples.length - 1];
        assert.ok(sample);
        sample.APP_VERSION = "different-version";
        const result = mock[method](samples);
        assert.equal(result.verdict, "ERROR");
        assert.ok(result.reasons.some(reason => reason.includes("controller version")));
    });

    for (const field of ["ALARM_ACTIVE", "FAULT_REQUEST", "STATE"] as const) {
        it(`${method}: ${field} indicates FAIL throughout the recording`, () => {
            const original = recording(method);
            for (const index of [0, Math.floor(original.length / 2), original.length - 1]) {
                const samples = structuredClone(original);
                const sample = samples[index];
                assert.ok(sample);
                if (field === "STATE") sample.STATE = "FAULT";
                else sample[field] = true;
                const result = mock[method](samples);
                assert.equal(result.verdict, "FAIL");
                assert.ok(result.reasons.some(reason => reason.includes("guided non-fault test")));
            }
        });
    }

    it(`${method}: data-quality errors take precedence over fault/alarm failures`, () => {
        const samples = recording(method);
        const sample = samples[0];
        assert.ok(sample);
        sample.ALARM_ACTIVE = true;
        sample.FAULT_REQUEST = true;
        sample.STATE = "FAULT";
        sample.SENSOR_VALID = false;
        assert.equal(mock[method](samples).verdict, "ERROR");
    });

    it(`${method}: missing or malformed status fields remain ERROR`, () => {
        for (const field of ["SENSOR_VALID", "ALARM_ACTIVE", "FAULT_REQUEST", "APP_VERSION", "transport_quality"]) {
            const samples = recording(method);
            const sample = samples[0];
            assert.ok(sample);
            Reflect.deleteProperty(sample, field);
            assert.equal(mock[method](samples).verdict, "ERROR");
        }
        const samples = recording(method);
        const sample = samples[0];
        assert.ok(sample);
        Object.assign(sample, { ALARM_ACTIVE: "false" });
        assert.equal(mock[method](samples).verdict, "ERROR");
    });

    it(`${method}: invalid expected quality or missing expected version is ERROR`, () => {
        const invalidQuality = mapTestValidationSettings(config, "MOCK");
        Object.assign(invalidQuality, { expectedQuality: "STALE" });
        assert.equal(new TestValidationService(invalidQuality)[method](recording(method)).verdict, "ERROR");
        for (const version of [undefined, "", "   "]) {
            const settings = mapTestValidationSettings(config, "MOCK");
            Object.assign(settings, { expectedControllerAppVersion: version });
            assert.equal(new TestValidationService(settings)[method](recording(method)).verdict, "ERROR");
        }
    });
}
