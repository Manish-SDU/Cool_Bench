import { describe, expect, it } from 'vitest';
import { DEMO_CRITERIA, referenceTemperature, type Sample, type Scenario } from '../../src/contract';
import { Simulator } from '../../src/simulator';
import { Workflow } from '../../src/workflow';

const epoch = Date.parse('2026-12-14T12:00:00Z');

function harness(scenario: Scenario) {
  const simulator = new Simulator();
  const workflow = new Workflow(scenario, 'MOCK', 'Operator', DEMO_CRITERIA, epoch, 'v1-test');
  const feed = (ms: number, overrides: Partial<Sample> = {}) =>
    workflow.ingest({ ...simulator.sample(epoch + ms), ...overrides }, epoch + ms);
  const until = (from: number, to: number, overrides: Partial<Sample> = {}) => {
    for (let ms = from; ms <= to; ms += 250) feed(ms, overrides);
  };
  return { simulator, workflow, feed, until };
}

describe('JP V1.0 validation', () => {
  it('interpolates the supplied absolute-pressure table without extrapolation', () => {
    expect(referenceTemperature(DEMO_CRITERIA, 2.25)).toBe(-10);
    expect(referenceTemperature(DEMO_CRITERIA, 2.295)).toBeCloseTo(-9.5, 10);
    expect(referenceTemperature(DEMO_CRITERIA, 1.52)).toBe(-20);
    expect(referenceTemperature(DEMO_CRITERIA, 3.83)).toBe(5);
    expect(() => referenceTemperature(DEMO_CRITERIA, 1.519)).toThrow(/outside/);
    expect(() => referenceTemperature(DEMO_CRITERIA, 3.831)).toThrow(/outside/);
  });

  it('passes nominal T01 with approximately zero valve command, not the legacy 20-80% band', () => {
    const h = harness('T01');
    h.until(0, 3000);
    expect(h.workflow.run.status).toBe('PASS');
    expect(h.workflow.run.samples[0]?.VALVE_CMD).toBeLessThan(1);
    expect(h.workflow.run.official_acceptance).toBe(false);
  });

  it.each([2, 2.001])('checks the actual proportional-command tolerance at offset %s', offset => {
    const h = harness('T01');
    const nominal = h.simulator.sample(epoch).VALVE_CMD!;
    h.until(0, 3000, { VALVE_CMD: nominal + offset });
    expect(h.workflow.run.status).toBe(offset === 2 ? 'PASS' : 'FAIL');
  });

  it.each([0.5, 0.501])('checks SH peak-to-peak stability at %s K', variation => {
    const h = harness('T01');
    h.until(0, 2750, { SH: 5.75, VALVE_CMD: 0 });
    h.feed(3000, { SH: 5.75 + variation, VALVE_CMD: 10 * (variation - 0.25) });
    expect(h.workflow.run.status).toBe(variation === 0.5 ? 'PASS' : 'FAIL');
  });

  it.each([3, 3.001])('checks valve peak-to-peak stability at %s points independently of regulation', variation => {
    const h = harness('T01');
    h.until(0, 2750, { SH: 6.11, VALVE_CMD: 0 });
    h.feed(3000, { SH: 6.11, VALVE_CMD: variation });
    expect(h.workflow.run.status).toBe(variation === 3 ? 'PASS' : 'FAIL');
  });

  it.each([
    [-3.5, 0.5], [-4.5, 1.5],
  ])('accepts high target %s -> %s without requiring a 5 K measured step', (baseline, target) => {
    const h = harness('T02');
    h.simulator.temperature = baseline;
    h.until(0, 3000);
    h.simulator.temperature = target;
    h.feed(3250);
    expect(h.workflow.run.status).toBe('PASS');
  });

  it('does not accept an oversized temperature step outside +1 +/- 0.5 C', () => {
    const h = harness('T02');
    h.until(0, 3000);
    h.simulator.temperature = 2;
    h.until(3250, 13250);
    expect(h.workflow.run.status).toBe('ERROR');
  });

  it.each([2.275, 2.276])('checks T02 pressure variation even when all pressures are within the input tolerance: %s', pressure => {
    const h = harness('T02');
    h.simulator.pressure = 2.225;
    h.until(0, 3000);
    h.simulator.pressure = pressure;
    h.simulator.temperature = 1;
    h.feed(3250);
    expect(h.workflow.run.status).toBe(pressure === 2.275 ? 'PASS' : 'FAIL');
  });

  it('does not substitute the nominal 48-50% opening for regulation using actual SH', () => {
    const h = harness('T02');
    h.until(0, 3000);
    h.simulator.temperature = 1.5;
    h.feed(3250, { VALVE_CMD: 49 });
    expect(h.workflow.run.status).toBe('FAIL');
  });

  it.each([0.5, 0.501])('checks closed-command tolerance and recovery at a different SH: %s', command => {
    const h = harness('T03');
    h.until(0, 3000);
    h.simulator.defrost = true;
    h.until(3250, 38000, { VALVE_CMD: command });
    h.simulator.temperature = 1;
    h.until(38250, 43250);
    expect(h.workflow.run.status).toBe(command === 0.5 ? 'PASS' : 'FAIL');
    if (command === 0.5) expect(h.workflow.run.samples.at(-1)).toMatchObject({
      DEFROST_REQUEST: true, DEFROST_ACTIVE: false, STATE: 'NORMAL',
    });
  });

  it('rejects a defrost active flag inconsistent with NORMAL during recovery', () => {
    const h = harness('T03');
    h.until(0, 3000);
    h.simulator.defrost = true;
    h.until(3250, 38000);
    h.feed(38250, { DEFROST_ACTIVE: true });
    expect(h.workflow.run.status).toBe('FAIL');
  });

  it('returns ERROR for a frozen heartbeat even with fresh timestamps', () => {
    const h = harness('T01');
    h.until(0, 1000, { HEARTBEAT: 5 });
    expect(h.workflow.run.status).toBe('RUNNING');
    h.feed(1250, { HEARTBEAT: 5 });
    expect(h.workflow.run.status).toBe('ERROR');
    expect(h.workflow.run.reason).toMatch(/heartbeat/i);
  });

  it('accepts counter rollover', () => {
    const h = harness('T01');
    for (let ms = 0; ms <= 3000; ms += 250) h.feed(ms, { HEARTBEAT: (65534 + ms / 250) % 65536 });
    expect(h.workflow.run.status).toBe('PASS');
  });

  it('rejects missing heartbeat and permits exactly 1000 ms, not longer, without updates', () => {
    const missing = harness('T01');
    missing.feed(0, { HEARTBEAT: null });
    expect(missing.workflow.run.status).toBe('ERROR');
    const stale = harness('T01');
    stale.feed(0);
    stale.workflow.tick(epoch + 1000);
    expect(stale.workflow.run.status).toBe('RUNNING');
    stale.workflow.tick(epoch + 1001);
    expect(stale.workflow.run.status).toBe('ERROR');
  });

  it('requires a latched fault after input removal and operator confirmation, not a reset pulse', () => {
    const h = harness('F01');
    h.until(0, 3000);
    expect(() => h.workflow.confirmManualReset(epoch + 3000)).toThrow(/fault removal/i);
    h.simulator.fault = true;
    h.feed(3250, { SENSOR_VALID: false });
    expect(h.workflow.stage).toBe('FAULT');
    h.simulator.fault = false;
    h.feed(3500);
    expect(h.workflow.stage).toBe('RESET');
    expect(h.workflow.run.samples.at(-1)).toMatchObject({ STATE: 'FAULT', FAULT_REQUEST: false });
    h.simulator.resetFault();
    h.feed(3750);
    expect(h.workflow.stage).toBe('RESET');
    expect(h.workflow.run.status).toBe('RUNNING');
    h.workflow.confirmManualReset(epoch + 3750);
    h.until(4000, 9000);
    expect(h.workflow.run.status).toBe('PASS');
    expect(h.workflow.run.events.some(event => /not independently observed/.test(event.message))).toBe(true);
    expect(h.workflow.run.samples.every(sample => sample.RESET_REQUEST === false)).toBe(true);
  });

  it('fails an automatic fault clear when removing the input without a prior latched reading', () => {
    const h = harness('F01');
    h.until(0, 3000);
    h.simulator.fault = true;
    h.feed(3250);
    h.simulator.fault = false;
    h.simulator.resetFault();
    h.feed(3500);
    expect(h.workflow.run.status).toBe('FAIL');
  });

  it.each([0.5, 0.501])('checks FAULT valve closure at %s points', command => {
    const h = harness('F01');
    h.until(0, 3000);
    h.simulator.fault = true;
    h.feed(3250, { VALVE_CMD: command });
    expect(h.workflow.run.status).toBe(command === 0.5 ? 'RUNNING' : 'FAIL');
  });

  it('does not waive sensor validity before an intentional fault is requested', () => {
    const h = harness('F01');
    h.until(0, 3000);
    h.feed(3250, { SENSOR_VALID: false });
    expect(h.workflow.run.status).toBe('ERROR');
  });

  it.each([
    [{ SENSOR_VALID: false }, 'ERROR'],
    [{ VALVE_CMD: 10 }, 'FAIL'],
    [{ ALARM_ACTIVE: true }, 'FAIL'],
  ] as const)('requires valid NORMAL regulation continuously after reset: %o', (overrides, verdict) => {
    const h = harness('F01');
    h.until(0, 3000);
    h.simulator.fault = true;
    h.feed(3250);
    h.simulator.fault = false;
    h.feed(3500);
    h.simulator.resetFault();
    h.workflow.confirmManualReset(epoch + 3500);
    h.until(3750, 6000);
    expect(h.workflow.stage).toBe('RECOVERY');
    h.feed(6250, overrides);
    expect(h.workflow.run.status).toBe(verdict);
  });
});
