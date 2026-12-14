import { describe, expect, it } from 'vitest';
import { DEFAULT_FAN_TELEMETRY, fanMotion, fanPreviewChecks, fanReadings, fanSnapshot, type FanTelemetry } from '../src/fan/model';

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
    expect(snapshot.preview_checks.fan_command).toMatchObject({ expected: 50, reported: 35, within_tolerance: false });
  });
});

describe('fan preview reference comparisons', () => {
  it.each([[7, 0], [8, 0], [9, 25], [10, 50], [11, 75], [12, 100], [13, 100]])(
    'uses the specified fan reference at %s bar(a)', (pressure, expected) => {
      expect(fanPreviewChecks({ ...reported, condensing_pressure_bar: pressure, fan_command_pct: expected }).fan_command)
        .toMatchObject({ expected, within_tolerance: true });
    },
  );
  it.each([[48, true], [52, true], [47.99, false], [52.01, false]])(
    'checks command %s against the inclusive 2-point tolerance', (command, within) => {
      expect(fanPreviewChecks({ ...reported, fan_command_pct: command }).fan_command?.within_tolerance).toBe(within);
    },
  );
  it.each([[14, true], [16, true], [13.99, false], [16.01, false]])(
    'compares reported subcooling %s against the inclusive 1 K tolerance', (subcooling, within) => {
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
