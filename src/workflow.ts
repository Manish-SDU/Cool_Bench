import {
  type Check, type Criteria, type Mode, type Run, type Sample, type Scenario,
  type Verdict, parseCriteria, parseSample, referenceTemperature,
} from './contract';

export type Stage = 'BASELINE' | 'STIMULUS' | 'RESPONSE' | 'DEFROST' | 'RECOVERY' | 'COMPLETE';

export class Workflow {
  readonly run: Run;
  stage: Stage = 'BASELINE';
  private stageSince: number;
  private stableSince: number | null = null;
  private lastTimestamp = -Infinity;
  private baseline: Sample | null = null;
  private previous: Sample | null = null;
  private defrostStarted = 0;
  private requestHeld = true;

  constructor(scenario: Scenario, mode: Mode, operator: string, criteria: Criteria, now: number, id: string) {
    const config = structuredClone(parseCriteria(criteria));
    if (!operator.trim()) throw new Error('Enter the operator name before starting.');
    if (mode === 'LIVE' && !config.approval) throw new Error('Live acceptance requires approved criteria.');
    this.stageSince = now;
    this.run = {
      run_id: id, scenario, mode, operator: operator.trim(), workflow_version: '1.0.0',
      started_at: new Date(now).toISOString(), ended_at: null, status: 'RUNNING',
      reason: `Set suction temperature to ${config.target_temperature_c} C and pressure to ${config.target_pressure_bar} bar(a). Keep requests off, sensors valid, state NORMAL and no alarm.`,
      official_acceptance: false,
      config, checks: [], events: [], samples: [],
    };
    this.event(now, 'Run started. Configuration captured; physical controls remain operator-owned.');
  }

  private event(now: number, message: string): void {
    this.run.events.push({ at: new Date(now).toISOString(), stage: this.stage, message });
  }

  private move(stage: Stage, now: number, message: string): void {
    this.stage = stage;
    this.stageSince = now;
    this.run.reason = message;
    this.event(now, message);
  }

  private check(name: string, passed: boolean, reason: string): void {
    this.run.checks.push({ name, passed, reason });
  }

  finish(status: Verdict, reason: string, now: number): void {
    if (this.run.status !== 'RUNNING') return;
    this.run.status = status;
    this.run.reason = reason;
    this.run.ended_at = new Date(now).toISOString();
    // A single software run cannot establish integrated bench acceptance.
    this.run.official_acceptance = false;
    this.move('COMPLETE', now, reason);
  }

  cancel(now: number): void {
    this.finish('ABORTED', 'Operator cancelled the run.', now);
  }

  tick(now: number): void {
    if (this.run.status !== 'RUNNING') return;
    const c = this.run.config;
    if (now - Math.max(this.lastTimestamp, Date.parse(this.run.started_at)) > c.max_sample_age_ms) {
      this.finish('ERROR', 'Telemetry missing or stale. No judgement is possible.', now);
      return;
    }
    const elapsed = now - this.stageSince;
    const responseLimit = this.run.scenario === 'T02' ? c.high_response_timeout_ms : c.defrost_entry_timeout_ms;
    if ((this.stage === 'BASELINE' || this.stage === 'STIMULUS') && elapsed > c.setup_timeout_ms) {
      this.finish('ERROR', 'Required operator inputs were not established before the setup timeout.', now);
    } else if (this.stage === 'RESPONSE' && elapsed > responseLimit) {
      this.check(this.run.scenario === 'T02' ? 'response-time' : 'defrost-entry', false,
        `Controller did not produce the required response within ${responseLimit} ms.`);
      this.finish('FAIL', 'Response deadline exceeded with valid telemetry.', now);
    } else if (this.stage === 'DEFROST' && now - this.defrostStarted > c.defrost_duration_ms + c.defrost_tolerance_ms) {
      this.check('defrost-duration', false, 'DEFROST exceeded the configured duration window.');
      this.finish('FAIL', 'Defrost did not finish on time.', now);
    }
  }

  ingest(raw: unknown, now: number): void {
    if (this.run.status !== 'RUNNING') return;
    let sample: Sample;
    try { sample = parseSample(raw); }
    catch (error) {
      this.finish('ERROR', error instanceof Error ? error.message : 'Invalid telemetry.', now);
      return;
    }
    const c = this.run.config;
    const at = Date.parse(sample.sample_received_at);
    this.run.samples.push(structuredClone(sample));
    const required = [sample.T_SUCTION, sample.P_EVAP, sample.T_SAT, sample.SH, sample.VALVE_CMD];
    const expectedQuality = this.run.mode === 'MOCK' ? 'MOCK' : 'LIVE_VALID';
    if (sample.transport_quality !== expectedQuality || now - at > c.max_sample_age_ms || at - now > 500 ||
        required.some(v => v === null) || !sample.SENSOR_VALID || sample.APP_VERSION !== c.controller_app_version) {
      this.finish('ERROR', 'Telemetry quality, freshness, required values, sensor validity or application version is invalid.', now);
      return;
    }
    if (at < this.lastTimestamp) {
      this.finish('ERROR', 'Out-of-order telemetry timestamp.', now);
      return;
    }
    if (at === this.lastTimestamp) { this.run.samples.pop(); this.tick(now); return; }
    if (this.lastTimestamp !== -Infinity && at - this.lastTimestamp > c.max_sample_age_ms) {
      this.finish('ERROR', 'Telemetry gap exceeded the freshness limit.', now);
      return;
    }
    this.lastTimestamp = at;
    this.tick(now);
    if (this.run.status !== 'RUNNING') return;
    const temperature = sample.T_SUCTION!;
    const pressure = sample.P_EVAP!;
    const valve = sample.VALVE_CMD!;
    let reference: number;
    try { reference = referenceTemperature(c, pressure); }
    catch (error) {
      this.finish('ERROR', error instanceof Error ? error.message : 'Invalid reference.', now);
      return;
    }
    if (valve < 0 || valve > 100) {
      this.check('valve-bounds', false, `VALVE_CMD ${valve}% is outside 0-100%.`);
      this.finish('FAIL', 'Controller command is out of bounds.', now);
      return;
    }
    if (sample.ALARM_ACTIVE || sample.FAULT_REQUEST || sample.STATE === 'FAULT') {
      this.check('normal-operation', false, 'Fault or alarm occurred during a guided non-fault test.');
      this.finish('FAIL', 'Unexpected controller fault/alarm. Use the separate F01 manual demonstration.', now);
      return;
    }
    const inputsAtBaseline = Math.abs(temperature - c.target_temperature_c) <= c.temperature_tolerance_c &&
      Math.abs(pressure - c.target_pressure_bar) <= c.pressure_tolerance_bar &&
      sample.STATE === 'NORMAL' && !sample.DEFROST_REQUEST;
    const referenceCorrect = Math.abs(sample.T_SAT! - reference) <= c.sh_tolerance_k &&
      Math.abs(sample.SH! - (temperature - reference)) <= c.sh_tolerance_k &&
      Math.abs(sample.SH! - (temperature - sample.T_SAT!)) <= c.sh_tolerance_k;
    if (this.stage === 'BASELINE') {
      if (!inputsAtBaseline) { this.stableSince = null; this.previous = sample; return; }
      this.stableSince ??= now;
      if (now - this.stableSince < c.baseline_hold_ms) { this.previous = sample; return; }
      const checks: Check[] = [
        { name: 'independent-reference', passed: referenceCorrect, reason: `Expected T_SAT ${reference.toFixed(2)} C and SH ${(temperature - reference).toFixed(2)} K; tolerance ${c.sh_tolerance_k} K.` },
        { name: 'normal-superheat', passed: sample.SH! >= c.normal_sh_min_k && sample.SH! <= c.normal_sh_max_k, reason: `SH ${sample.SH} K; allowed ${c.normal_sh_min_k}-${c.normal_sh_max_k} K.` },
        { name: 'intermediate-command', passed: valve >= c.valve_min_pct && valve <= c.valve_max_pct, reason: `Command ${valve}%; allowed ${c.valve_min_pct}-${c.valve_max_pct}%.` },
        { name: 'normal-no-alarm', passed: true, reason: 'Stable NORMAL, valid sensors, requests clear and no alarm.' },
      ];
      this.run.checks.push(...checks);
      if (checks.some(check => !check.passed)) this.finish('FAIL', 'Baseline response failed the configured checks.', now);
      else if (this.run.scenario === 'T01') this.finish('PASS', 'Normal superheat checks satisfied.', now);
      else {
        this.baseline = structuredClone(sample);
        this.move('STIMULUS', now, this.run.scenario === 'T02'
          ? `Increase suction temperature by at least ${c.high_temperature_step_c} C. Keep pressure fixed.`
          : 'Press the defrost request once. Holding it must not start a second cycle.');
      }
    } else if (this.run.scenario === 'T02') {
      const base = this.baseline!;
      if (Math.abs(pressure - base.P_EVAP!) > c.pressure_tolerance_bar) {
        this.finish('ERROR', 'Pressure changed beyond the allowed fixed-pressure tolerance.', now);
        return;
      }
      if (sample.STATE !== 'NORMAL' || sample.DEFROST_REQUEST) {
        this.finish('FAIL', 'High-superheat response left NORMAL or received an unexpected defrost request.', now);
        return;
      }
      if (this.stage === 'STIMULUS' && temperature - base.T_SUCTION! >= c.high_temperature_step_c) {
        this.move('RESPONSE', now, 'Temperature step observed. Waiting for increased superheat and valve command.');
      }
      if (this.stage === 'RESPONSE') {
        if (temperature - base.T_SUCTION! < c.high_temperature_step_c) {
          this.finish('ERROR', 'Temperature stimulus was removed before the response could be judged.', now);
          return;
        }
        if (sample.SH! - base.SH! >= c.high_sh_increase_k && valve - base.VALVE_CMD! >= c.high_valve_increase_pct) {
          this.check('high-superheat-reference', referenceCorrect, `Independent SH reference ${(temperature - reference).toFixed(2)} K.`);
          this.check('opening-response', true, `SH increased ${(sample.SH! - base.SH!).toFixed(2)} K; command increased ${(valve - base.VALVE_CMD!).toFixed(2)} percentage points within ${now - this.stageSince} ms.`);
          this.finish(referenceCorrect ? 'PASS' : 'FAIL', referenceCorrect ? 'High-superheat opening response verified.' : 'High-superheat reference mismatch.', now);
        }
      }
    } else {
      if (Math.abs(pressure - c.target_pressure_bar) > c.pressure_tolerance_bar ||
          Math.abs(temperature - c.target_temperature_c) > c.temperature_tolerance_c) {
        this.finish('ERROR', 'Keep the baseline sensor inputs fixed during the defrost test.', now);
        return;
      }
      // JP's controller note: one accepted press starts one cycle, so the request
      // may be a short pulse or stay held. A second press during the check is not allowed.
      if (this.stage !== 'STIMULUS') {
        if (sample.DEFROST_REQUEST && !this.previous?.DEFROST_REQUEST) {
          this.finish('ERROR', 'Press the defrost request only once during T03.', now);
          return;
        }
        if (!sample.DEFROST_REQUEST) this.requestHeld = false;
      }
      if (this.stage === 'STIMULUS') {
        if (sample.DEFROST_REQUEST && !this.previous?.DEFROST_REQUEST) {
          this.move('RESPONSE', now, 'Defrost request observed. Waiting for DEFROST.');
        } else if (sample.STATE !== 'NORMAL') {
          this.finish('FAIL', 'State changed before an observed defrost request.', now);
          return;
        }
      }
      if (this.stage === 'RESPONSE') {
        if (sample.STATE === 'DEFROST') {
          this.defrostStarted = now;
          this.check('defrost-entry', true, `Observed NORMAL -> request -> DEFROST within ${now - this.stageSince} ms (limit ${c.defrost_entry_timeout_ms} ms).`);
          this.move('DEFROST', now, 'Observe the timed defrost cycle.');
        } else if (sample.STATE !== 'NORMAL') {
          this.finish('FAIL', 'Unexpected state while awaiting defrost.', now);
          return;
        }
      }
      if (this.stage === 'DEFROST') {
        if (sample.STATE === 'DEFROST' && Math.abs(valve - c.defrost_valve_pct) > c.valve_tolerance_pct) {
          this.check('defrost-command', false, `Expected ${c.defrost_valve_pct}% command, observed ${valve}%.`);
          this.finish('FAIL', 'Incorrect valve command during defrost.', now);
        } else if (sample.STATE === 'NORMAL') {
          const duration = now - this.defrostStarted;
          const valid = Math.abs(duration - c.defrost_duration_ms) <= c.defrost_tolerance_ms;
          this.check('defrost-duration', valid, `Observed ${duration} ms; expected ${c.defrost_duration_ms} +/- ${c.defrost_tolerance_ms} ms (polling resolution applies).`);
          if (!valid) this.finish('FAIL', 'Defrost duration outside the configured window.', now);
          else this.move('RECOVERY', now, 'Returned to NORMAL. Observing normal operation and checking for a repeated cycle.');
        } else if (sample.STATE !== 'DEFROST') this.finish('FAIL', 'Unexpected state during defrost.', now);
      }
      if (this.stage === 'RECOVERY') {
        if (sample.STATE !== 'NORMAL') this.finish('FAIL', 'Defrost retriggered or recovery left NORMAL.', now);
        else if (!referenceCorrect || valve < c.valve_min_pct || valve > c.valve_max_pct ||
                 sample.SH! < c.normal_sh_min_k || sample.SH! > c.normal_sh_max_k) {
          this.finish('FAIL', 'Normal calculations or valve command did not recover.', now);
        } else if (now - this.stageSince >= c.recovery_hold_ms) {
          this.check('defrost-command', true, 'Defrost command stayed within the configured tolerance.');
          this.check('normal-recovery', true, 'Recovered NORMAL calculations and intermediate valve command.');
          this.check('no-retrigger', true, this.requestHeld
            ? 'Request stayed held through defrost and recovery; no repeated cycle.'
            : 'One request produced one cycle; no repeated cycle during the NORMAL observation.');
          this.finish('PASS', 'Ordered defrost sequence, duration and recovery verified.', now);
        }
      }
    }
    this.previous = sample;
  }
}
