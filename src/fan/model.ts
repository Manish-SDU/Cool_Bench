export interface FanTelemetry {
  condensing_pressure_bar: number | null;
  condensing_temperature_c: number | null;
  liquid_temperature_c: number | null;
  subcooling_k: number | null;
  fan_command_pct: number | null;
}

export const DEFAULT_FAN_TELEMETRY: Readonly<FanTelemetry> = Object.freeze({
  condensing_pressure_bar: null,
  condensing_temperature_c: null,
  liquid_temperature_c: null,
  subcooling_k: null,
  fan_command_pct: 35,
});

export const FAN_PENDING = [
  'Modbus addresses, data types and scaling for the additional Alsmart variables.',
  'Timing, settling conditions and alarm/reset behaviour for live validation.',
  'Condensing-temperature reference and how it should be independently verified.',
] as const;

export interface FanCheck {
  expected: number;
  reported: number;
  tolerance: number;
  within_tolerance: boolean;
}

export function fanPreviewChecks(telemetry: FanTelemetry): {
  fan_command: FanCheck | null;
  subcooling: FanCheck | null;
} {
  const values = fanReadings(telemetry);
  const check = (expected: number, reported: number, tolerance: number): FanCheck => ({
    expected, reported, tolerance, within_tolerance: Math.abs(reported - expected) <= tolerance + 1e-9,
  });
  const pressure = values.condensing_pressure_bar;
  const fan = values.fan_command_pct;
  const condensing = values.condensing_temperature_c;
  const liquid = values.liquid_temperature_c;
  const subcooling = values.subcooling_k;
  return {
    fan_command: pressure === null || fan === null ? null
      : check(Math.max(0, Math.min(100, (pressure - 8) * 25)), fan, 2),
    subcooling: condensing === null || liquid === null || subcooling === null ? null
      : check(condensing - liquid, subcooling, 1),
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
  for (const [name, value] of Object.entries(telemetry)) {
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
    pending_from_jp: [...FAN_PENDING],
  };
}
