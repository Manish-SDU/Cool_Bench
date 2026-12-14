import { DEMO_CRITERIA, referenceTemperature } from '../contract';

export interface FanInputs {
  suction_temperature_c: number;
  evaporating_pressure_bar_a: number;
  condensing_pressure_bar_a: number;
  liquid_temperature_c: number;
}

export interface FanOutputs {
  fan_command_pct: number | null;
  condensing_saturation_c: number | null;
  high_pressure_alarm: boolean | null;
}

export const DEFAULT_FAN_INPUTS: Readonly<FanInputs> = Object.freeze({
  suction_temperature_c: -4,
  evaporating_pressure_bar_a: 2.25,
  condensing_pressure_bar_a: 10,
  liquid_temperature_c: 25,
});

export const DEFAULT_FAN_OUTPUTS: Readonly<FanOutputs> = Object.freeze({
  fan_command_pct: 35,
  condensing_saturation_c: null,
  high_pressure_alarm: null,
});

export const FAN_PENDING = [
  'Register addresses, types, scaling, units and pressure basis.',
  'Approved high-side R513A liquid/bubble-point reference and operating range.',
  'Fan setpoint, control law, limits, hysteresis and response time.',
  'Subcooling tolerance and alarm thresholds, delays and reset behaviour.',
] as const;

function finite(name: string, value: number): void {
  if (!Number.isFinite(value)) throw new Error(`${name} must be a finite number.`);
}

export function fanMotion(command: number | null): { state: 'running' | 'stopped' | 'unavailable'; period_s: number } {
  if (command === null) return { state: 'unavailable', period_s: 1 };
  finite('Fan command', command);
  if (command < 0 || command > 100) throw new Error('Fan command must be between 0 and 100 percent.');
  return command === 0 ? { state: 'stopped', period_s: 1 } : { state: 'running', period_s: 100 / command };
}

export function fanReadings(inputs: FanInputs, outputs: FanOutputs) {
  for (const [name, value] of Object.entries(inputs)) finite(name, value);
  if (inputs.evaporating_pressure_bar_a <= 0 || inputs.condensing_pressure_bar_a <= 0) {
    throw new Error('Absolute pressures must be positive.');
  }
  fanMotion(outputs.fan_command_pct);
  if (outputs.condensing_saturation_c !== null) finite('Condensing saturation temperature', outputs.condensing_saturation_c);
  if (outputs.high_pressure_alarm !== null && typeof outputs.high_pressure_alarm !== 'boolean') {
    throw new Error('High-pressure alarm must be boolean or unavailable.');
  }
  const evaporatingSaturation = referenceTemperature(DEMO_CRITERIA, inputs.evaporating_pressure_bar_a);
  return {
    evaporating_saturation_c: evaporatingSaturation,
    reference_superheat_k: inputs.suction_temperature_c - evaporatingSaturation,
    preview_subcooling_k: outputs.condensing_saturation_c === null
      ? null : outputs.condensing_saturation_c - inputs.liquid_temperature_c,
    condensing_pressure_bar_a: inputs.condensing_pressure_bar_a,
    fan_command_pct: outputs.fan_command_pct,
    high_pressure_alarm: outputs.high_pressure_alarm,
  };
}

export function fanSnapshot(inputs: FanInputs, outputs: FanOutputs, now: number) {
  return {
    schema: 'cool-bench.fan-preview.v1',
    captured_at: new Date(now).toISOString(),
    mode: 'MOCK',
    status: 'PREVIEW_ONLY',
    official_acceptance: false,
    output_source: 'Manually entered mock controller outputs; no PLC connection or control law.',
    superheat_reference_id: DEMO_CRITERIA.reference_id,
    condensing_reference_id: null,
    inputs: structuredClone(inputs),
    controller_outputs: structuredClone(outputs),
    readings: fanReadings(inputs, outputs),
    pending_from_jp: [...FAN_PENDING],
  };
}
