import { describe, expect, it } from 'vitest';
import { DEFAULT_FAN_TELEMETRY, EMPTY_FAN_TELEMETRY, fanMotion, fanPreviewChecks, fanReadings, fanSnapshot, freshFan, type FanSample, type FanTelemetry } from '../src/fan/model';
import { parseSample } from '../src/contract';
import { Simulator } from '../src/simulator';
import { reviewTrace } from '../src/fan/trace';

const reported: FanTelemetry = {
  condensing_pressure_bar: 10, condensing_temperature_c: 40,
  liquid_temperature_c: 25, subcooling_k: 12, fan_command_pct: 35,
};

describe('Alsmart-owned condenser fan values', () => {
  it('displays the reported subcooling without recalculating it from temperatures', () => {
    expect(fanReadings(reported).subcooling_k).toBe(12);
    expect(fanReadings({ ...reported, condensing_temperature_c: 50, liquid_temperature_c: 30 })).toMatchObject({
      subcooling_k: 12, fan_command_pct: 35,
    });
  });

  it('does not fabricate missing values, fan control or a pressure-temperature relationship', () => {
    expect(fanReadings(EMPTY_FAN_TELEMETRY)).toMatchObject({
      subcooling_k: null, condensing_temperature_c: null, condensing_pressure_bar: null,
    });
    expect(fanReadings({ ...reported, condensing_pressure_bar: 25, subcooling_k: null })).toMatchObject({
      subcooling_k: null, condensing_temperature_c: 40, fan_command_pct: 35,
    });
  });

  it.each([NaN, Infinity, -Infinity])('rejects unusable controller values: %s', invalid => {
    expect(() => fanReadings({ ...reported, liquid_temperature_c: invalid })).toThrow('finite');
    expect(() => fanReadings({ ...reported, subcooling_k: invalid })).toThrow('finite');
  });

  it('does not impose guessed operating ranges or clamp negative reported subcooling', () => {
    expect(fanReadings({ ...reported, subcooling_k: -5, condensing_pressure_bar: 50 })).toMatchObject({
      subcooling_k: -5, condensing_pressure_bar: 50,
    });
  });

  it('exports detached, clearly non-acceptance controller previews', () => {
    const telemetry = { ...reported };
    const snapshot = fanSnapshot(telemetry, Date.parse('2026-12-14T17:00:00Z'));
    telemetry.fan_command_pct = 100;
    expect(snapshot).toMatchObject({
      schema: 'cool-bench.condenser-fan-preview.v1', mode: 'MOCK',
      status: 'PREVIEW_ONLY', official_acceptance: false,
      captured_at: '2026-12-14T17:00:00.000Z',
      controller_values: { subcooling_k: 12, fan_command_pct: 35 },
    });
    expect(snapshot).not.toHaveProperty('verdict');
    expect(snapshot.preview_checks.fan_command).toMatchObject({ expected: 50, reported: 35, within_tolerance: false });
  });
});

describe('fan preview reference comparisons', () => {
  it('opens with a complete reference example but reports no checks for missing live data', () => {
    expect(fanPreviewChecks(DEFAULT_FAN_TELEMETRY)).toMatchObject({
      reference: { within_tolerance: true }, subcooling: { within_tolerance: true }, fan_command: { within_tolerance: true },
    });
    expect(fanPreviewChecks(EMPTY_FAN_TELEMETRY)).toEqual({ reference: null, subcooling: null, fan_command: null });
  });
  it.each([[7, 0], [8, 0], [9, 25], [10, 50], [11, 75], [12, 100], [13, 100]])(
    'uses the specified fan reference at %s bar(a)', (pressure, expected) => {
      expect(fanPreviewChecks({ ...reported, condensing_pressure_bar: pressure, fan_command_pct: expected }).fan_command)
        .toMatchObject({ expected, within_tolerance: true });
    },
  );
  it.each([[49, true], [51, true], [48.99, false], [51.01, false]])(
    'checks command %s against the inclusive 1-point tolerance', (command, within) => {
      expect(fanPreviewChecks({ ...reported, fan_command_pct: command }).fan_command?.within_tolerance).toBe(within);
    },
  );
  it.each([[14.8, true], [15.2, true], [14.79, false], [15.21, false]])(
    'compares reported subcooling %s against the inclusive 0.2 K tolerance', (subcooling, within) => {
      expect(fanPreviewChecks({ ...reported, subcooling_k: subcooling }).subcooling)
        .toMatchObject({ expected: 15, reported: subcooling, within_tolerance: within });
    },
  );
  it('does not make a check when any of its required values is missing', () => {
    for (const key of ['condensing_pressure_bar', 'fan_command_pct'] as const) {
      expect(fanPreviewChecks({ ...reported, [key]: null }).fan_command).toBeNull();
    }
    for (const key of ['condensing_temperature_c', 'liquid_temperature_c', 'subcooling_k'] as const) {
      expect(fanPreviewChecks({ ...reported, [key]: null }).subcooling).toBeNull();
    }
  });

  describe('Alsmart expansion diagnostics', () => {
    const base: FanSample = {
      ...new Simulator().sample(0), transport_quality: 'LIVE_VALID',
      FAN: { ...reported, condensing_temperature_c: 37.4483, subcooling_k: 12.4483, fan_command_pct: 50, fan_active: true, expansion_sensor_valid: true, subcooling_valid: true },
    };
    const off = { ...base.FAN, fan_command_pct: 0, fan_active: false };
    const at = (ms: number, changes: Partial<FanSample> = {}): FanSample =>
      ({ ...base, ...changes, sample_received_at: new Date(ms).toISOString() });
    it.each([[25, 12.4483], [30, 7.4483], [35, 2.4483]])('uses the supplied T11 reference at %s C, not a derived controller value', (liquid, sc) => {
      const values = { ...base.FAN, condensing_temperature_c: 40, liquid_temperature_c: liquid, subcooling_k: Math.fround(sc + 0.2) };
      expect(fanPreviewChecks(values).reference?.within_tolerance).toBe(true);
      expect(fanPreviewChecks(values).subcooling?.within_tolerance).toBe(false);
      expect(fanPreviewChecks({ ...values, condensing_pressure_bar: 11 }).reference).toBeNull();
    });
    it('rejects malformed flags and invalid zero, and drops stale or disconnected readings', () => {
      expect(parseSample(base)).toEqual(base);
      for (const changes of [{ subcooling_valid: false, subcooling_k: 0 }, { fan_active: 1 }, { fan_command_pct: 101 }]) {
        expect(() => parseSample({ ...base, FAN: { ...base.FAN, ...changes } })).toThrow();
      }
      expect(freshFan(base, 1001, 1000)).toBe(false);
      expect(freshFan({ ...base, transport_quality: 'DISCONNECTED' }, 0, 1000)).toBe(false);
      expect(fanPreviewChecks(base.FAN, 'FAULT').fan_command?.within_tolerance).toBe(false);
      expect(fanPreviewChecks(off, 'DEFROST').fan_command?.within_tolerance).toBe(true);
    });
    it('compares T13 peak drift with baseline even when the command returns', () => {
      expect(reviewTrace('T13A', [base, at(250, { T_SUCTION: 1, FAN: { ...base.FAN, fan_command_pct: 52 } }), at(500)]).status).toBe('OUTSIDE LIMITS');
      expect(reviewTrace('T13B', [base, at(250, { VALVE_CMD: 1, FAN: { ...base.FAN, liquid_temperature_c: 30 } })]).status).toBe('WITHIN LIMITS');
    });
    it('checks the first defrost interval and shutdown deadline', () => {
      const request = at(250, { DEFROST_REQUEST: true });
      const defrost = at(2250, { STATE: 'DEFROST', FAN: off });
      expect(reviewTrace('T14', [base, request, defrost, at(38250)]).status).toBe('WITHIN LIMITS');
      expect(reviewTrace('T14', [base, request, defrost, at(38251)]).status).toBe('OUTSIDE LIMITS');
      expect(reviewTrace('T14', [base, request, at(2251, defrost), at(37250)]).status).toBe('OUTSIDE LIMITS');
    });
    it('requires a latched fault, alarm and observed reset before recovery', () => {
      const fault = at(250, { FAULT_REQUEST: true, STATE: 'FAULT', FAN: off, ALARM_ACTIVE: true });
      const latch = at(500, { ...fault, FAULT_REQUEST: false });
      expect(reviewTrace('T15', [base, fault, latch, at(750)]).status).toBe('OUTSIDE LIMITS');
      expect(reviewTrace('T15', [base, fault, latch, at(750, { STATE: 'INIT', RESET_REQUEST: true }), at(4000)]).status).toBe('WITHIN LIMITS');
    });
    it('checks valve independence and automatic expansion recovery separately', () => {
      const invalid = at(250, { FAN: { ...off, expansion_sensor_valid: false, subcooling_valid: false,
        condensing_pressure_bar: null, condensing_temperature_c: null, liquid_temperature_c: null, subcooling_k: null } });
      expect(reviewTrace('T16', [base, invalid, at(500, { VALVE_CMD: 5 })]).status).toBe('OUTSIDE LIMITS');
      expect(reviewTrace('T17', [base, invalid]).status).toBe('INCOMPLETE');
      expect(reviewTrace('T17', [base, invalid, at(500)]).status).toBe('WITHIN LIMITS');
      expect(reviewTrace('T17', [base, invalid, at(500, { FAN: off })]).status).toBe('OUTSIDE LIMITS');
    });
  });
});

describe('command-driven illustrative fan animation', () => {
  it('stops at zero and distinguishes missing commands from a stopped fan', () => {
    expect(fanMotion(0).state).toBe('stopped');
    expect(fanMotion(null).state).toBe('unavailable');
  });

  it('increases animation speed proportionally without claiming an RPM measurement', () => {
    expect(fanMotion(1)).toEqual({ state: 'running', period_s: 100 });
    expect(fanMotion(25).period_s).toBe(4);
    expect(fanMotion(50).period_s).toBe(2);
    expect(fanMotion(100).period_s).toBe(1);
  });

  it.each([-1, 101, NaN, Infinity])('does not hide invalid commands by clamping them: %s', command => {
    expect(() => fanMotion(command)).toThrow();
  });
});
