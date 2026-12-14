import { describe, expect, it } from 'vitest';
import { LEGACY_CRITERIA as DEMO_CRITERIA, liveTestCriteria, parseCriteria, parseSample, referenceTemperature, type Mode, type Sample, type Scenario } from '../src/contract';
import { Simulator } from '../src/simulator';
import { Workflow } from '../src/workflow';
import { samplesCsv } from '../src/evidence';

const epoch = Date.parse('2026-10-23T10:00:00Z');
// Draft v0.4 values: 3 s baseline hold, 5 s T02 response, 2 s defrost entry, 35 +/- 2 s defrost, 5 s recovery.
const BASE = DEMO_CRITERIA.baseline_hold_ms;
const STEP = BASE + 250;
const DEFROST_END = STEP + DEMO_CRITERIA.defrost_duration_ms;
const PASS_AT = DEFROST_END + DEMO_CRITERIA.recovery_hold_ms;

function harness(scenario: Scenario = 'T01', mode: Mode = 'MOCK') {
  const simulator = new Simulator(DEMO_CRITERIA);
  const config = structuredClone(DEMO_CRITERIA);
  if (mode === 'LIVE') config.approval = { approved_by: 'Test fixture', approved_at: new Date(epoch).toISOString() };
  const workflow = new Workflow(scenario, mode, 'Manish', config, epoch, 'test-id');
  const feed = (ms: number, overrides: Partial<Sample> = {}) => {
    const sample = { ...simulator.sample(epoch + ms), ...overrides };
    if (mode === 'LIVE' && !overrides.transport_quality) sample.transport_quality = 'LIVE_VALID';
    workflow.ingest(sample, epoch + ms);
  };
  const until = (start: number, end: number, overrides: Partial<Sample> = {}) => {
    for (let ms = start; ms <= end; ms += 250) feed(ms, overrides);
  };
  const baseline = () => until(0, BASE);
  return { simulator, workflow, feed, until, baseline, config };
}

describe('normalized contract and reference', () => {
  it('uses independent interpolation and exact endpoints, without extrapolation', () => {
    expect(referenceTemperature(DEMO_CRITERIA, 1.783)).toBe(-16);
    expect(referenceTemperature(DEMO_CRITERIA, 2.209)).toBeCloseTo(-10.5, 9);
    expect(referenceTemperature(DEMO_CRITERIA, 2.807)).toBe(-4);
    expect(() => referenceTemperature(DEMO_CRITERIA, 2.808)).toThrow('outside');
    expect(() => referenceTemperature(DEMO_CRITERIA, 1.782)).toThrow('outside');
  });
  it('preserves the unapproved legacy mock parameters', () => {
    expect(DEMO_CRITERIA).toMatchObject({
      approval: null, target_temperature_c: -4, target_pressure_bar: 2.25, sh_tolerance_k: 1,
      normal_sh_min_k: 4, normal_sh_max_k: 8, valve_min_pct: 20, valve_max_pct: 80,
      high_temperature_step_c: 5, high_sh_increase_k: 5, high_valve_increase_pct: 5,
      high_response_timeout_ms: 5000, defrost_entry_timeout_ms: 2000,
      defrost_duration_ms: 35000, defrost_tolerance_ms: 2000, recovery_hold_ms: 5000,
    });
    expect(referenceTemperature(DEMO_CRITERIA, 2.25)).toBeCloseTo(-10.012, 3);
  });
  it.each([
    { SH: NaN }, { P_EVAP: Infinity }, { DEFROST_REQUEST: 1 }, { STATE: 1 },
    { transport_quality: 'GOOD' }, { APP_VERSION: '' }, { sample_received_at: '2026-10-23T10:00:00' },
    { SMV_POS: NaN }, { SMV_POS: 100.1 }, { SMV_ENABLED: 'true' },
  ])('rejects malformed telemetry %j', overrides => {
    const sample = new Simulator().sample(epoch);
    expect(() => parseSample({ ...sample, ...overrides })).toThrow();
  });
  it('preserves unknown engineering values for stage-aware validation', () => {
    const sample = new Simulator().sample(epoch);
    expect(parseSample({ ...sample, SH: null }).SH).toBeNull();
    expect(parseSample({ ...sample, STATE: 'DEFROST', T_SAT: null, SH: null })).toMatchObject({
      T_SAT: null,
      SH: null,
    });
  });
  it('records new SMV and sensor diagnostics without applying new verdict rules', () => {
    const h = harness();
    h.until(0, BASE, {
      SMV_POS: 47.5, SMV_ENABLED: false, SMV_CONFIG_ERROR: true,
      PHYSICAL_SENSOR_VALID: false, SIMULATION_MODE: true,
    });
    expect(h.workflow.run.status).toBe('PASS');
    expect(h.workflow.run.samples[h.workflow.run.samples.length - 1]).toMatchObject({
      SMV_POS: 47.5, SMV_ENABLED: false, SMV_CONFIG_ERROR: true,
      PHYSICAL_SENSOR_VALID: false, SIMULATION_MODE: true,
    });
  });
  it.each([
    { valve_max_pct: 101 }, { valve_min_pct: 90 }, { pressure_unit: 'bar(g)' },
    { reference_points: [[3, -5], [2, -10]] }, { baseline_hold_ms: 0 },
    { defrost_duration_ms: 1000 }, { high_response_timeout_ms: -1 }, { defrost_entry_timeout_ms: 0 },
    { approval: { approved_by: '', approved_at: 'bad' } }, { id: '' },
    { high_temperature_step_c: 0 }, { target_pressure_bar: 9 },
  ])('rejects invalid acceptance configuration %j', overrides => {
    expect(() => parseCriteria({ ...DEMO_CRITERIA, ...overrides })).toThrow();
  });
});

describe('run lifecycle and quality gates', () => {
  it('requires operator identity, but not live approval', () => {
    expect(() => new Workflow('T01', 'MOCK', ' ', DEMO_CRITERIA, epoch, 'id')).toThrow('operator');
    expect(new Workflow('T01', 'LIVE', 'Manish', DEMO_CRITERIA, epoch, 'id').run.official_acceptance).toBe(false);
  });
  it.each([true, false, null])('runs without approval and records the observed version and simulation flag: %s', simulationMode => {
    const simulator = new Simulator();
    const first = { ...simulator.sample(epoch), transport_quality: 'LIVE_VALID' as const, APP_VERSION: '7.8.0.0' };
    const config = liveTestCriteria(null, first, epoch);
    const workflow = new Workflow('T01', 'LIVE', 'Operator', config, epoch, 'open-controller-test');
    for (let ms = 0; ms <= config.baseline_hold_ms; ms += 250) {
      workflow.ingest({ ...simulator.sample(epoch + ms), transport_quality: 'LIVE_VALID', APP_VERSION: '7.8.0.0', SIMULATION_MODE: simulationMode }, epoch + ms);
    }
    expect(workflow.run.status).toBe('PASS');
    expect(workflow.run.config).toMatchObject({ approval: null, controller_app_version: '7.8.0.0' });
    expect(workflow.run.samples[0]?.SIMULATION_MODE).toBe(simulationMode);
    expect(workflow.run.events.some(event => event.message.includes(simulationMode === true
      ? 'Source: controller simulator' : simulationMode === false ? 'Source: controller reports physical mode' : 'Source: controller simulation mode is unreported'))).toBe(true);
    expect(workflow.run.official_acceptance).toBe(false);
  });
  it('keeps configured version checks and rejects version changes during an open run', () => {
    const sample = { ...new Simulator().sample(epoch), transport_quality: 'LIVE_VALID' as const };
    expect(liveTestCriteria(DEMO_CRITERIA, { ...sample, APP_VERSION: 'other' }, epoch).controller_app_version).toBe(DEMO_CRITERIA.controller_app_version);
    const config = liveTestCriteria(null, sample, epoch);
    const workflow = new Workflow('T01', 'LIVE', 'Operator', config, epoch, 'version-change');
    workflow.ingest({ ...sample, APP_VERSION: 'changed' }, epoch);
    expect(workflow.run.status).toBe('ERROR');
  });
  it.each([null, 'MOCK', 'STALE', 'DISCONNECTED', 'old', 'future'] as const)('does not replace connection errors with an open-run configuration: %s', invalid => {
    const sample = { ...new Simulator().sample(epoch), transport_quality: 'LIVE_VALID' as const };
    const input: Sample | null = invalid === null ? null : invalid === 'old' ? { ...sample, sample_received_at: new Date(epoch - 1001).toISOString() }
      : invalid === 'future' ? { ...sample, sample_received_at: new Date(epoch + 501).toISOString() }
        : { ...sample, transport_quality: invalid };
    expect(() => liveTestCriteria(null, input, epoch)).toThrow();
  });
  it('snapshots run configuration instead of sharing mutable settings', () => {
    const h = harness();
    h.config.sh_tolerance_k = 999;
    expect(h.workflow.run.config.sh_tolerance_k).toBe(1);
  });
  it.each([
    { transport_quality: 'DISCONNECTED' }, { transport_quality: 'STALE' },
    { transport_quality: 'LIVE_VALID' }, { SENSOR_VALID: false }, { SH: null },
    { APP_VERSION: 'wrong-app' }, { sample_received_at: new Date(epoch - 2001).toISOString() },
    { sample_received_at: new Date(epoch + 501).toISOString() },
  ] satisfies Partial<Sample>[])('returns ERROR for unjudgeable input %j', overrides => {
    const h = harness();
    h.feed(0, overrides);
    expect(h.workflow.run.status).toBe('ERROR');
    expect(h.workflow.run.official_acceptance).toBe(false);
  });
  it('cannot accept MOCK samples in a live run', () => {
    const h = harness('T01', 'LIVE');
    h.feed(0, { transport_quality: 'MOCK' });
    expect(h.workflow.run.status).toBe('ERROR');
  });
  it('records malformed packets as ERROR', () => {
    const h = harness();
    h.workflow.ingest({ SH: 'bad' }, epoch);
    expect(h.workflow.run.status).toBe('ERROR');
  });
  it('deduplicates unchanged samples and never advances a hold on repeated packets', () => {
    const h = harness();
    const sample = h.simulator.sample(epoch);
    for (let ms = 0; ms <= 2000; ms += 250) h.workflow.ingest(sample, epoch + ms);
    expect(h.workflow.run.status).toBe('RUNNING');
    expect(h.workflow.run.samples).toHaveLength(1);
    h.workflow.tick(epoch + 2001);
    expect(h.workflow.run.status).toBe('ERROR');
  });
  it('rejects timestamp regression and excessive telemetry gaps', () => {
    const backwards = harness();
    backwards.feed(0);
    backwards.feed(250, { sample_received_at: new Date(epoch - 1).toISOString() });
    expect(backwards.workflow.run.reason).toContain('out-of-order');
    const gap = harness();
    gap.feed(0);
    gap.feed(2001);
    expect(gap.workflow.run.reason).toContain('missing readings');
  });
  it('errors when no data arrives', () => {
    const h = harness();
    h.workflow.tick(epoch + 2001);
    expect(h.workflow.run.status).toBe('ERROR');
  });
  it('records cancellation and cannot mutate terminal evidence', () => {
    const h = harness();
    h.feed(0);
    h.workflow.cancel(epoch + 10);
    const snapshot = structuredClone(h.workflow.run);
    h.baseline();
    h.workflow.cancel(epoch + BASE + 1000);
    expect(h.workflow.run).toEqual(snapshot);
    expect(snapshot.status).toBe('ABORTED');
  });
});

describe('T01 normal superheat', () => {
  it('passes the synthetic baseline but never claims official acceptance', () => {
    const h = harness();
    h.baseline();
    expect(h.workflow.run.status).toBe('PASS');
    expect(h.workflow.getProgress()).toMatchObject({ status: 'COMPLETED', result: { verdict: 'PASS' } });
    expect(h.workflow.run.official_acceptance).toBe(false);
  });
  it('accepts exact SH tolerance boundary and rejects just outside', () => {
    const boundary = harness();
    const saturation = referenceTemperature(DEMO_CRITERIA, DEMO_CRITERIA.target_pressure_bar);
    const expectedSuperheat = DEMO_CRITERIA.target_temperature_c - saturation;
    boundary.until(0, BASE, { T_SAT: saturation, SH: expectedSuperheat + 1 });
    expect(boundary.workflow.run.status).toBe('PASS');
    const outside = harness();
    outside.until(0, BASE, { T_SAT: saturation, SH: expectedSuperheat + 1.000001 });
    expect(outside.workflow.run.status).toBe('FAIL');
  });
  it('detects internally consistent but independently incorrect T_SAT and SH', () => {
    const h = harness();
    h.until(0, BASE, { T_SAT: -12, SH: 8 });
    expect(h.workflow.run.status).toBe('FAIL');
    expect(h.workflow.run.reason).toContain('expected saturation temperature');
  });
  it('requires SH coherence even when each reported value is individually within reference tolerance', () => {
    const h = harness();
    h.until(0, BASE, { T_SAT: -9.1, SH: 6.9 });
    expect(h.workflow.run.status).toBe('FAIL');
  });
  it.each([{ VALVE_CMD: 101 }, { VALVE_CMD: -0.01 }, { ALARM_ACTIVE: true }])('fails incorrect controller response %j', overrides => {
    const h = harness();
    h.feed(0, overrides);
    expect(h.workflow.run.status).toBe('FAIL');
  });
  it('does not skip an unstable input baseline', () => {
    const h = harness();
    h.until(0, 2750);
    h.feed(3000, { T_SUCTION: -3 });
    h.until(3250, 6000);
    expect(h.workflow.run.status).toBe('RUNNING');
    h.feed(6250);
    expect(h.workflow.run.status).toBe('PASS');
  });
  it('returns ERROR, not FAIL, when setup never becomes valid', () => {
    const h = harness();
    h.until(0, DEMO_CRITERIA.setup_timeout_ms + 250, { T_SUCTION: -2 });
    expect(h.workflow.run.status).toBe('ERROR');
    expect(h.workflow.run.reason).toContain('setup timeout');
  });
});

describe('T02 high superheat', () => {
  it('requires baseline first, then detects the step and opening response', () => {
    const h = harness('T02');
    h.baseline();
    expect(h.workflow.stage).toBe('STIMULUS');
    h.simulator.temperature = 1;
    h.feed(STEP);
    expect(h.workflow.run.status).toBe('PASS');
    expect(h.workflow.getProgress()).toMatchObject({ status: 'COMPLETED', result: { verdict: 'PASS' } });
  });
  it('fails a stuck valve only when the 5 s response deadline expires', () => {
    const h = harness('T02');
    h.baseline();
    h.simulator.temperature = 1;
    h.until(STEP, STEP + 5000, { VALVE_CMD: 40 });
    expect(h.workflow.run.status).toBe('RUNNING');
    h.feed(STEP + 5250, { VALVE_CMD: 40 });
    expect(h.workflow.run.status).toBe('FAIL');
    expect(h.workflow.run.reason).toContain('deadline');
    expect(h.workflow.getProgress()).toMatchObject({ status: 'COMPLETED', result: { verdict: 'FAIL' } });
  });
  it('accepts the response exactly at the deadline, not after', () => {
    const h = harness('T02');
    h.baseline();
    h.simulator.temperature = 1;
    h.until(STEP, STEP + 4750, { VALVE_CMD: 40 });
    h.feed(STEP + 5000, { VALVE_CMD: 50 });
    expect(h.workflow.run.status).toBe('PASS');
  });
  it('does not accept a step smaller than 5 C', () => {
    const h = harness('T02');
    h.baseline();
    h.simulator.temperature = 0.9;
    h.feed(STEP);
    expect(h.workflow.stage).toBe('STIMULUS');
    expect(h.workflow.run.status).toBe('RUNNING');
  });
  it('requires a pressure-stable stimulus and keeps removed inputs unjudgeable', () => {
    const h = harness('T02');
    h.baseline();
    h.feed(STEP, { P_EVAP: 2.36 });
    expect(h.workflow.run.status).toBe('ERROR');
    const removed = harness('T02');
    removed.baseline();
    removed.simulator.temperature = 1;
    removed.feed(STEP, { VALVE_CMD: 40 });
    removed.simulator.temperature = -4;
    removed.feed(STEP + 250);
    expect(removed.workflow.run.status).toBe('ERROR');
  });
});

describe('T03 powered-on defrost and recovery', () => {
  it('passes one 35 s DEFROST interval and NORMAL recovery while the request stays held', () => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrost = true;
    h.until(STEP, PASS_AT - 250);
    expect(h.workflow.run.status).toBe('RUNNING');
    h.feed(PASS_AT);
    expect(h.workflow.run.status).toBe('PASS');
    expect(h.workflow.run.events.map(event => event.stage)).toEqual(['BASELINE', 'STIMULUS', 'DEFROST', 'RECOVERY', 'COMPLETE']);
    const defrostSamples = h.workflow.run.samples.filter(sample => sample.STATE === 'DEFROST');
    expect(defrostSamples).toHaveLength(DEMO_CRITERIA.defrost_duration_ms / 250);
    expect(defrostSamples.every(sample => sample.VALVE_CMD === 0)).toBe(true);
    expect(h.workflow.run.workflow_version).toBe('2.0.0');
    expect(h.workflow.run.samples.at(-1)).toMatchObject({ STATE: 'NORMAL', DEFROST_REQUEST: true });
  });
  it('also passes when the request is a short pulse', () => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrost = true;
    h.feed(STEP);
    h.simulator.defrost = false;
    h.until(STEP + 250, PASS_AT);
    expect(h.workflow.run.status).toBe('PASS');
    expect(h.workflow.run.samples.at(-1)).toMatchObject({ STATE: 'NORMAL', DEFROST_REQUEST: false });
  });
  it('fails when another request is observed after telemetry returns', () => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrost = true;
    h.feed(STEP);
    h.simulator.defrost = false;
    h.until(STEP + 250, DEFROST_END);
    expect(h.workflow.stage).toBe('RECOVERY');
    h.feed(DEFROST_END + 250);
    h.simulator.defrost = true;
    h.feed(DEFROST_END + 500);
    expect(h.workflow.run.status).toBe('ERROR');
    expect(h.workflow.run.reason).toContain('Only one defrost request');
  });
  it('fails when NORMAL continues beyond the DEFROST entry limit', () => {
    const h = harness('T03');
    h.baseline();
    h.until(STEP, STEP + DEMO_CRITERIA.defrost_entry_timeout_ms + 250, { DEFROST_REQUEST: true, STATE: 'NORMAL' });
    expect(h.workflow.run.status).toBe('FAIL');
    expect(h.workflow.getProgress()).toMatchObject({ status: 'COMPLETED', result: { verdict: 'FAIL' } });
  });
  it('does not mistake an unsolicited DEFROST state for an accepted request', () => {
    const h = harness('T03');
    h.baseline();
    h.feed(STEP, { STATE: 'DEFROST', VALVE_CMD: 0 });
    expect(h.workflow.run.status).toBe('FAIL');
  });
  it('fails if NORMAL returns before the allowed DEFROST duration', () => {
    const early = harness('T03');
    early.baseline();
    early.simulator.defrost = true;
    early.feed(STEP);
    early.until(STEP + 250, STEP + 30000);
    early.feed(STEP + 30250, { STATE: 'NORMAL' });
    expect(early.workflow.run.status).toBe('FAIL');
    expect(early.workflow.run.reason).toContain('Defrost duration');
  });
  it('fails when the defrost timer never completes', () => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrost = true;
    h.simulator.defrostDurationMs = DEMO_CRITERIA.defrost_duration_ms + DEMO_CRITERIA.defrost_tolerance_ms + 1000;
    h.until(STEP, STEP + DEMO_CRITERIA.defrost_duration_ms + DEMO_CRITERIA.defrost_tolerance_ms + 250);
    expect(h.workflow.run.status).toBe('FAIL');
  });
  it('rejects a repeated defrost cycle during recovery', () => {
    const repeated = harness('T03');
    repeated.baseline();
    repeated.simulator.defrost = true;
    repeated.until(STEP, DEFROST_END);
    expect(repeated.workflow.stage).toBe('RECOVERY');
    repeated.simulator.defrost = false;
    repeated.feed(DEFROST_END + 250);
    repeated.simulator.defrost = true;
    repeated.feed(DEFROST_END + 500);
    expect(repeated.workflow.run.status).toBe('ERROR');
  });
  it.each([0.000001, 1, 100])('fails a nonzero DEFROST valve command of %s%%', valve => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrost = true;
    h.feed(STEP, { VALVE_CMD: valve });
    expect(h.workflow.run.status).toBe('FAIL');
    expect(h.workflow.run.checks).toContainEqual(expect.objectContaining({ name: 'Defrost valve command', passed: false }));
  });
  it('does not judge normal SH bands, calculations or held baseline knobs during DEFROST', () => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrost = true;
    h.until(STEP, DEFROST_END - 250, { T_SUCTION: 5, P_EVAP: 2.6, T_SAT: 99, SH: 99 });
    h.until(DEFROST_END, PASS_AT);
    expect(h.workflow.run.status).toBe('PASS');
    expect(h.workflow.run.samples.find(sample => sample.STATE === 'DEFROST')?.SH).toBe(99);
  });
  it.each([
    { transport_quality: 'DISCONNECTED' }, { transport_quality: 'STALE' },
    { sample_received_at: new Date(epoch + STEP).toISOString() },
    { VALVE_CMD: null }, { STATE: 'INIT' }, { ALARM_ACTIVE: true },
  ] satisfies Partial<Sample>[])('does not accept unusable or failing DEFROST telemetry %j', overrides => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrost = true;
    h.until(STEP, STEP + 2000);
    h.feed(STEP + 2250, overrides);
    expect(['ERROR', 'FAIL']).toContain(h.workflow.run.status);
    expect(h.workflow.run.samples.at(-1)).toMatchObject(overrides);
  });
  it('errors on a defrost blackout and retains the terminal result', () => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrost = true;
    h.feed(STEP);
    h.simulator.freeze = true;
    h.until(STEP + 250, STEP + 2250);
    expect(h.workflow.run.status).toBe('ERROR');
    const evidence = structuredClone(h.workflow.run);
    h.simulator.freeze = false;
    h.until(STEP + 2500, PASS_AT);
    expect(h.workflow.run).toEqual(evidence);
  });
  it.each([33000, 37000])('accepts the exact DEFROST duration boundary of %s ms', duration => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrostDurationMs = duration;
    h.simulator.defrost = true;
    h.until(STEP, STEP + duration + DEMO_CRITERIA.recovery_hold_ms);
    expect(h.workflow.run.status).toBe('PASS');
  });
  it.each([32750, 37250])('rejects DEFROST duration just outside the boundary: %s ms', duration => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrostDurationMs = duration;
    h.simulator.defrost = true;
    h.until(STEP, STEP + duration + DEMO_CRITERIA.recovery_hold_ms);
    expect(h.workflow.run.status).toBe('FAIL');
  });
  it.each([{ SH: 99 }, { VALVE_CMD: 0 }, { T_SAT: 99 }])('fails incorrect NORMAL recovery %j', overrides => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrost = true;
    h.until(STEP, DEFROST_END - 250);
    h.until(DEFROST_END, PASS_AT, overrides);
    expect(h.workflow.run.status).toBe('FAIL');
  });
  it('allows cancellation during DEFROST with partial evidence', () => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrost = true;
    h.until(STEP, STEP + 1000);
    h.workflow.cancel(epoch + STEP + 1250);
    expect(h.workflow.run.status).toBe('ABORTED');
    expect(h.workflow.run.samples.at(-1)).toMatchObject({ STATE: 'DEFROST', VALVE_CMD: 0 });
  });
});

describe('mock controller', () => {
  it('uses the supplied R513A table and -4 C / 2.25 bar(a) baseline', () => {
    const sample = new Simulator().sample(epoch);
    expect(sample).toMatchObject({ T_SUCTION: -4, P_EVAP: 2.25, T_SAT: -10, VALVE_CMD: 0 });
    expect(sample.SH).toBe(6);
  });
  it('does not retrigger a held request, and a fault overrides defrost', () => {
    const sim = new Simulator();
    sim.defrost = true;
    const request = sim.sample(epoch);
    expect(request).toMatchObject({ STATE: 'DEFROST', VALVE_CMD: 0, DEFROST_REQUEST: true });
    expect(sim.sample(epoch + 1000)).toMatchObject({ STATE: 'DEFROST', VALVE_CMD: 0, sample_received_at: new Date(epoch + 1000).toISOString() });
    expect(sim.sample(epoch + 35000).STATE).toBe('NORMAL');
    expect(sim.sample(epoch + 40000).STATE).toBe('NORMAL');
    sim.defrost = false;
    sim.sample(epoch + 41000);
    sim.defrost = true;
    expect(sim.sample(epoch + 42000).STATE).toBe('DEFROST');
    sim.fault = true;
    const sample = sim.sample(epoch + 42500);
    expect(sample.STATE).toBe('FAULT');
    expect(sample.ALARM_ACTIVE).toBe(true);
    expect(sample.VALVE_CMD).toBe(0);
  });

  it('clears an active defrost cycle when practice inputs are reset', () => {
    const sim = new Simulator();
    sim.defrost = true;
    expect(sim.sample(epoch).STATE).toBe('DEFROST');

    sim.resetDefrost();

    const sample = sim.sample(epoch + 1000);
    expect(sample.STATE).toBe('NORMAL');
    expect(sample.DEFROST_REQUEST).toBe(false);
  });

  describe('sample evidence export', () => {
    it('preserves numeric negatives, unknowns, booleans, units and a stable header', () => {
      const h = harness();
      h.feed(0, { T_SUCTION: 3, P_EVAP: 3, T_SAT: -5, SH: null, VALVE_CMD: 40 });
      const csv = samplesCsv(h.workflow.run);
      expect(csv.split('\r\n')[0]).toBe('sample_received_at,transport_quality,T_SUCTION,P_EVAP,T_SAT,SH,VALVE_CMD,STATE,DEFROST_REQUEST,FAULT_REQUEST,SENSOR_VALID,ALARM_ACTIVE,SMV_POS,SMV_ENABLED,SMV_CONFIG_ERROR,PHYSICAL_SENSOR_VALID,SIMULATION_MODE,APP_VERSION,DEFROST_ACTIVE,RESET_REQUEST,HEARTBEAT');
      expect(csv).toContain('"3","3","-5","","40"');
      expect(csv).toContain('"NORMAL","false","false","true","false"');
    });
    it('escapes quoted version identifiers and neutralizes spreadsheet formula strings', () => {
      const h = harness();
      h.feed(0, { APP_VERSION: '=DANGEROUS("quoted")' });
      expect(samplesCsv(h.workflow.run)).toContain('"\'=DANGEROUS(""quoted"")"');
    });
  });
});
