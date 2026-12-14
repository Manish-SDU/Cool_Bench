import { DEMO_CRITERIA, expectedValve, type Criteria, type Sample } from './contract';

function saturationFromTable(pressure: number, points: [number, number][]): number {
  let i = 1;
  while (i < points.length - 1 && pressure > points[i]![0]) i++;
  const [p0, t0] = points[i - 1]!;
  const [p1, t1] = points[i]!;
  return t0 + (pressure - p0) * (t1 - t0) / (p1 - p0);
}

export class Simulator {
  temperature = DEMO_CRITERIA.target_temperature_c;
  pressure = DEMO_CRITERIA.target_pressure_bar;
  defrostDurationMs = DEMO_CRITERIA.defrost_duration_ms;
  defrost = false;
  fault = false;
  connected = true;
  freeze = false;
  private previousDefrost = false;
  private defrostUntil = 0;
  private previousSample: Sample | null = null;
  private faultLatched = false;

  constructor(private readonly criteria: Criteria = DEMO_CRITERIA) {}

  resetFault(): void {
    if (!this.fault) this.faultLatched = false;
  }

  resetDefrost(): void {
    this.defrost = false;
    this.previousDefrost = false;
    this.defrostUntil = 0;
  }

  sample(now: number): Sample {
    if (this.freeze && this.previousSample) return { ...this.previousSample };
    if (this.criteria.v1 && this.fault) this.faultLatched = true;
    const fault = this.fault || this.faultLatched;
    const startsDefrost = this.defrost && !this.previousDefrost && !fault;
    if (startsDefrost) this.defrostUntil = now + this.defrostDurationMs;
    this.previousDefrost = this.defrost;
    if (fault) this.defrostUntil = 0;
    const state = fault ? 'FAULT' : now < this.defrostUntil ? 'DEFROST' : 'NORMAL';
    const saturation = Math.round(saturationFromTable(this.pressure, this.criteria.reference_points) * 100) / 100;
    const sh = this.temperature - saturation;
    const valve = state !== 'NORMAL' ? 0 : this.criteria.v1
      ? expectedValve(sh, this.criteria.v1) : Math.max(0, Math.min(100, 40 + (sh - 6) * 5));
    const sample: Sample = {
      sample_received_at: new Date(now).toISOString(),
      transport_quality: this.connected ? 'MOCK' : 'DISCONNECTED',
      T_SUCTION: this.temperature, P_EVAP: this.pressure, T_SAT: saturation, SH: sh,
      VALVE_CMD: valve, SMV_POS: valve,
      STATE: state, DEFROST_REQUEST: this.defrost, FAULT_REQUEST: this.fault,
      SENSOR_VALID: true, ALARM_ACTIVE: fault, SMV_ENABLED: true,
      SMV_CONFIG_ERROR: false, PHYSICAL_SENSOR_VALID: true, SIMULATION_MODE: true,
      APP_VERSION: 'synthetic-demo-1',
      DEFROST_ACTIVE: state === 'DEFROST', RESET_REQUEST: false,
      HEARTBEAT: Math.floor(now / 250) % 65536,
    };
    this.previousSample = sample;
    return sample;
  }
}
