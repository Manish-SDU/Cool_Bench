import assert from "node:assert/strict";
import { it } from "vitest";
import { LEGACY_CRITERIA as DEMO_CRITERIA, type Sample, type Scenario } from "../../src/contract.js";
import { Simulator } from "../../src/simulator.js";
import { Workflow } from "../../src/workflow.js";
import {
    mapTestValidationSettings, ReadingProcessingService, TestValidationService,
    type TestValidationCheck,
} from "../../src/validation/index.js";

const epoch = Date.parse("2026-11-02T12:00:00Z");

function harness(scenario: Scenario = "T01") {
    const simulator = new Simulator(DEMO_CRITERIA);
    const workflow = new Workflow(scenario, "MOCK", "Matus", DEMO_CRITERIA, epoch, "test-id");
    const feed = (ms: number, overrides: Partial<Sample> = {}) => workflow.ingest({ ...simulator.sample(epoch + ms), ...overrides }, epoch + ms);
    const until = (from: number, to: number, overrides: Partial<Sample> = {}) => {
        for (let ms = from; ms <= to; ms += 250) feed(ms, overrides);
    };
    return { workflow, simulator, feed, until };
}

function check(checks: TestValidationCheck[], name: string): TestValidationCheck {
    const found = checks.find(item => item.name === name);
    assert.ok(found, `Missing check: ${name}`);
    return found;
}

for (const scenario of ["T01", "T02", "T03"] as const) {
    it(`${scenario}: returns actual successful checks and copies them to the run`, () => {
        const h = harness(scenario);
        for (let ms = 0; ms <= 45000 && h.workflow.run.status === "RUNNING"; ms += 250) {
            if (h.workflow.stage !== "BASELINE") {
                if (scenario === "T02") h.simulator.temperature = 1;
                if (scenario === "T03") h.simulator.defrost = true;
            }
            h.feed(ms);
        }
        assert.equal(h.workflow.run.status, "PASS");
        const progress = h.workflow.getProgress();
        assert.ok(progress.status === "COMPLETED");
        const checks = progress.result.checks;
        assert.ok(checks.length > 15);
        assert.ok(checks.every(item => item.passed && item.reason.length > 0));
        assert.equal(new Set(checks.map(item => item.name)).size, checks.length);
        assert.deepEqual(h.workflow.run.checks, checks);
        for (const name of ["Connection quality", "Sensor validity", "Controller application version", "Baseline duration", "Superheat calculation"]) {
            assert.equal(check(checks, name).passed, true);
        }
        if (scenario === "T02") {
            for (const name of ["Superheat increase", "Valve opening increase", "Combined opening response", "Response deadline"]) assert.equal(check(checks, name).passed, true);
        }
        if (scenario === "T03") {
            for (const name of ["Single defrost request", "Defrost state sequence", "Defrost valve command", "Defrost entry deadline", "Defrost duration", "Recovery observation duration", "Recovery NORMAL state", "No repeated cycle after recovery"]) assert.equal(check(checks, name).passed, true);
            assert.equal(checks.some(item => item.name === "Recovery defrost request released"), false);
        }
    });
}

for (const testCase of [
    { values: { transport_quality: "DISCONNECTED" }, name: "Connection quality" },
    { values: { SENSOR_VALID: false }, name: "Sensor validity" },
    { values: { APP_VERSION: "wrong-version" }, name: "Controller application version" },
] as const) {
    it(`reports ${testCase.name} as failed without inventing later test checks`, () => {
        const h = harness();
        h.feed(0, testCase.values);
        assert.equal(h.workflow.run.status, "ERROR");
        assert.equal(check(h.workflow.run.checks, testCase.name).passed, false);
        assert.equal(h.workflow.run.checks.some(item => item.name === "Baseline duration"), false);
        assert.equal(h.workflow.run.checks.some(item => item.name === "Superheat calculation"), false);
    });
}

it("does not mark semantic checks passed when required fields are unusable", () => {
    const h = harness();
    h.feed(0, { SH: null });
    assert.equal(check(h.workflow.run.checks, "Required reading fields").passed, false);
    assert.equal(h.workflow.run.checks.some(item => item.name === "Connection quality"), false);
});

it("allows unavailable T_SAT and SH only during the T03 DEFROST interval", () => {
    const h = harness("T03");
    h.until(0, 3000);
    h.simulator.defrost = true;
    for (let ms = 3250; ms <= 50000 && h.workflow.run.status === "RUNNING"; ms += 250) {
        const sample = h.simulator.sample(epoch + ms);
        if (sample.STATE === "DEFROST") {
            sample.T_SAT = null;
            sample.SH = null;
        }
        h.workflow.ingest(sample, epoch + ms);
    }

    assert.equal(h.workflow.run.status, "PASS");
    assert.ok(h.workflow.run.samples.some(sample => sample.STATE === "DEFROST" && sample.T_SAT === null && sample.SH === null));
});

it("accepts unavailable new controller diagnostics without treating them as false", () => {
    const sample = new Simulator().sample(epoch);
    sample.SMV_POS = null;
    sample.SMV_ENABLED = null;
    sample.SMV_CONFIG_ERROR = null;
    sample.PHYSICAL_SENSOR_VALID = null;
    sample.SIMULATION_MODE = null;

    const processed = new ReadingProcessingService().process(sample, epoch);

    assert.equal(processed.readingValidationResult.valid, true);
    assert.equal(processed.SMV_POS, null);
    assert.equal(processed.SMV_ENABLED, null);
    assert.equal(processed.SMV_CONFIG_ERROR, null);
    assert.equal(processed.PHYSICAL_SENSOR_VALID, null);
    assert.equal(processed.SIMULATION_MODE, null);
});

it("does not accept a T02 superheat rise below the current 5 K draft target", () => {
    const h = harness("T02");
    h.until(0, 3000);
    const baseline = h.workflow.run.samples.at(-1);
    assert.ok(baseline?.SH !== null && baseline?.SH !== undefined);
    h.simulator.temperature = 1;
    for (let ms = 3250; ms <= 8500 && h.workflow.run.status === "RUNNING"; ms += 250) {
        h.feed(ms, { SH: baseline.SH + 4.9 });
    }

    assert.equal(h.workflow.run.status, "FAIL");
    assert.equal(check(h.workflow.run.checks, "Superheat increase").passed, false);
});

it("records an actual application error for malformed transport packets", () => {
    const h = harness();
    h.workflow.ingest({ SH: "bad" }, epoch);
    assert.deepEqual(h.workflow.run.checks.map(item => [item.name, item.passed]), [["Application execution", false]]);
});

it("reports invalid settings and an empty recording without unperformed passes", () => {
    const processor = new ReadingProcessingService();
    const settings = mapTestValidationSettings(DEMO_CRITERIA, "MOCK");
    settings.calculationToleranceKelvin = -1;
    const invalid = new TestValidationService(settings).checkReadings([processor.process(new Simulator().sample(epoch), epoch)]);
    assert.equal(invalid.verdict, "ERROR");
    assert.deepEqual(invalid.checks.map(item => [item.name, item.passed]), [["Test settings", false]]);
    const empty = new TestValidationService(mapTestValidationSettings(DEMO_CRITERIA, "MOCK")).validateNormalSuperheat([]);
    assert.equal(empty.verdict, "ERROR");
    assert.deepEqual(empty.checks.map(item => [item.name, item.passed]), [["Readings available", false]]);
});

it("reports a calculation failure independently of the normal operating band", () => {
    const h = harness();
    h.until(0, 3000, { SH: 7.5 });
    assert.equal(h.workflow.run.status, "FAIL");
    assert.equal(check(h.workflow.run.checks, "Superheat calculation").passed, false);
    assert.equal(check(h.workflow.run.checks, "Baseline superheat band").passed, true);
});

it("can pass both reference checks but fail reported-value consistency", () => {
    const h = harness();
    h.until(0, 3000, { T_SAT: -9.1, SH: 6.9 });
    assert.equal(h.workflow.run.status, "FAIL");
    assert.equal(check(h.workflow.run.checks, "Saturation temperature calculation").passed, true);
    assert.equal(check(h.workflow.run.checks, "Superheat calculation").passed, true);
    assert.equal(check(h.workflow.run.checks, "Reported-value consistency").passed, false);
});

it("distinguishes overall valve bounds from the normal-operation band", () => {
    const h = harness();
    h.until(0, 3000, { VALVE_CMD: 90 });
    assert.equal(h.workflow.run.status, "FAIL");
    assert.equal(check(h.workflow.run.checks, "Valve command bounds").passed, true);
    assert.equal(check(h.workflow.run.checks, "Baseline valve command").passed, false);
});

it("preserves evaluated baseline checks on cancellation without marking the response passed", () => {
    const h = harness("T02");
    h.until(0, 3000);
    const progress = h.workflow.getProgress();
    assert.ok(progress.status === "RUNNING");
    assert.deepEqual(progress.checks, h.workflow.run.checks);
    h.workflow.cancel(epoch + 3100);
    assert.equal(h.workflow.run.status, "ABORTED");
    assert.equal(check(h.workflow.run.checks, "Baseline duration").passed, true);
    assert.equal(h.workflow.run.checks.some(item => item.name === "Response deadline"), false);
    assert.equal(h.workflow.run.checks.some(item => item.name === "Valve opening increase"), false);
    assert.deepEqual(h.workflow.run.checks, progress.checks);
});

it("cancellation before any observation has no invented checks", () => {
    const h = harness();
    h.workflow.cancel(epoch);
    assert.deepEqual(h.workflow.run.checks, []);
});

it("copies checkpoint checks without sharing the service's array", () => {
    const h = harness("T02");
    h.until(0, 3000);
    const progress = h.workflow.getProgress();
    assert.ok(progress.status === "RUNNING");
    const first = progress.checks[0];
    assert.ok(first);
    first.passed = false;
    const uiCheck = h.workflow.run.checks[0];
    assert.ok(uiCheck);
    uiCheck.passed = false;
    const fresh = h.workflow.getProgress();
    assert.ok(fresh.status === "RUNNING");
    assert.ok(fresh.checks.every(item => item.passed));
});

it("T02 records a missing valve increase and deadline when the valve is stuck", () => {
    const h = harness("T02");
    h.until(0, 3000);
    h.simulator.temperature = 1;
    h.until(3250, 8500, { VALVE_CMD: 40 });
    assert.equal(h.workflow.run.status, "FAIL");
    assert.equal(check(h.workflow.run.checks, "Superheat increase").passed, true);
    assert.equal(check(h.workflow.run.checks, "Valve opening increase").passed, false);
    assert.equal(check(h.workflow.run.checks, "Response deadline").passed, false);
    assert.equal(check(h.workflow.run.checks, "Baseline duration").passed, true);
});

it("T02 requires a combined response even when each increase was separately observed", () => {
    const h = harness("T02");
    h.simulator.pressure = 2.15;
    h.until(0, 3000);
    h.simulator.temperature = 1;
    h.simulator.pressure = 2.35;
    h.feed(3250, { VALVE_CMD: 55 });
    h.simulator.pressure = 2.15;
    h.until(3500, 8500, { VALVE_CMD: 40 });
    assert.equal(h.workflow.run.status, "FAIL");
    assert.equal(check(h.workflow.run.checks, "Superheat increase").passed, true);
    assert.equal(check(h.workflow.run.checks, "Valve opening increase").passed, true);
    assert.equal(check(h.workflow.run.checks, "Combined opening response").passed, false);
});

it("T03 does not report duration or recovery passed when DEFROST is never entered", () => {
    const h = harness("T03");
    h.until(0, 3000);
    h.until(3250, 7500, { DEFROST_REQUEST: true });
    assert.equal(h.workflow.run.status, "FAIL");
    assert.equal(check(h.workflow.run.checks, "Defrost entry deadline").passed, false);
    assert.equal(h.workflow.run.checks.some(item => item.name === "Defrost duration"), false);
    assert.equal(h.workflow.run.checks.some(item => item.name === "Recovery observation duration"), false);
});

it("T03 records the powered-on sequence and validates normal recovery", () => {
    const h = harness("T03");
    h.until(0, 3000);
    h.simulator.defrost = true;
    h.feed(3250);
    h.until(3500, 38250);
    assert.equal(h.workflow.stage, "RECOVERY");
    h.until(38500, 43500);
    assert.equal(h.workflow.run.status, "PASS");
    assert.equal(check(h.workflow.run.checks, "Defrost duration").passed, true);
    assert.equal(check(h.workflow.run.checks, "Recovery NORMAL state").passed, true);
});

it("records persistence failures alongside already evaluated checks", () => {
    const h = harness("T02");
    h.until(0, 3000);
    h.workflow.finish("ERROR", "Evidence persistence failed: disk full", epoch + 3100);
    assert.equal(check(h.workflow.run.checks, "Baseline duration").passed, true);
    assert.equal(check(h.workflow.run.checks, "Application execution").passed, false);
    const progress = h.workflow.getProgress();
    assert.ok(progress.status === "COMPLETED");
    assert.deepEqual(progress.result.checks, h.workflow.run.checks);
});
