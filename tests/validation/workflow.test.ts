import assert from "node:assert/strict";
import { it } from "vitest";
import { LEGACY_CRITERIA as DEMO_CRITERIA, type Sample, type Scenario } from "../../src/contract.js";
import { Simulator } from "../../src/simulator.js";
import { Workflow } from "../../src/workflow.js";

const epoch = Date.parse("2026-11-02T12:00:00Z");

function harness(scenario: Scenario = "T01") {
    const simulator = new Simulator(DEMO_CRITERIA);
    const workflow = new Workflow(scenario, "MOCK", "Matus", DEMO_CRITERIA, epoch, "test-id");
    const feed = (ms: number, overrides: Partial<Sample> = {}) => {
        workflow.ingest({ ...simulator.sample(epoch + ms), ...overrides }, epoch + ms);
        return workflow.getProgress();
    };
    const until = (start: number, end: number, overrides: Partial<Sample> = {}) => {
        for (let ms = start; ms <= end; ms += 250) feed(ms, overrides);
    };
    return { workflow, simulator, feed, until };
}

it("maps SETUP and BASELINE into the existing UI baseline stage", () => {
    const h = harness();
    h.feed(0, { T_SUCTION: -1 });
    assert.equal(h.workflow.getProgress().stage, "SETUP");
    assert.equal(h.workflow.stage, "BASELINE");
    assert.ok(h.workflow.run.reason.includes("-4 C"));
    h.feed(250);
    assert.equal(h.workflow.getProgress().stage, "BASELINE");
    assert.equal(h.workflow.stage, "BASELINE");
    assert.equal(h.workflow.run.reason, "Collecting the normal baseline.");
});

it("uses the service verdict instead of accepting only the last baseline sample", () => {
    const h = harness();
    h.until(0, 2750, { T_SAT: -8, SH: 4 });
    h.feed(3000);
    assert.equal(h.workflow.run.status, "FAIL");
    const progress = h.workflow.getProgress();
    assert.ok(progress.status === "COMPLETED");
    assert.equal(progress.result.verdict, "FAIL");
    assert.ok(h.workflow.run.reason.includes("expected saturation"));
});

it("preserves setup evidence while validating the accepted test window", () => {
    const h = harness();
    h.until(0, 750, { T_SUCTION: -1 });
    h.until(1000, 4000);
    assert.equal(h.workflow.run.status, "PASS");
    assert.equal(h.workflow.run.samples.length, 17);
    assert.equal(h.workflow.getProgress().testStartIndex, 4);
    assert.equal(h.workflow.getProgress().baselineEndIndex, 16);
    assert.equal(h.workflow.run.workflow_version, "2.0.0");
    assert.ok(h.workflow.run.reason.length > 0);
    assert.equal(h.workflow.run.ended_at, new Date(epoch + 4000).toISOString());
    assert.equal(h.workflow.run.official_acceptance, false);
});

it("keeps the operator instruction and maps pending response progress", () => {
    const h = harness("T02");
    h.until(0, 3000);
    assert.equal(h.workflow.stage, "STIMULUS");
    assert.ok(h.workflow.run.reason.includes("5 C"));
    h.simulator.temperature = 1;
    h.feed(3250, { VALVE_CMD: 40 });
    assert.equal(h.workflow.stage, "RESPONSE");
    assert.equal(h.workflow.run.status, "RUNNING");
    assert.equal(h.workflow.run.reason, "Waiting for the controller response.");
    h.feed(3500, { VALVE_CMD: 55 });
    assert.equal(h.workflow.stage, "COMPLETE");
    assert.equal(h.workflow.run.status, "PASS");
});

it("lets tick finish the run through the service deadline", () => {
    const h = harness("T02");
    h.until(0, 3000);
    h.simulator.temperature = 1;
    h.until(3250, 8250, { VALVE_CMD: 40 });
    h.workflow.tick(epoch + 8251);
    assert.equal(h.workflow.run.status, "FAIL");
    assert.equal(h.workflow.stage, "COMPLETE");
    const progress = h.workflow.getProgress();
    assert.ok(progress.status === "COMPLETED");
    assert.equal(progress.result.verdict, "FAIL");
    assert.ok(h.workflow.run.reason.includes("deadline"));
});

it("synchronizes cancellation and protects terminal evidence", () => {
    const h = harness();
    h.feed(0);
    h.workflow.cancel(epoch + 100);
    const snapshot = structuredClone(h.workflow.run);
    const progress = h.workflow.getProgress();
    assert.ok(progress.status === "COMPLETED");
    assert.equal(progress.result.verdict, "ABORTED");
    h.feed(500);
    h.workflow.tick(epoch + 500);
    h.workflow.finish("ERROR", "Later error", epoch + 500);
    assert.deepEqual(h.workflow.run, snapshot);
});

it("synchronizes an external persistence error with the service", () => {
    const h = harness();
    h.feed(0);
    h.workflow.finish("ERROR", "Evidence persistence failed: database unavailable", epoch + 100);
    assert.equal(h.workflow.run.status, "ERROR");
    const progress = h.workflow.getProgress();
    assert.ok(progress.status === "COMPLETED");
    assert.equal(progress.result.verdict, "ERROR");
    assert.deepEqual(progress.result.reasons, [h.workflow.run.reason]);
});

it("synchronizes malformed transport data as ERROR", () => {
    const h = harness();
    h.workflow.ingest({ SH: "bad" }, epoch);
    assert.equal(h.workflow.run.status, "ERROR");
    const progress = h.workflow.getProgress();
    assert.ok(progress.status === "COMPLETED");
    assert.equal(progress.result.verdict, "ERROR");
});

it("keeps a duplicate that explains a final error but ignores healthy repeats", () => {
    const h = harness();
    const packet = h.simulator.sample(epoch);
    h.workflow.ingest(packet, epoch);
    h.workflow.ingest(packet, epoch + 250);
    assert.equal(h.workflow.run.samples.length, 1);
    h.workflow.ingest({ ...packet, SENSOR_VALID: false }, epoch + 500);
    assert.equal(h.workflow.run.status, "ERROR");
    assert.equal(h.workflow.run.samples.length, 2);
    assert.equal(h.workflow.run.samples.at(-1)?.SENSOR_VALID, false);
});

it("can record a valid ERROR end time when the application clock is invalid", () => {
    const h = harness();
    h.feed(0);
    h.workflow.tick(NaN);
    assert.equal(h.workflow.run.status, "ERROR");
    assert.ok(h.workflow.run.ended_at);
    assert.ok(Date.parse(h.workflow.run.ended_at) >= epoch);
});
