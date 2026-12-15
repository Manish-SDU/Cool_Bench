import type { Sample, State } from '../contract';

export interface FanTelemetry {
  condensing_pressure_bar: number | null;
  condensing_temperature_c: number | null;
  liquid_temperature_c: number | null;
  subcooling_k: number | null;
  fan_command_pct: number | null;
}

export const EMPTY_FAN_TELEMETRY: Readonly<FanTelemetry> = Object.freeze({
  condensing_pressure_bar: null,
  condensing_temperature_c: null,
  liquid_temperature_c: null,
  subcooling_k: null,
  fan_command_pct: null,
});

export const DEFAULT_FAN_TELEMETRY: Readonly<FanTelemetry> = Object.freeze({
  condensing_pressure_bar: 10,
  condensing_temperature_c: 37.4483,
  liquid_temperature_c: 30,
  subcooling_k: 7.4483,
  fan_command_pct: 50,
});

export type FanSample = Sample & Required<Pick<Sample, 'FAN'>>;

export function freshFan(sample: Sample | null, now: number, maxAge: number): sample is FanSample {
  if (!sample?.FAN || sample.transport_quality !== 'LIVE_VALID') return false;
  const age = now - Date.parse(sample.sample_received_at);
  return age >= -500 && age <= maxAge;
}

export interface FanCheck {
  expected: number;
  reported: number;
  tolerance: number;
  within_tolerance: boolean;
}

export function fanPreviewChecks(telemetry: FanTelemetry, state: State = 'NORMAL', valid = true): {
  fan_command: FanCheck | null;
  subcooling: FanCheck | null;
  reference: FanCheck | null;
} {
  const values = fanReadings(telemetry);
  const check = (expected: number, reported: number, tolerance: number): FanCheck => ({
    // Allow float32 rounding at the subcooling boundary, never relax shutdown.
    expected, reported, tolerance, within_tolerance: Math.abs(reported - expected) <= tolerance + (tolerance === 0.2 ? 0.000005 : 0),
  });
  const pressure = values.condensing_pressure_bar;
  const fan = values.fan_command_pct;
  const condensing = values.condensing_temperature_c;
  const liquid = values.liquid_temperature_c;
  const subcooling = values.subcooling_k;
  const shutdown = !valid || state === 'DEFROST' || state === 'FAULT';
  const reference = pressure === 10 && (liquid === 25 || liquid === 30 || liquid === 35);
  return {
    fan_command: fan === null ? null : shutdown ? check(0, fan, 0)
      : state !== 'NORMAL' || pressure === null || pressure < 7 || pressure > 13 ? null
      : check(Math.max(0, Math.min(100, (pressure - 8) * 25)), fan, 1),
    subcooling: !valid || condensing === null || liquid === null || subcooling === null ? null
      : check(condensing - liquid, subcooling, 0.2),
    reference: reference && valid && state === 'NORMAL' && subcooling !== null
      ? check(37.4483 - liquid, subcooling, 0.2) : null,
  };
}

export function fanMotion(command: number | null): { state: 'running' | 'stopped' | 'unavailable'; period_s: number } {
  if (command === null) return { state: 'unavailable', period_s: 1 };
  if (!Number.isFinite(command) || command < 0 || command > 100) {
    throw new Error('Fan command must be a finite number between 0 and 100 percent.');
  }
  return command === 0 ? { state: 'stopped', period_s: 1 } : { state: 'running', period_s: 100 / command };
}

export function fanReadings(telemetry: FanTelemetry): FanTelemetry {
  for (const name of Object.keys(EMPTY_FAN_TELEMETRY) as (keyof FanTelemetry)[]) {
    const value = telemetry[name];
    if (value !== null && !Number.isFinite(value)) throw new Error(`${name} must be a finite number or unavailable.`);
  }
  fanMotion(telemetry.fan_command_pct);
  return { ...telemetry };
}

export function fanSnapshot(telemetry: FanTelemetry, now: number) {
  return {
    schema: 'cool-bench.condenser-fan-preview.v1',
    captured_at: new Date(now).toISOString(),
    mode: 'MOCK',
    status: 'PREVIEW_ONLY',
    official_acceptance: false,
    output_source: 'Manually entered mock controller telemetry; not connected to Alsmart.',
    calculations_owner: 'Alsmart; the app compares reported values against independent preview references and does not control the fan.',
    pressure_basis: 'bar(a)',
    controller_values: fanReadings(telemetry),
    preview_checks: fanPreviewChecks(telemetry),
  };
}
