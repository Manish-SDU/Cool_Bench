import { describe, expect, it } from 'vitest';
import { DEFAULT_FAN_TELEMETRY, fanMotion, fanReadings, fanSnapshot, type FanTelemetry } from '../src/fan/model';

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
    expect(fanReadings(DEFAULT_FAN_TELEMETRY)).toMatchObject({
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
    expect(snapshot.pending_from_jp).toHaveLength(4);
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
