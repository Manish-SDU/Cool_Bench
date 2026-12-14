import assert from "node:assert/strict";
import { it } from "vitest";
import { LEGACY_CRITERIA as DEMO_CRITERIA, referenceTemperature } from "../../src/contract.js";
import {
    mapTestValidationSettings, ReadingProcessingService, TestProgressService,
    type ControllerSample, type TestScenario, type TestValidationProgress,
} from "../../src/validation/index.js";

const config = DEMO_CRITERIA;
const epoch = Date.parse("2026-11-01T12:00:00Z");
const processor = new ReadingProcessingService();
const step = 3250;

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

function harness(scenario: TestScenario = "T01") {
    const service = new TestProgressService(scenario, mapTestValidationSettings(config, "MOCK"), epoch);
    const feed = (ms: number, overrides: Partial<ControllerSample> = {}) => service.addReading(reading(ms, overrides), epoch + ms);
    const until = (from: number, to: number, overrides: Partial<ControllerSample> = {}) => {
        for (let ms = from; ms <= to; ms += 250) feed(ms, overrides);
        return service.getProgress();
    };
    return { service, feed, until, baseline: () => until(0, 3000) };
}

function finished(progress: TestValidationProgress, verdict: string): void {
    assert.equal(progress.status, "COMPLETED");
    assert.ok(progress.status === "COMPLETED");
    assert.equal(progress.result.verdict, verdict, JSON.stringify(progress));
}

it("starts RUNNING and waits for readings without reporting ERROR", () => {
    const h = harness();
    assert.equal(h.service.getProgress().status, "RUNNING");
    assert.equal(h.service.tick(epoch + 250).status, "RUNNING");
    assert.equal(h.feed(250).stage, "BASELINE");
    assert.equal(h.feed(500).status, "RUNNING");
});

it("waits for correct knob positions and keeps the initial setup readings as evidence", () => {
    const h = harness();
    assert.equal(h.until(0, 750, { T_SUCTION: -1 }).stage, "SETUP");
    const result = h.until(1000, 4000);
    finished(result, "PASS");
    assert.equal(result.testStartIndex, 4);
    assert.equal(result.baselineEndIndex, 16);
    assert.equal(h.service.getReadings().length, 17);
    assert.equal(h.service.getReadings()[0]?.T_SUCTION, -1);
});

it("restarts baseline collection if a knob leaves the allowed range", () => {
    const h = harness();
    h.until(0, 1000);
    assert.equal(h.feed(1250, { P_EVAP: 2.38 }).stage, "SETUP");
    assert.equal(h.until(1500, 4250).status, "RUNNING");
    const result = h.feed(4500);
    finished(result, "PASS");
    assert.equal(result.testStartIndex, 6);
    assert.equal(h.service.getReadings()[6]?.recordedAtMilliseconds, epoch + 1500);
});

it("does not extend the setup deadline when baseline collection restarts", () => {
    const h = harness();
    h.until(0, 8000, { T_SUCTION: -1 });
    h.until(8250, 10000);
    finished(h.service.tick(epoch + 10001), "ERROR");
});

it("completes T01 only after a full accepted baseline", () => {
    const h = harness();
    assert.equal(h.until(0, 2750).status, "RUNNING");
    finished(h.feed(3000), "PASS");
});

it("keeps controller failures as FAIL once the baseline can be judged", () => {
    const h = harness();
    const result = h.until(0, 3000, { VALVE_CMD: 100 });
    finished(result, "FAIL");
    assert.equal(result.testStartIndex, 0);
    assert.equal(result.baselineEndIndex, 12);
});

it("does not turn missing data into indefinite RUNNING", () => {
    finished(harness().service.tick(epoch + 2001), "ERROR");
    const h = harness();
    h.feed(0);
    finished(h.service.tick(epoch + 2001), "ERROR");
});

it("rejects a stale replay before judging its alarm flag", () => {
    const h = harness();
    h.feed(0);
    finished(h.service.addReading(reading(0, { ALARM_ACTIVE: true }), epoch + 2001), "ERROR");
});

it("ignores cached duplicates without advancing the baseline", () => {
    const h = harness();
    h.feed(0);
    for (let ms = 250; ms <= 1750; ms += 250) {
        assert.equal(h.feed(ms, { receivedAtMilliseconds: epoch }).status, "RUNNING");
    }
    assert.equal(h.service.getReadings().length, 1);
    finished(h.service.tick(epoch + 2001), "ERROR");
});

it("still checks status on duplicate packets", () => {
    const h = harness();
    h.feed(0);
    finished(h.feed(250, { receivedAtMilliseconds: epoch, transport_quality: "DISCONNECTED" }), "ERROR");
});

it("rejects backward application time and future observation timestamps", () => {
    const h = harness();
    h.feed(0);
    h.service.tick(epoch + 500);
    finished(h.service.tick(epoch + 499), "ERROR");
    finished(harness().feed(0, { recordedAtMilliseconds: epoch + 100 }), "ERROR");
});

it("rejects gaps and out-of-order readings", () => {
    const h = harness();
    h.feed(0);
    finished(h.feed(2250), "ERROR");
    const other = harness();
    other.feed(0);
    other.feed(250);
    finished(other.feed(500, { receivedAtMilliseconds: epoch + 100 }), "ERROR");
});

it("invalid input and controller faults terminate even during setup", () => {
    finished(harness().feed(0, { SH: null }), "ERROR");
    finished(harness().feed(0, { SENSOR_VALID: false }), "ERROR");
    finished(harness().feed(0, { APP_VERSION: "wrong-version" }), "ERROR");
    finished(harness().feed(0, { ALARM_ACTIVE: true }), "FAIL");
    finished(harness().feed(0, { FAULT_REQUEST: true }), "FAIL");
    finished(harness().feed(0, { STATE: "FAULT" }), "FAIL");
    finished(harness().feed(0, { T_SUCTION: -1, VALVE_CMD: 101 }), "FAIL");
});

it("cancels as ABORTED and keeps completed results and evidence unchanged", () => {
    finished(harness().service.cancel(), "ABORTED");
    const h = harness();
    h.baseline();
    const before = h.service.getReadings();
    finished(h.feed(10000, { SH: null }), "PASS");
    finished(h.service.cancel(), "PASS");
    finished(h.service.tick(epoch + 10000), "PASS");
    assert.deepEqual(h.service.getReadings(), before);
    const copy = h.service.getReadings();
    copy.length = 0;
    assert.equal(h.service.getReadings().length, before.length);
});

it("T02 waits for the user action and then the controller response", () => {
    const h = harness("T02");
    assert.equal(h.baseline().stage, "STIMULUS");
    assert.equal(h.feed(step).stage, "STIMULUS");
    assert.equal(h.feed(3500, { T_SUCTION: 1 }).stage, "RESPONSE");
    assert.equal(h.feed(3750, { T_SUCTION: 1 }).status, "RUNNING");
    finished(h.feed(4000, { T_SUCTION: 1, VALVE_CMD: 55 }), "PASS");
});

it("T02 can pass on the first successful response without a hold", () => {
    const h = harness("T02");
    h.baseline();
    finished(h.feed(step, { T_SUCTION: 1, VALVE_CMD: 55 }), "PASS");
});

it("T02 accepts gradual knob adjustment after the accepted baseline", () => {
    const h = harness("T02");
    h.baseline();
    for (const [index, temperature] of [-3, -2, -1, 0].entries()) {
        assert.equal(h.feed(step + index * 250, { T_SUCTION: temperature }).stage, "STIMULUS");
    }
    finished(h.feed(4250, { T_SUCTION: 1, VALVE_CMD: 55 }), "PASS");
});

it("T02 measures changes from the end of the accepted baseline", () => {
    const h = harness("T02");
    h.feed(0, { T_SUCTION: -3.5, VALVE_CMD: 60 });
    h.until(250, 3000, { T_SUCTION: -4.5, VALVE_CMD: 40 });
    finished(h.feed(step, { T_SUCTION: 0.5, VALVE_CMD: 45 }), "PASS");
});

it("T02 accepts the response deadline boundary and rejects a late response", () => {
    const h = harness("T02");
    h.baseline();
    h.until(step, 8000, { T_SUCTION: 1 });
    finished(h.feed(8250, { T_SUCTION: 1, VALVE_CMD: 55 }), "PASS");
    const late = harness("T02");
    late.baseline();
    late.until(step, 8250, { T_SUCTION: 1 });
    finished(late.feed(8251, { T_SUCTION: 1, VALVE_CMD: 55 }), "FAIL");
});

it("T02 times out a missing response while valid readings continue", () => {
    const h = harness("T02");
    h.baseline();
    assert.equal(h.until(step, 8250, { T_SUCTION: 1 }).status, "RUNNING");
    finished(h.service.tick(epoch + 8251), "FAIL");
});

it("T02 times out the operator action separately from controller response", () => {
    const h = harness("T02");
    h.baseline();
    h.until(step, 13000);
    finished(h.service.tick(epoch + 13001), "ERROR");
});

it("T02 reports incorrect pressure or a removed stimulus as ERROR", () => {
    const h = harness("T02");
    h.baseline();
    finished(h.feed(step, { P_EVAP: 2.38 }), "ERROR");
    const other = harness("T02");
    other.baseline();
    other.feed(step, { T_SUCTION: 1 });
    finished(other.feed(3500), "ERROR");
});

it("T03 observes continuous DEFROST telemetry and NORMAL recovery", () => {
    const h = harness("T03");
    assert.equal(h.baseline().stage, "STIMULUS");
    assert.equal(h.feed(step, { DEFROST_REQUEST: true }).stage, "RESPONSE");
    assert.equal(h.feed(step + 250, { DEFROST_REQUEST: true, STATE: "DEFROST", VALVE_CMD: 0 }).stage, "DEFROST");
    const recoveryAt = step + 250 + config.defrost_duration_ms;
    h.until(step + 500, recoveryAt - 250, { DEFROST_REQUEST: true, STATE: "DEFROST", VALVE_CMD: 0 });
    assert.equal(h.feed(recoveryAt, { DEFROST_REQUEST: true, STATE: "NORMAL" }).stage, "RECOVERY");
    finished(h.until(recoveryAt + 250, recoveryAt + config.recovery_hold_ms), "PASS");
});

it("T03 accepts DEFROST on the request sample", () => {
    const h = harness("T03");
    h.baseline();
    assert.equal(h.feed(step, { DEFROST_REQUEST: true, STATE: "DEFROST", VALVE_CMD: 0 }).stage, "DEFROST");
});

it("T03 keeps 30 s active defrost and 5 s drip-off in DEFROST, then observes another 5 s in NORMAL", () => {
    const h = harness("T03");
    h.baseline();
    const defrost = { DEFROST_REQUEST: true, STATE: "DEFROST", VALVE_CMD: 0, T_SUCTION: 5, T_SAT: 99, SH: 99 } as const;
    assert.equal(h.feed(step, defrost).stage, "DEFROST");
    assert.equal(h.until(step + 250, step + 30000, defrost).stage, "DEFROST");
    assert.equal(h.until(step + 30250, step + 34750, defrost).stage, "DEFROST");
    const recoveryAt = step + 35000;
    assert.equal(h.feed(recoveryAt, { DEFROST_REQUEST: true }).stage, "RECOVERY");
    assert.equal(h.until(recoveryAt + 250, recoveryAt + 4750).status, "RUNNING");
    finished(h.feed(recoveryAt + 5000), "PASS");
});

it("T03 fails if NORMAL continues beyond the DEFROST entry window", () => {
    const h = harness("T03");
    h.baseline();
    h.until(step, step + config.defrost_entry_timeout_ms + 250, { DEFROST_REQUEST: true });
    finished(h.service.getProgress(), "FAIL");
});

it("T03 rejects a second request but allows the first request to stay held", () => {
    const h = harness("T03");
    h.baseline();
    h.feed(step, { DEFROST_REQUEST: true });
    h.feed(step + 250, { DEFROST_REQUEST: false });
    finished(h.feed(step + 500, { DEFROST_REQUEST: true }), "ERROR");
});

it("T03 fails when NORMAL returns too early", () => {
    const h = harness("T03");
    h.baseline();
    h.feed(step, { DEFROST_REQUEST: true, STATE: "DEFROST", VALVE_CMD: 0 });
    h.until(step + 250, step + 30000, { DEFROST_REQUEST: true, STATE: "DEFROST", VALVE_CMD: 0 });
    finished(h.feed(step + 30250, { DEFROST_REQUEST: true }), "FAIL");
});

it("T03 fails if DEFROST never returns to NORMAL", () => {
    const h = harness("T03");
    h.baseline();
    h.until(step, step + config.defrost_duration_ms + config.defrost_tolerance_ms, {
        DEFROST_REQUEST: true, STATE: "DEFROST", VALVE_CMD: 0,
    });
    finished(h.service.tick(epoch + step + config.defrost_duration_ms + config.defrost_tolerance_ms + 1), "FAIL");
});

it("T03 treats a telemetry blackout as ERROR even during DEFROST", () => {
    const h = harness("T03");
    h.baseline();
    h.feed(step, { DEFROST_REQUEST: true, STATE: "DEFROST", VALVE_CMD: 0 });
    finished(h.service.tick(epoch + step + config.max_sample_age_ms + 1), "ERROR");
});
