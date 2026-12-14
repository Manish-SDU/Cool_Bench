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
  'Operating ranges, units and pressure basis.',
  'Modbus addresses, data types and scaling.',
  'Fan control parameters, limits, hysteresis and response time.',
  'Acceptance criteria, tolerances and alarm/reset rules.',
] as const;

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
    calculations_owner: 'Alsmart; the app displays reported values without deriving subcooling or fan control.',
    pressure_basis: 'Unconfirmed; bar is a preview unit only.',
    controller_values: fanReadings(telemetry),
    pending_from_jp: [...FAN_PENDING],
  };
}
