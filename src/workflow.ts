import {
  type Criteria, type Mode, type Run, type Sample, type Scenario,
  type Verdict, parseCriteria, parseSample,
} from './contract';
import {
  ReadingProcessingService, TestProgressService, mapTestValidationSettings,
  type ITestProgressService, type TestValidationProgress, type WorkflowStage,
} from './validation';

export type { WorkflowStage as Stage } from './validation';

export class Workflow {
  readonly run: Run;
  stage: WorkflowStage = 'BASELINE';
  private readonly progressService: ITestProgressService;
  private readonly readingProcessor = new ReadingProcessingService();
  private readonly setupInstruction: string;

  constructor(scenario: Scenario, mode: Mode, operator: string, criteria: Criteria, now: number, id: string) {
    const config = parseCriteria(criteria);
    if (!operator.trim()) throw new Error('Enter the operator name before starting.');
    if (mode === 'LIVE' && !config.approval) throw new Error('Live acceptance requires approved criteria.');
    this.progressService = new TestProgressService(scenario, mapTestValidationSettings(config, mode), now);
    this.setupInstruction = `Set suction temperature to ${config.target_temperature_c} C and pressure to ${config.target_pressure_bar} bar(a). Keep requests off, sensors valid, state NORMAL and no alarm.`;
    this.run = {
      run_id: id, scenario, mode, operator: operator.trim(), workflow_version: '1.1.0',
      started_at: new Date(now).toISOString(), ended_at: null, status: 'RUNNING',
      reason: this.setupInstruction, official_acceptance: false,
      config, checks: [], events: [], samples: [],
    };
    this.event(now, 'Run started. Configuration captured; physical controls remain operator-owned.');
  }

  getProgress(): TestValidationProgress {
    return this.progressService.getProgress();
  }

  private event(now: number, message: string): void {
    this.run.events.push({ at: new Date(now).toISOString(), stage: this.stage, message });
  }

  private move(stage: WorkflowStage, now: number, message: string): void {
    this.stage = stage;
    this.run.reason = message;
    this.event(now, message);
  }

  finish(status: Verdict, reason: string, now: number): void {
    if (this.run.status !== 'RUNNING') return;
    const progress = this.progressService.finish({
      verdict: status, reasons: [reason],
      checks: status === 'ERROR' ? [{ name: 'Application execution', passed: false, reason }] : [],
    });
    if (progress.status === 'COMPLETED') this.run.checks = structuredClone(progress.result.checks);
    const endedAt = Math.max(Number.isFinite(now) ? now : Date.now(), Date.parse(this.run.started_at));
    this.run.status = status;
    this.run.reason = reason;
    this.run.ended_at = new Date(endedAt).toISOString();
    this.run.official_acceptance = false;
    this.move('COMPLETE', endedAt, reason);
  }

  cancel(now: number): void {
    if (this.run.status !== 'RUNNING') return;
    this.applyProgress(this.progressService.cancel(), now);
  }

  tick(now: number): void {
    if (this.run.status !== 'RUNNING') return;
    this.applyProgress(this.progressService.tick(now), now);
  }

  ingest(raw: unknown, now: number): void {
    if (this.run.status !== 'RUNNING') return;
    let sample: Sample;
    try { sample = parseSample(raw); }
    catch (error) {
      this.finish('ERROR', error instanceof Error ? error.message : 'Invalid telemetry.', now);
      return;
    }
    const receivedAt = Date.parse(sample.sample_received_at);
    if (this.run.scenario === 'T03' && this.stage === 'RESPONSE' &&
        now - receivedAt > this.run.config.max_sample_age_ms) {
      this.applyProgress(this.progressService.observeTelemetryLoss(receivedAt, now), now);
      return;
    }
    if (this.run.scenario === 'T03' && this.stage === 'DEFROST' &&
        now - receivedAt > this.run.config.max_sample_age_ms) {
      this.applyProgress(this.progressService.tick(now), now);
      return;
    }
    const previousSample = this.run.samples.at(-1);
    if (this.run.scenario === 'T03' && this.stage === 'RESPONSE' && previousSample &&
        receivedAt - Date.parse(previousSample.sample_received_at) > this.run.config.max_sample_age_ms) {
      const progress = this.progressService.observeTelemetryLoss(
        Date.parse(previousSample.sample_received_at),
        now,
      );
      this.applyProgress(progress, now);
      if (progress.status === 'COMPLETED') return;
    }
    const reading = this.readingProcessor.process(sample, now);
    const progress = this.progressService.addReading(reading, now);
    const previous = this.run.samples.at(-1);
    const duplicate = previous !== undefined && Date.parse(previous.sample_received_at) === Date.parse(sample.sample_received_at);
    if (!duplicate || progress.status === 'COMPLETED') this.run.samples.push(structuredClone(sample));
    this.applyProgress(progress, now);
  }

  private applyProgress(progress: TestValidationProgress, now: number): void {
    if (progress.status === 'COMPLETED') {
      const reason = progress.result.reasons.join(' ') || `${this.run.scenario} completed successfully.`;
      this.finish(progress.result.verdict, reason, now);
      return;
    }
    const stage = progress.stage === 'SETUP' ? 'BASELINE' : progress.stage;
    this.run.checks = structuredClone(progress.checks);
    let message = progress.message;
    if (progress.stage === 'SETUP') message = this.setupInstruction;
    if (stage === 'STIMULUS') {
      message = this.run.scenario === 'T02'
        ? `Increase suction temperature by at least ${this.run.config.high_temperature_step_c} C. Keep pressure fixed.`
        : 'Press the defrost request once. The controller should stop reporting telemetry during defrost.';
    }
    if (stage !== this.stage) this.move(stage, now, message);
    else this.run.reason = message;
  }
}
