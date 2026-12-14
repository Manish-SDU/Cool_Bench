import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FAN_INPUTS, DEFAULT_FAN_OUTPUTS, fanMotion, fanReadings, fanSnapshot,
  type FanOutputs,
} from '../src/fan/model';

describe('isolated four-potentiometer preview', () => {
  it('uses the existing low-side reference without inventing a high-side table', () => {
    const reading = fanReadings(DEFAULT_FAN_INPUTS, DEFAULT_FAN_OUTPUTS);
    expect(reading.reference_superheat_k).toBe(6);
    expect(reading.evaporating_saturation_c).toBe(-10);
    expect(reading.condensing_pressure_bar_a).toBe(10);
    expect(reading.preview_subcooling_k).toBeNull();
    expect(reading.high_pressure_alarm).toBeNull();
  });

  it('calculates subcooling only from an explicitly supplied mock saturation output', () => {
    const outputs: FanOutputs = { ...DEFAULT_FAN_OUTPUTS, condensing_saturation_c: 40 };
    expect(fanReadings(DEFAULT_FAN_INPUTS, outputs).preview_subcooling_k).toBe(15);
    expect(fanReadings({ ...DEFAULT_FAN_INPUTS, liquid_temperature_c: 45 }, outputs).preview_subcooling_k).toBe(-5);
    expect(fanReadings({ ...DEFAULT_FAN_INPUTS, suction_temperature_c: 1 }, outputs)).toMatchObject({
      reference_superheat_k: 11, preview_subcooling_k: 15,
    });
  });

  it('never fabricates fan regulation, saturation or alarm thresholds from P3', () => {
    const reading = fanReadings({ ...DEFAULT_FAN_INPUTS, condensing_pressure_bar_a: 25 }, DEFAULT_FAN_OUTPUTS);
    expect(reading.fan_command_pct).toBe(35);
    expect(reading.preview_subcooling_k).toBeNull();
    expect(reading.high_pressure_alarm).toBeNull();
  });

  it.each([NaN, Infinity, -Infinity])('rejects unusable measurements and manual outputs: %s', invalid => {
    expect(() => fanReadings({ ...DEFAULT_FAN_INPUTS, liquid_temperature_c: invalid }, DEFAULT_FAN_OUTPUTS)).toThrow('finite');
    expect(() => fanReadings(DEFAULT_FAN_INPUTS, { ...DEFAULT_FAN_OUTPUTS, condensing_saturation_c: invalid })).toThrow('finite');
  });

  it.each([0, -1])('rejects nonpositive absolute pressure: %s', pressure => {
    expect(() => fanReadings({ ...DEFAULT_FAN_INPUTS, condensing_pressure_bar_a: pressure }, DEFAULT_FAN_OUTPUTS)).toThrow('positive');
    expect(() => fanReadings({ ...DEFAULT_FAN_INPUTS, evaporating_pressure_bar_a: pressure }, DEFAULT_FAN_OUTPUTS)).toThrow('positive');
  });

  it.each([1.51, 3.84])('does not extrapolate the existing suction reference at %s bar(a)', pressure => {
    expect(() => fanReadings({ ...DEFAULT_FAN_INPUTS, evaporating_pressure_bar_a: pressure }, DEFAULT_FAN_OUTPUTS)).toThrow('no extrapolation');
  });

  it('keeps unavailable outputs explicitly unknown', () => {
    expect(fanReadings(DEFAULT_FAN_INPUTS, {
      fan_command_pct: null, condensing_saturation_c: null, high_pressure_alarm: null,
    })).toMatchObject({ fan_command_pct: null, preview_subcooling_k: null, high_pressure_alarm: null });
  });

  it('exports detached, clearly non-acceptance evidence rather than a test verdict', () => {
    const inputs = { ...DEFAULT_FAN_INPUTS };
    const outputs: FanOutputs = { ...DEFAULT_FAN_OUTPUTS, condensing_saturation_c: 40 };
    const now = Date.parse('2026-12-14T17:00:00Z');
    const snapshot = fanSnapshot(inputs, outputs, now);
    inputs.liquid_temperature_c = 99;
    outputs.fan_command_pct = 100;
    expect(snapshot).toMatchObject({
      mode: 'MOCK', status: 'PREVIEW_ONLY', official_acceptance: false,
      captured_at: '2026-12-14T17:00:00.000Z', condensing_reference_id: null,
      inputs: { liquid_temperature_c: 25 }, controller_outputs: { fan_command_pct: 35 },
      readings: { preview_subcooling_k: 15 },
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
