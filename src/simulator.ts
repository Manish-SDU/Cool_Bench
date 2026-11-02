import { DEMO_CRITERIA, R513A_DRAFT_POINTS, type Sample } from './contract';

function saturationFromTable(pressure: number): number {
  const points = R513A_DRAFT_POINTS;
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

  resetDefrost(): void {
    this.defrost = false;
    this.previousDefrost = false;
    this.defrostUntil = 0;
  }

  sample(now: number): Sample {
    if (this.freeze && this.previousSample) return { ...this.previousSample };
    const startsDefrost = this.defrost && !this.previousDefrost && !this.fault;
    if (startsDefrost) this.defrostUntil = now + this.defrostDurationMs;
    this.previousDefrost = this.defrost;
    if (this.fault) this.defrostUntil = 0;
    if (!startsDefrost && !this.fault && now < this.defrostUntil && this.previousSample) {
      return { ...this.previousSample };
    }
    const state = this.fault ? 'FAULT' : 'NORMAL';
    const saturation = Math.round(saturationFromTable(this.pressure) * 100) / 100;
    const sh = this.temperature - saturation;
    const sample: Sample = {
      sample_received_at: new Date(now).toISOString(),
      transport_quality: this.connected ? 'MOCK' : 'DISCONNECTED',
      T_SUCTION: this.temperature, P_EVAP: this.pressure, T_SAT: saturation, SH: sh,
      VALVE_CMD: state === 'FAULT' ? 0 : Math.max(0, Math.min(100, 40 + (sh - 6) * 5)),
      STATE: state, DEFROST_REQUEST: this.defrost, FAULT_REQUEST: this.fault,
      SENSOR_VALID: !this.fault, ALARM_ACTIVE: this.fault, APP_VERSION: 'synthetic-demo-1',
    };
    this.previousSample = sample;
    return sample;
  }
}
