import { type Sample } from './contract';

export class Simulator {
  temperature = 3;
  pressure = 3;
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
    if (this.defrost && !this.previousDefrost && !this.fault) this.defrostUntil = now + 6000;
    this.previousDefrost = this.defrost;
    if (this.fault) this.defrostUntil = 0;
    const state = this.fault ? 'FAULT' : now < this.defrostUntil ? 'DEFROST' : 'NORMAL';
    const saturation = -20 + 5 * this.pressure;
    const sh = this.temperature - saturation;
    const sample: Sample = {
      sample_received_at: new Date(now).toISOString(),
      transport_quality: this.connected ? 'MOCK' : 'DISCONNECTED',
      T_SUCTION: this.temperature, P_EVAP: this.pressure, T_SAT: saturation, SH: sh,
      VALVE_CMD: state === 'NORMAL' ? Math.max(0, Math.min(100, 40 + (sh - 8) * 5)) : 0,
      STATE: state, DEFROST_REQUEST: this.defrost, FAULT_REQUEST: this.fault,
      SENSOR_VALID: !this.fault, ALARM_ACTIVE: this.fault, APP_VERSION: 'synthetic-demo-1',
    };
    this.previousSample = sample;
    return sample;
  }
}
