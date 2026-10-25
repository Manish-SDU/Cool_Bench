import { describe, expect, it } from 'vitest';
import { DEMO_CRITERIA, parseCriteria, parseSample, referenceTemperature, type Mode, type Sample, type Scenario } from '../src/contract';
import { Simulator } from '../src/simulator';
import { Workflow } from '../src/workflow';
import { samplesCsv } from '../src/evidence';

const epoch = Date.parse('2026-10-23T10:00:00Z');

function harness(scenario: Scenario = 'T01', mode: Mode = 'MOCK') {
  const simulator = new Simulator();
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
  const baseline = () => until(0, 2000);
  return { simulator, workflow, feed, until, baseline, config };
}

describe('normalized contract and reference', () => {
  it('uses independent interpolation and exact endpoints, without extrapolation', () => {
    expect(referenceTemperature(DEMO_CRITERIA, 2)).toBe(-10);
    expect(referenceTemperature(DEMO_CRITERIA, 2.5)).toBe(-7.5);
    expect(referenceTemperature(DEMO_CRITERIA, 4)).toBe(0);
    expect(() => referenceTemperature(DEMO_CRITERIA, 4.001)).toThrow('outside');
  });
  it.each([
    { SH: NaN }, { P_EVAP: Infinity }, { DEFROST_REQUEST: 1 }, { STATE: 1 },
    { transport_quality: 'GOOD' }, { APP_VERSION: '' }, { sample_received_at: '2026-10-23T10:00:00' },
  ])('rejects malformed telemetry %j', overrides => {
    const sample = new Simulator().sample(epoch);
    expect(() => parseSample({ ...sample, ...overrides })).toThrow();
  });
  it('accepts null engineering values as unknown, not zero', () => {
    expect(parseSample({ ...new Simulator().sample(epoch), SH: null }).SH).toBeNull();
  });
  it.each([
    { valve_max_pct: 101 }, { valve_min_pct: 90 }, { pressure_unit: 'bar(g)' },
    { reference_points: [[3, -5], [2, -10]] }, { baseline_hold_ms: 0 },
    { defrost_duration_ms: 1000 }, { response_timeout_ms: -1 },
    { approval: { approved_by: '', approved_at: 'bad' } }, { id: '' },
    { high_temperature_step_c: 0 }, { target_pressure_bar: 9 },
  ])('rejects invalid acceptance configuration %j', overrides => {
    expect(() => parseCriteria({ ...DEMO_CRITERIA, ...overrides })).toThrow();
  });
});

describe('run lifecycle and quality gates', () => {
  it('requires operator identity and live approval', () => {
    expect(() => new Workflow('T01', 'MOCK', ' ', DEMO_CRITERIA, epoch, 'id')).toThrow('operator');
    expect(() => new Workflow('T01', 'LIVE', 'Manish', DEMO_CRITERIA, epoch, 'id')).toThrow('approved');
  });
  it('snapshots run configuration instead of sharing mutable settings', () => {
    const h = harness();
    h.config.sh_tolerance_k = 999;
    expect(h.workflow.run.config.sh_tolerance_k).toBe(0.5);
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
    expect(backwards.workflow.run.reason).toContain('Out-of-order');
    const gap = harness();
    gap.feed(0);
    gap.feed(2001);
    expect(gap.workflow.run.reason).toContain('gap');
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
    h.workflow.cancel(epoch + 3000);
    expect(h.workflow.run).toEqual(snapshot);
    expect(snapshot.status).toBe('ABORTED');
  });
});

describe('T01 normal superheat', () => {
  it('passes the synthetic baseline but never claims official acceptance', () => {
    const h = harness();
    h.baseline();
    expect(h.workflow.run.status).toBe('PASS');
    expect(h.workflow.run.checks).toHaveLength(4);
    expect(h.workflow.run.checks.every(check => check.passed)).toBe(true);
    expect(h.workflow.run.official_acceptance).toBe(false);
  });
  it('accepts exact SH tolerance boundary and rejects just outside', () => {
    const boundary = harness();
    boundary.until(0, 2000, { SH: 8.5 });
    expect(boundary.workflow.run.status).toBe('PASS');
    const outside = harness();
    outside.until(0, 2000, { SH: 8.500001 });
    expect(outside.workflow.run.status).toBe('FAIL');
  });
  it('detects internally consistent but independently incorrect T_SAT and SH', () => {
    const h = harness();
    h.until(0, 2000, { T_SAT: -6, SH: 9 });
    expect(h.workflow.run.status).toBe('FAIL');
    expect(h.workflow.run.checks.find(c => c.name === 'independent-reference')?.passed).toBe(false);
  });
  it('requires SH coherence even when each reported value is individually within reference tolerance', () => {
    const h = harness();
    h.until(0, 2000, { T_SAT: -5.5, SH: 7.5 });
    expect(h.workflow.run.status).toBe('FAIL');
  });
  it.each([{ VALVE_CMD: 101 }, { VALVE_CMD: -0.01 }, { ALARM_ACTIVE: true }])('fails incorrect controller response %j', overrides => {
    const h = harness();
    h.feed(0, overrides);
    expect(h.workflow.run.status).toBe('FAIL');
  });
  it('does not skip an unstable input baseline', () => {
    const h = harness();
    h.until(0, 1750);
    h.feed(2000, { T_SUCTION: 4 });
    h.until(2250, 4000);
    expect(h.workflow.run.status).toBe('RUNNING');
    h.feed(4250);
    expect(h.workflow.run.status).toBe('PASS');
  });
  it('returns ERROR, not FAIL, when setup never becomes valid', () => {
    const h = harness();
    h.until(0, 60250, { T_SUCTION: 6 });
    expect(h.workflow.run.status).toBe('ERROR');
    expect(h.workflow.run.reason).toContain('setup timeout');
  });
});

describe('T02 high superheat', () => {
  it('requires baseline first, then detects the step and opening response', () => {
    const h = harness('T02');
    h.baseline();
    expect(h.workflow.stage).toBe('STIMULUS');
    h.simulator.temperature = 6;
    h.feed(2250);
    expect(h.workflow.run.status).toBe('PASS');
    expect(h.workflow.run.checks.at(-1)?.name).toBe('opening-response');
  });
  it('fails a stuck valve only when the valid response deadline expires', () => {
    const h = harness('T02');
    h.baseline();
    h.simulator.temperature = 6;
    h.until(2250, 14250, { VALVE_CMD: 40 });
    expect(h.workflow.run.status).toBe('RUNNING');
    h.feed(14500, { VALVE_CMD: 40 });
    expect(h.workflow.run.status).toBe('FAIL');
    expect(h.workflow.run.reason).toContain('deadline');
  });
  it('accepts the response exactly at the deadline, not after', () => {
    const h = harness('T02');
    h.baseline();
    h.simulator.temperature = 6;
    h.until(2250, 14000, { VALVE_CMD: 40 });
    h.feed(14250, { VALVE_CMD: 50 });
    expect(h.workflow.run.status).toBe('PASS');
  });
  it('requires a pressure-stable stimulus and keeps removed inputs unjudgeable', () => {
    const h = harness('T02');
    h.baseline();
    h.feed(2250, { P_EVAP: 3.11 });
    expect(h.workflow.run.status).toBe('ERROR');
    const removed = harness('T02');
    removed.baseline();
    removed.simulator.temperature = 6;
    removed.feed(2250, { VALVE_CMD: 40 });
    removed.simulator.temperature = 3;
    removed.feed(2500);
    expect(removed.workflow.run.status).toBe('ERROR');
  });
});

describe('T03 ordered defrost and held input', () => {
  it('passes exactly one timed sequence and a held-input recovery', () => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrost = true;
    h.until(2250, 10250);
    expect(h.workflow.run.status).toBe('PASS');
    expect(h.workflow.run.events.map(event => event.stage)).toEqual(['BASELINE', 'STIMULUS', 'RESPONSE', 'DEFROST', 'RECOVERY', 'COMPLETE']);
    expect(h.workflow.run.checks.some(c => c.name === 'held-request-no-retrigger' && c.passed)).toBe(true);
  });
  it('does not mistake an unsolicited DEFROST state for an accepted request', () => {
    const h = harness('T03');
    h.baseline();
    h.feed(2250, { STATE: 'DEFROST', VALVE_CMD: 0 });
    expect(h.workflow.run.status).toBe('FAIL');
  });
  it('fails incorrect defrost command and premature recovery', () => {
    const command = harness('T03');
    command.baseline();
    command.simulator.defrost = true;
    command.feed(2250, { VALVE_CMD: 50 });
    expect(command.workflow.run.status).toBe('FAIL');
    const early = harness('T03');
    early.baseline();
    early.simulator.defrost = true;
    early.until(2250, 2500);
    early.feed(2750, { STATE: 'NORMAL', VALVE_CMD: 40 });
    expect(early.workflow.run.status).toBe('FAIL');
    expect(early.workflow.run.reason).toContain('duration');
  });
  it('fails when the defrost timer never completes', () => {
    const h = harness('T03');
    h.baseline();
    h.simulator.defrost = true;
    h.until(2250, 10000, { STATE: 'DEFROST', VALVE_CMD: 0 });
    expect(h.workflow.run.status).toBe('FAIL');
  });
  it('requires a held request and rejects retrigger during recovery', () => {
    const release = harness('T03');
    release.baseline();
    release.simulator.defrost = true;
    release.feed(2250);
    release.simulator.defrost = false;
    release.feed(2500);
    expect(release.workflow.run.status).toBe('ERROR');
    const repeated = harness('T03');
    repeated.baseline();
    repeated.simulator.defrost = true;
    repeated.until(2250, 8250);
    expect(repeated.workflow.stage).toBe('RECOVERY');
    repeated.feed(8500, { STATE: 'DEFROST', VALVE_CMD: 0 });
    expect(repeated.workflow.run.status).toBe('FAIL');
  });
});

describe('mock controller', () => {
  it('does not retrigger a held request, and a fault overrides defrost', () => {
    const sim = new Simulator();
    sim.defrost = true;
    expect(sim.sample(epoch).STATE).toBe('DEFROST');
    expect(sim.sample(epoch + 6000).STATE).toBe('NORMAL');
    expect(sim.sample(epoch + 10000).STATE).toBe('NORMAL');
    sim.defrost = false;
    sim.sample(epoch + 11000);
    sim.defrost = true;
    expect(sim.sample(epoch + 12000).STATE).toBe('DEFROST');
    sim.fault = true;
    const sample = sim.sample(epoch + 12500);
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
      h.feed(0, { SH: null });
      const csv = samplesCsv(h.workflow.run);
      expect(csv.split('\r\n')[0]).toBe('sample_received_at,transport_quality,T_SUCTION,P_EVAP,T_SAT,SH,VALVE_CMD,STATE,DEFROST_REQUEST,FAULT_REQUEST,SENSOR_VALID,ALARM_ACTIVE,APP_VERSION');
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
