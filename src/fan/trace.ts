import { fanPreviewChecks, type FanSample } from './model';

export const trials = {
  T13A: 'T13 · Change P1 or P2 only. Keep P3 and P4 steady; observe the fan.',
  T13B: 'T13 · Change P3 or P4 only. Keep P1 and P2 steady; observe the valve.',
  T14: 'T14 · Request defrost once. Record through automatic recovery to NORMAL.',
  T15: 'T15 · Request a fault, release it, observe latched FAULT, then manually reset and wait for NORMAL.',
  T16: 'T16 · Observe invalid expansion measurements with P1 and P2 held steady.',
  T17: 'T17 · Observe invalid expansion calibration, then restore validity without a reset.',
};
export type Trial = keyof typeof trials;

const time = (s: FanSample) => Date.parse(s.sample_received_at);
const stopped = (s: FanSample) => s.FAN.fan_command_pct === 0 && !s.FAN.fan_active;
const normal = (s: FanSample) => s.STATE === 'NORMAL' && s.SENSOR_VALID && !s.ALARM_ACTIVE &&
  !s.DEFROST_ACTIVE && !s.FAULT_REQUEST && !s.DEFROST_REQUEST && !s.RESET_REQUEST;
export const ready = (s: FanSample) => normal(s) && s.VALVE_CMD !== null &&
  s.FAN.expansion_sensor_valid && s.FAN.subcooling_valid;

export function reviewTrace(trial: Trial, samples: FanSample[]) {
  const first = samples[0];
  const last = samples.at(-1);
  const incomplete = (reason: string) => ({ status: 'INCOMPLETE', reason });
  const check = (ok: boolean, reason: string) => ({ status: ok ? 'WITHIN LIMITS' : 'OUTSIDE LIMITS', reason });
  if (!first || !last || !ready(first) || samples.length < 2) return incomplete('Record from a valid NORMAL baseline.');
  if (samples.some(s => s.transport_quality !== 'LIVE_VALID' || s.VALVE_CMD === null || s.APP_VERSION !== first.APP_VERSION || s.SIMULATION_MODE !== first.SIMULATION_MODE)) {
    return incomplete('Missing valve command or changed controller source.');
  }
  const valveDrift = () => Math.max(...samples.map(s => Math.abs(s.VALVE_CMD! - first.VALVE_CMD!)));
  if (trial === 'T13A' || trial === 'T13B') {
    if (!samples.every(ready) || samples.some(s => s.T_SUCTION === null || s.P_EVAP === null)) {
      return incomplete('Valid NORMAL inputs required throughout.');
    }
    const changed = samples.some(s => trial === 'T13A'
      ? s.T_SUCTION !== first.T_SUCTION || s.P_EVAP !== first.P_EVAP
      : s.FAN.condensing_pressure_bar !== first.FAN.condensing_pressure_bar || s.FAN.liquid_temperature_c !== first.FAN.liquid_temperature_c);
    if (!changed) return incomplete('No change observed on the selected inputs.');
    const drift = trial === 'T13A' ? Math.max(...samples.map(s => Math.abs(s.FAN.fan_command_pct - first.FAN.fan_command_pct))) : valveDrift();
    return check(drift <= 1, `Maximum ${trial === 'T13A' ? 'fan' : 'valve'} change: ${drift} percentage points. Verify only the intended input changed.`);
  }
  if (trial === 'T16' || trial === 'T17') {
    const invalid = samples.filter(s => !s.FAN.expansion_sensor_valid);
    if (trial === 'T17' && samples.some(s => s.RESET_REQUEST)) return check(false, 'Reset observed during automatic recovery check.');
    if (!invalid.length || !samples.every(normal)) return incomplete('Need an invalid expansion interval with normal valve operation.');
    const safe = invalid.every(s => stopped(s) && !s.FAN.subcooling_valid);
    if (!safe) return check(false, 'Expected fan off and subcooling invalid during sensor invalidity.');
    if (trial === 'T16') return check(valveDrift() === 0, `Maximum valve change: ${valveDrift()} points; expected unchanged.`);
    if (!ready(last)) return incomplete('Awaiting valid expansion readings after restoration.');
    const recovered = fanPreviewChecks(last.FAN);
    if (!recovered.fan_command || !recovered.subcooling) return incomplete('Awaiting in-range expansion readings.');
    if (!recovered.fan_command.within_tolerance || !recovered.subcooling.within_tolerance ||
      last.FAN.fan_active !== (last.FAN.fan_command_pct > 0)) {
      return check(false, 'Recovered fan command, active flag or subcooling is inconsistent.');
    }
    return check(true, 'Both flags cleared, fan stopped and validity returned without an observed reset.');
  }
  const fault = trial === 'T15';
  const state = fault ? 'FAULT' : 'DEFROST';
  const trigger = samples.findIndex(s => fault ? s.FAULT_REQUEST : s.DEFROST_REQUEST);
  if (trigger < 0) return incomplete('Request not observed; cannot establish the two-second window.');
  if (!samples.slice(0, trigger).every(ready)) return incomplete('Controller left baseline before the request.');
  const event = samples.slice(trigger);
  const entry = event.findIndex(s => s.STATE === state);
  const response = event.find(s => s.STATE === state && stopped(s) && s.VALVE_CMD === 0 && (!fault || s.ALARM_ACTIVE));
  const elapsed = time(response ?? last) - time(event[0]!);
  if (elapsed > 2000) return check(false, 'Required shutdown response exceeded 2 s.');
  if (!response || entry < 0) return incomplete('Shutdown response not yet observed.');
  const active = event.slice(entry);
  const exit = active.findIndex(s => s.STATE !== state);
  const held = exit < 0 ? active : active.slice(0, exit);
  if (!held.includes(response)) return check(false, 'Shutdown was not observed during the first event.');
  if (held.some(s => time(s) >= time(response) && (!stopped(s) || s.VALVE_CMD !== 0 || (fault && !s.ALARM_ACTIVE)))) {
    return check(false, 'Shutdown conditions did not hold.');
  }
  if (fault) {
    const latch = held.find(s => s.FAULT_REQUEST === false && s.RESET_REQUEST === false && s.ALARM_ACTIVE && stopped(s) && s.VALVE_CMD === 0);
    const reset = active.find(s => s.RESET_REQUEST);
    if (reset && (reset.FAULT_REQUEST || !latch || time(reset) <= time(latch))) return check(false, 'No latched FAULT before reset.');
    if (exit >= 0 && (!reset || time(reset) > time(active[exit]!))) return check(false, 'FAULT cleared without an observed reset.');
    if (!reset || !ready(last)) return incomplete('Awaiting manual reset pulse and NORMAL recovery.');
    if (active.slice(exit).some(s => s.STATE !== 'INIT' && s.STATE !== 'NORMAL')) return check(false, 'Unexpected state after reset.');
    return check(true, `Shutdown and alarm in ${elapsed} ms. Latch, reset pulse and recovery observed; confirm manual action.`);
  }
  const duration = time(active[exit] ?? last) - time(active[0]!);
  if (duration > 36000 || active.some(s => s.RESET_REQUEST)) return check(false, 'Defrost exceeded 36 s or a reset was observed.');
  if (exit < 0 || !ready(last)) return incomplete('Awaiting automatic NORMAL recovery.');
  return check(duration >= 34000 && active.slice(exit).every(s => s.STATE === 'NORMAL' && !s.ALARM_ACTIVE), `Shutdown in ${elapsed} ms; defrost ${duration / 1000} s (34–36 s).`);
}
