export type Scenario = 'T01' | 'T02' | 'T03' | 'F01';
export type Mode = 'MOCK' | 'LIVE';
export type State = 'INIT' | 'NORMAL' | 'DEFROST' | 'FAULT';
export type Quality = 'MOCK' | 'LIVE_VALID' | 'STALE' | 'DISCONNECTED';
export type Verdict = 'PASS' | 'FAIL' | 'ERROR' | 'ABORTED';

export interface Expansion {
  condensing_pressure_bar: number | null;
  liquid_temperature_c: number | null;
  condensing_temperature_c: number | null;
  subcooling_k: number | null;
  fan_command_pct: number;
  fan_active: boolean;
  expansion_sensor_valid: boolean;
  subcooling_valid: boolean;
}

export interface Sample {
  FAN?: Expansion;
  FAN_ERROR?: string;
  sample_received_at: string;
  transport_quality: Quality;
  T_SUCTION: number | null;
  P_EVAP: number | null;
  T_SAT: number | null;
  SH: number | null;
  VALVE_CMD: number | null;
  STATE: State;
  DEFROST_REQUEST: boolean;
  FAULT_REQUEST: boolean;
  SENSOR_VALID: boolean;
  ALARM_ACTIVE: boolean;
  SMV_POS: number | null;
  SMV_ENABLED: boolean | null;
  SMV_CONFIG_ERROR: boolean | null;
  PHYSICAL_SENSOR_VALID: boolean | null;
  SIMULATION_MODE: boolean | null;
  APP_VERSION: string;
  DEFROST_ACTIVE?: boolean | null;
  RESET_REQUEST?: boolean | null;
  HEARTBEAT?: number | null;
}

export interface V1Rules {
  valve_gain_pct_per_k: number;
  valve_setpoint_k: number;
  valve_tolerance_pct: number;
  closed_valve_tolerance_pct: number;
  normal_sh_variation_k: number;
  normal_valve_variation_pct: number;
  high_pressure_variation_bar: number;
}

export interface Criteria {
  id: string;
  baseline_id: string;
  approval: { approved_by: string; approved_at: string } | null;
  controller_app_version: string;
  reference_id: string;
  pressure_unit: 'bar(a)';
  reference_points: [number, number][];
  target_temperature_c: number;
  target_pressure_bar: number;
  temperature_tolerance_c: number;
  pressure_tolerance_bar: number;
  sh_tolerance_k: number;
  normal_sh_min_k: number;
  normal_sh_max_k: number;
  valve_min_pct: number;
  valve_max_pct: number;
  high_temperature_step_c: number;
  high_sh_increase_k: number;
  high_valve_increase_pct: number;
  baseline_hold_ms: number;
  setup_timeout_ms: number;
  high_response_timeout_ms: number;
  defrost_entry_timeout_ms: number;
  defrost_duration_ms: number;
  defrost_tolerance_ms: number;
  recovery_hold_ms: number;
  max_sample_age_ms: number;
  v1?: V1Rules;
}

export interface Check {
  name: string;
  passed: boolean;
  reason: string;
}

export interface Run {
  run_id: string;
  scenario: Scenario;
  mode: Mode;
  operator: string;
  workflow_version: string;
  started_at: string;
  ended_at: string | null;
  status: 'RUNNING' | Verdict;
  reason: string;
  official_acceptance: boolean;
  config: Criteria;
  checks: Check[];
  events: { at: string; stage: string; message: string }[];
  samples: Sample[];
}

const states: State[] = ['INIT', 'NORMAL', 'DEFROST', 'FAULT'];
const qualities: Quality[] = ['MOCK', 'LIVE_VALID', 'STALE', 'DISCONNECTED'];
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertSample(value: unknown): asserts value is Sample {
  if (!isRecord(value)) throw new Error('Telemetry must be a normalized object.');
  if (value.FAN_ERROR !== undefined && (typeof value.FAN_ERROR !== 'string' || value.FAN !== undefined)) {
    throw new Error('Invalid expansion error.');
  }
  if (value.FAN !== undefined) {
    const fan = value.FAN;
    if (!isRecord(fan) || typeof fan.fan_active !== 'boolean' || typeof fan.expansion_sensor_valid !== 'boolean'
      || typeof fan.subcooling_valid !== 'boolean' || typeof fan.fan_command_pct !== 'number'
      || !Number.isInteger(fan.fan_command_pct) || fan.fan_command_pct < 0 || fan.fan_command_pct > 100) {
      throw new Error('Invalid fan command or expansion flags.');
    }
    for (const key of ['condensing_pressure_bar', 'liquid_temperature_c', 'condensing_temperature_c', 'subcooling_k']) {
      const valid = fan.expansion_sensor_valid && (key !== 'subcooling_k' || fan.subcooling_valid);
      if (valid ? !Number.isFinite(fan[key]) : fan[key] !== null) throw new Error(`Invalid expansion measurement: ${key}.`);
    }
  }
  for (const key of ['T_SUCTION', 'P_EVAP', 'T_SAT', 'SH', 'VALVE_CMD', 'SMV_POS']) {
    if (value[key] !== null && (typeof value[key] !== 'number' || !Number.isFinite(value[key]))) {
      throw new Error(`Invalid or missing telemetry field: ${key}.`);
    }
  }
  if (typeof value.SMV_POS === 'number' && (value.SMV_POS < 0 || value.SMV_POS > 100)) {
    throw new Error('SMV_POS must be between 0 and 100 percent.');
  }
  for (const key of ['DEFROST_REQUEST', 'FAULT_REQUEST', 'SENSOR_VALID', 'ALARM_ACTIVE']) {
    if (typeof value[key] !== 'boolean') throw new Error(`Expected boolean ${key}.`);
  }
  for (const key of ['SMV_ENABLED', 'SMV_CONFIG_ERROR', 'PHYSICAL_SENSOR_VALID', 'SIMULATION_MODE']) {
    if (value[key] !== null && typeof value[key] !== 'boolean') throw new Error(`Expected boolean or null ${key}.`);
  }
  for (const key of ['DEFROST_ACTIVE', 'RESET_REQUEST']) {
    if (value[key] !== undefined && value[key] !== null && typeof value[key] !== 'boolean') throw new Error(`Expected boolean or null ${key}.`);
  }
  if (value.HEARTBEAT !== undefined && value.HEARTBEAT !== null &&
      (typeof value.HEARTBEAT !== 'number' || !Number.isInteger(value.HEARTBEAT) || value.HEARTBEAT < 0 || value.HEARTBEAT > 65535)) {
    throw new Error('HEARTBEAT must be a 16-bit unsigned counter or null.');
  }
  if (!states.some(state => state === value.STATE)) throw new Error('Unknown STATE; map raw controller codes first.');
  if (!qualities.some(quality => quality === value.transport_quality)) throw new Error('Unknown transport_quality.');
  if (typeof value.sample_received_at !== 'string' ||
      !/(Z|[+-]\d{2}:\d{2})$/.test(value.sample_received_at) ||
      !Number.isFinite(Date.parse(value.sample_received_at))) throw new Error('Invalid timezone-aware sample timestamp.');
  if (typeof value.APP_VERSION !== 'string' || !value.APP_VERSION.trim()) throw new Error('Missing APP_VERSION.');
}

export function parseSample(value: unknown): Sample {
  assertSample(value);
  return value;
}

function assertCriteria(value: unknown): asserts value is Criteria {
  if (!isRecord(value)) throw new Error('Acceptance configuration must be an object.');
  for (const key of ['id', 'baseline_id', 'controller_app_version', 'reference_id']) {
    if (typeof value[key] !== 'string' || !value[key].trim()) throw new Error(`Missing configuration ${key}.`);
  }
  const numericKeys = [
    'target_temperature_c', 'target_pressure_bar', 'temperature_tolerance_c', 'pressure_tolerance_bar',
    'sh_tolerance_k', 'normal_sh_min_k', 'normal_sh_max_k', 'valve_min_pct', 'valve_max_pct',
    'high_temperature_step_c', 'high_sh_increase_k', 'high_valve_increase_pct', 'baseline_hold_ms',
    'setup_timeout_ms', 'high_response_timeout_ms', 'defrost_entry_timeout_ms', 'defrost_duration_ms', 'defrost_tolerance_ms',
    'recovery_hold_ms', 'max_sample_age_ms',
  ];
  for (const key of numericKeys) {
    if (typeof value[key] !== 'number' || !Number.isFinite(value[key])) throw new Error(`Invalid configuration ${key}.`);
    if (key !== 'target_temperature_c' && value[key] < 0) throw new Error(`${key} cannot be negative.`);
  }
  if (value.pressure_unit !== 'bar(a)') throw new Error('Only the shared bar(a) pressure contract is supported.');
  if (!Array.isArray(value.reference_points) || value.reference_points.length < 2) throw new Error('Provide at least two independent pressure-temperature reference points.');
  let previous = -Infinity;
  for (const point of value.reference_points) {
    if (!Array.isArray(point) || point.length !== 2 || point.some(v => typeof v !== 'number' || !Number.isFinite(v)) ||
        point[0] <= previous || point[0] <= 0) throw new Error('Reference pressures must be positive, finite and strictly increasing.');
    previous = point[0];
  }
  if (value.approval !== null && (!isRecord(value.approval) ||
      typeof value.approval.approved_by !== 'string' || !value.approval.approved_by.trim() ||
      typeof value.approval.approved_at !== 'string' || !Number.isFinite(Date.parse(value.approval.approved_at)))) {
    throw new Error('Approval requires a named approver and date.');
  }
  if (value.v1 !== undefined) {
    if (!isRecord(value.v1)) throw new Error('V1 validation rules must be an object.');
    for (const key of ['valve_gain_pct_per_k', 'valve_setpoint_k', 'valve_tolerance_pct',
      'closed_valve_tolerance_pct', 'normal_sh_variation_k', 'normal_valve_variation_pct', 'high_pressure_variation_bar']) {
      if (typeof value.v1[key] !== 'number' || !Number.isFinite(value.v1[key]) || value.v1[key] < 0) {
        throw new Error(`Invalid V1 configuration ${key}.`);
      }
    }
    if (typeof value.v1.valve_gain_pct_per_k !== 'number' || value.v1.valve_gain_pct_per_k <= 0) throw new Error('Valve gain must be positive.');
  }
}

export function parseCriteria(value: unknown): Criteria {
  assertCriteria(value);
  const config = value;
  if (config.valve_min_pct >= config.valve_max_pct || config.valve_max_pct > 100 ||
      config.normal_sh_min_k >= config.normal_sh_max_k ||
      config.baseline_hold_ms <= 0 || config.max_sample_age_ms <= 0 ||
      config.recovery_hold_ms <= 0 || config.high_response_timeout_ms <= 0 || config.defrost_entry_timeout_ms <= 0 ||
      config.setup_timeout_ms <= config.baseline_hold_ms || config.defrost_duration_ms <= config.defrost_tolerance_ms ||
      config.high_temperature_step_c <= 0 || config.high_sh_increase_k <= 0 || config.high_valve_increase_pct <= 0) {
    throw new Error('Configuration contains inconsistent limits or time windows.');
  }
  referenceTemperature(config, config.target_pressure_bar);
  return structuredClone(config);
}

export function referenceTemperature(config: Criteria, pressure: number): number {
  const points = config.reference_points;
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || pressure < first[0] || pressure > last[0]) throw new Error('Pressure is outside the approved reference table; no extrapolation.');
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (pressure <= b[0]) return a[1] + (pressure - a[0]) * (b[1] - a[1]) / (b[0] - a[0]);
  }
  throw new Error('No reference interval.');
}

// Candidate R513A dew-point points for mock practice only; Gustavo's revised
// reference and final acceptance values still need review and approval.
export const R513A_DRAFT_POINTS: [number, number][] = [
  [1.783, -16], [1.855, -15], [1.93, -14], [2.006, -13], [2.085, -12], [2.167, -11], [2.251, -10],
  [2.337, -9], [2.425, -8], [2.517, -7], [2.611, -6], [2.707, -5], [2.807, -4],
];

// Markel's R513A_PT_table.pdf, page 1: use the printed bar(a) column.
export const R513A_REFERENCE_POINTS: [number, number][] = [
  [1.52, -20], [1.58, -19], [1.65, -18], [1.71, -17], [1.78, -16],
  [1.85, -15], [1.93, -14], [2.01, -13], [2.08, -12], [2.17, -11],
  [2.25, -10], [2.34, -9], [2.42, -8], [2.52, -7], [2.61, -6],
  [2.71, -5], [2.81, -4], [2.91, -3], [3.01, -2], [3.12, -1],
  [3.23, 0], [3.35, 1], [3.46, 2], [3.58, 3], [3.70, 4], [3.83, 5],
];

// Draft values from "COOL-BENCH Test Parameters v0.4" with JP's 17 Nov clarifications.
// The controller mapping, final acceptance values and approval remain pending.
// The 20-80 % valve band is carried over from v0.1 until the control law is confirmed.
// Approval metadata is independent of permission to run diagnostic tests.
export const LEGACY_CRITERIA: Criteria = {
  id: 'TEST-PARAMS-v0.4-T03-POWERED-ON-DRAFT', baseline_id: 'Test Parameters v0.4 + JP controller/T03 clarification (17 Nov 2026); acceptance pending', approval: null,
  controller_app_version: 'synthetic-demo-1',
  reference_id: 'Candidate R513A dew-point mock reference; revised table and acceptance approval pending',
  pressure_unit: 'bar(a)', reference_points: R513A_DRAFT_POINTS,
  target_temperature_c: -4, target_pressure_bar: 2.25, temperature_tolerance_c: 0.5,
  pressure_tolerance_bar: 0.1, sh_tolerance_k: 1, normal_sh_min_k: 4, normal_sh_max_k: 8,
  valve_min_pct: 20, valve_max_pct: 80, high_temperature_step_c: 5, high_sh_increase_k: 5,
  high_valve_increase_pct: 5, baseline_hold_ms: 3000, setup_timeout_ms: 10000,
  high_response_timeout_ms: 5000, defrost_entry_timeout_ms: 2000,
  defrost_duration_ms: 35000, defrost_tolerance_ms: 2000,
  recovery_hold_ms: 5000, max_sample_age_ms: 2000,
};

// Reference accepted by JP on 14 December; setup approval remains separate.
export const DEMO_CRITERIA: Criteria = {
  ...LEGACY_CRITERIA,
  id: 'COOL-BENCH-V1.0-MOCK',
  baseline_id: 'JP V1.0 two-potentiometer criteria (13 Dec 2026)',
  reference_id: 'Markel R513A_PT_table.pdf p1, bar(a), received 14 Dec 2026',
  reference_points: R513A_REFERENCE_POINTS,
  pressure_tolerance_bar: 0.05,
  valve_min_pct: 0, valve_max_pct: 100,
  high_sh_increase_k: 4, max_sample_age_ms: 1000,
  v1: {
    valve_gain_pct_per_k: 10, valve_setpoint_k: 6, valve_tolerance_pct: 2,
    closed_valve_tolerance_pct: 0.5, normal_sh_variation_k: 0.5,
    normal_valve_variation_pct: 3, high_pressure_variation_bar: 0.05,
  },
};

export function liveTestCriteria(configured: Criteria | null, first: Sample | null, now: number): Criteria {
  if (!first) throw new Error('No controller readings yet. Start the read-only adapter and wait for live data.');
  const sample = parseSample(first);
  const age = now - Date.parse(sample.sample_received_at);
  const maxAge = configured?.max_sample_age_ms ?? DEMO_CRITERIA.max_sample_age_ms;
  if (sample.transport_quality !== 'LIVE_VALID' || age < -500 || age > maxAge) {
    throw new Error('Fresh LIVE_VALID controller readings are required. Check the adapter connection and PC clock.');
  }
  if (configured) return parseCriteria(configured);
  return parseCriteria({
    ...DEMO_CRITERIA,
    id: 'COOL-BENCH-V1.0-CONTROLLER-TEST',
    controller_app_version: sample.APP_VERSION,
    approval: null,
  });
}

export function expectedValve(superheat: number, rules: V1Rules): number {
  return Math.max(0, Math.min(100, rules.valve_gain_pct_per_k * (superheat - rules.valve_setpoint_k)));
}
