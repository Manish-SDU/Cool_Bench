import assert from "node:assert/strict";
import { it } from "vitest";
import { LEGACY_CRITERIA as DEMO_CRITERIA, referenceTemperature } from "../../src/contract.js";
import {
    mapTestValidationSettings, ReadingProcessingService, TestValidationService,
    type ControllerSample,
} from "../../src/validation/index.js";

const config = DEMO_CRITERIA;
const epoch = Date.parse("2026-11-01T12:00:00Z");
const processor = new ReadingProcessingService();
const service = new TestValidationService(mapTestValidationSettings(config, "MOCK"));
const stepTime = config.baseline_hold_ms + 250;

function reading(ms: number, overrides: Partial<ControllerSample> = {}): ControllerSample {
    const pressure = overrides.P_EVAP ?? config.target_pressure_bar;
    const temperature = overrides.T_SUCTION ?? config.target_temperature_c;
    const saturation = referenceTemperature(config, pressure);
    return processor.process({
        T_SUCTION: temperature, P_EVAP: pressure, T_SAT: saturation,
        SH: temperature - saturation, VALVE_CMD: 40, STATE: "NORMAL",
        DEFROST_REQUEST: false, FAULT_REQUEST: false, SENSOR_VALID: true,
        ALARM_ACTIVE: false, SMV_POS: 40, SMV_ENABLED: true,
        SMV_CONFIG_ERROR: false, PHYSICAL_SENSOR_VALID: true, SIMULATION_MODE: false,
        APP_VERSION: config.controller_app_version,
        transport_quality: "MOCK", receivedAtMilliseconds: epoch + ms,
        recordedAtMilliseconds: epoch + ms, ...overrides,
    });
}

function baseline(overrides: Partial<ControllerSample> = {}): ControllerSample[] {
    const samples: ControllerSample[] = [];
    for (let ms = 0; ms <= config.baseline_hold_ms; ms += 250) samples.push(reading(ms, overrides));
    return samples;
}

function high(responseDelay = 0, observationDuration = responseDelay): ControllerSample[] {
    const samples = baseline();
    for (let ms = 0; ms <= observationDuration; ms += 250) {
        samples.push(reading(stepTime + ms, {
            T_SUCTION: config.target_temperature_c + config.high_temperature_step_c,
            VALVE_CMD: ms >= responseDelay ? 55 : 40,
        }));
    }
    return samples;
}

it("maps the current app configuration, including reference, targets and timing limits", () => {
    const settings = mapTestValidationSettings(config, "MOCK");
    assert.deepEqual(settings.initialConditions, {
        temperatureCelsius: -4, pressureBarAbsolute: 2.25,
        temperatureToleranceCelsius: 0.5, pressureToleranceBar: 0.1,
    });
    assert.deepEqual(settings.highSuperheat, {
        minimumTemperatureIncreaseKelvin: 5, minimumSuperheatIncreaseKelvin: 5,
        minimumValveOpeningIncreasePercent: 5, maximumResponseTimeMilliseconds: 5000,
    });
    assert.deepEqual(settings.defrost, {
        maximumEntryTimeMilliseconds: 2000, minimumDurationMilliseconds: 33000,
        maximumDurationMilliseconds: 37000, minimumRecoveryDurationMilliseconds: 5000,
    });
    assert.equal(settings.referenceName, config.reference_id);
    assert.equal(settings.calculationToleranceKelvin, config.sh_tolerance_k);
    assert.equal(settings.setupTimeoutMilliseconds, config.setup_timeout_ms);
    assert.equal(settings.maximumReadingAgeMilliseconds, config.max_sample_age_ms);
    assert.equal(settings.maximumReadingGapMilliseconds, config.max_sample_age_ms);
    assert.equal(settings.normalSuperheat.minimumDurationMilliseconds, config.baseline_hold_ms);
    assert.equal(settings.normalSuperheat.minimumSuperheatKelvin, config.normal_sh_min_k);
    assert.equal(settings.normalSuperheat.maximumSuperheatKelvin, config.normal_sh_max_k);
    assert.equal(settings.normalSuperheat.minimumValveOpeningPercent, config.valve_min_pct);
    assert.equal(settings.normalSuperheat.maximumValveOpeningPercent, config.valve_max_pct);
    assert.deepEqual(settings.pressureTemperatureReference.map(p => [p.pressureBarAbsolute, p.saturationTemperatureCelsius]), config.reference_points);
});

it("maps a supplied configuration rather than falling back to demo values", () => {
    const changed = structuredClone(config);
    changed.target_temperature_c = -3.75;
    changed.high_response_timeout_ms = 4500;
    changed.defrost_duration_ms = 30000;
    changed.defrost_tolerance_ms = 1000;
    const settings = mapTestValidationSettings(changed, "MOCK");
    assert.equal(settings.initialConditions.temperatureCelsius, -3.75);
    assert.equal(settings.highSuperheat.maximumResponseTimeMilliseconds, 4500);
    assert.equal(settings.defrost.minimumDurationMilliseconds, 29000);
    assert.equal(settings.defrost.maximumDurationMilliseconds, 31000);
});

it("copies the reference table and leaves approval unchanged", () => {
    const original = structuredClone(config);
    const settings = mapTestValidationSettings(original, "MOCK");
    const point = settings.pressureTemperatureReference[0];
    assert.ok(point);
    point.saturationTemperatureCelsius = 99;
    assert.deepEqual(original, config);
    assert.equal(original.approval, null);
    assert.equal(config.id, "TEST-PARAMS-v0.4-T03-POWERED-ON-DRAFT");
});

it("rejects malformed app configuration before constructing settings", () => {
    assert.throws(() => mapTestValidationSettings({ ...config, target_temperature_c: NaN }, "MOCK"));
});

it("T01 passes at JP's configured starting conditions", () => {
    assert.equal(service.validateNormalSuperheat(baseline()).verdict, "PASS");
});

it("T01 rejects the wrong starting temperature even when superheat is normal", () => {
    assert.equal(service.validateNormalSuperheat(baseline({ T_SUCTION: -3 })).verdict, "ERROR");
});

it("T01 rejects the wrong starting pressure even when superheat is normal", () => {
    assert.equal(service.validateNormalSuperheat(baseline({ P_EVAP: 2.38 })).verdict, "ERROR");
});

it("T01 accepts the input tolerance boundaries", () => {
    assert.equal(service.validateNormalSuperheat(baseline({ T_SUCTION: -4.5, P_EVAP: 2.35 })).verdict, "PASS");
    assert.equal(service.validateNormalSuperheat(baseline({ T_SUCTION: -3.5, P_EVAP: 2.15 })).verdict, "PASS");
});

it("T01 checks the reported normal band separately from calculation accuracy", () => {
    assert.equal(service.validateNormalSuperheat(baseline({ T_SUCTION: -3.5, P_EVAP: 2.15, SH: 8.5 })).verdict, "FAIL");
});

it("T02 passes on the first successful response without an extra hold", () => {
    assert.equal(service.validateHighSuperheat(high()).verdict, "PASS");
});

it("T02 accepts a response exactly at the deadline", () => {
    assert.equal(service.validateHighSuperheat(high(5000)).verdict, "PASS");
});

it("T02 rejects a response after the deadline", () => {
    assert.equal(service.validateHighSuperheat(high(5250)).verdict, "FAIL");
});

it("T02 cannot judge an incomplete recording with no response", () => {
    assert.equal(service.validateHighSuperheat(high(Infinity, 1000)).verdict, "ERROR");
});

it("T02 fails when the deadline is reached with no response", () => {
    assert.equal(service.validateHighSuperheat(high(Infinity, 5000)).verdict, "FAIL");
});

it("T02 allows baseline valve movement inside the normal band", () => {
    const samples = high();
    const sample = samples[1];
    assert.ok(sample);
    sample.VALVE_CMD = 45;
    assert.equal(service.validateHighSuperheat(samples).verdict, "PASS");
});

it("T02 checks pressure against its target, not peak-to-peak variation", () => {
    const samples = high();
    samples[1] = reading(250, { P_EVAP: 2.15 });
    samples[2] = reading(500, { P_EVAP: 2.35 });
    assert.equal(service.validateHighSuperheat(samples).verdict, "PASS");
    samples[samples.length - 1] = reading(stepTime, { P_EVAP: 2.38, T_SUCTION: 1, VALVE_CMD: 55 });
    assert.equal(service.validateHighSuperheat(samples).verdict, "ERROR");
});

it("T03 passes with JP's defrost duration and recovery observation", () => {
    const samples = baseline();
    samples.push(reading(stepTime, { DEFROST_REQUEST: true }));
    const recoveryTime = stepTime + 250 + config.defrost_duration_ms;
    for (let ms = stepTime + 250; ms < recoveryTime; ms += 250) {
        samples.push(reading(ms, { DEFROST_REQUEST: true, STATE: "DEFROST", VALVE_CMD: 0 }));
    }
    for (let ms = recoveryTime; ms <= recoveryTime + config.recovery_hold_ms; ms += 250) {
        samples.push(reading(ms, { DEFROST_REQUEST: true, STATE: "NORMAL" }));
    }
    assert.equal(service.validateDefrost(samples).verdict, "PASS");
});
