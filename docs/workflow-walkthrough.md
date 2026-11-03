**Workflow integration — line-by-line walkthrough**

Workflow now connects the existing UI to your validation module. TestProgressService owns the running test and its rules. Workflow owns the UI-compatible run object, operator instructions, transport evidence and history events. The UI still saves that run through the existing API to SQLite.

**Exact Workflow source**

```ts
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
        : 'Press the defrost request once. Expect DEFROST with a 0% valve command and continuous telemetry.';
    }
    if (stage !== this.stage) this.move(stage, now, message);
    else this.run.reason = message;
  }
}
```

**Every non-empty line explained**

| Line | Meaning |
| --- | --- |
| 1 | Starts the imports from the app contract. |
| 2 | Imports the TypeScript descriptions of configuration, data source, saved run, transport reading and test ID. |
| 3 | Imports the verdict type and the functions that validate the configuration and transport packet shape. |
| 4 | Finishes the contract import. |
| 5 | Starts imports from your validation module. |
| 6 | Imports the reading processor, progress service and settings mapper as executable code. |
| 7 | Imports the service contract and the progress/UI-stage types. These types do not execute at runtime. |
| 8 | Finishes the validation import. |
| 10 | Keeps the old exported name Stage available to other files while its definition lives in Types/WorkflowStage.ts. |
| 12 | Declares the class used by the existing UI. |
| 13 | Declares the saved run object. The object reference is readonly; its fields can still be updated. |
| 14 | Starts the UI-facing stage at BASELINE, which the UI already understands. |
| 15 | Stores this run's progress service behind its interface. |
| 16 | Creates the processor used to prepare each incoming reading. |
| 17 | Stores the full initial operator instruction so it can be shown again if setup resets. |
| 19 | Receives the test, data-source mode, operator, configuration, start time in milliseconds and unique run ID. |
| 20 | Validates the configuration and gets the independent copy returned by parseCriteria. |
| 21 | Rejects an empty or whitespace-only operator name. |
| 22 | Keeps live mode blocked when the configuration has not been approved. |
| 23 | Maps settings and creates a new progress service for this run, using the same start time. |
| 24 | Builds the initial instruction using the configured target values. |
| 25 | Starts constructing the object that the UI and saving API already use. |
| 26 | Stores identity, selected test, mode, trimmed operator and the new workflow implementation version. workflow_version is separate from the Alsmart application version. |
| 27 | Stores the start time as an ISO string, leaves the end time unset and marks the run RUNNING. |
| 28 | Uses the setup instruction as the initial message and keeps formal integrated acceptance false. |
| 29 | Stores the configuration and starts empty check, event and sample arrays. Evaluated checks are filled during running updates and completion. |
| 30 | Finishes the run object. |
| 31 | Adds the initial event to the saved history. |
| 32 | Ends the constructor. |
| 34 | Exposes a read-only progress snapshot through the wrapper. |
| 35 | Returns the snapshot from your progress service. |
| 36 | Ends getProgress. |
| 38 | Declares the helper that adds a history event. |
| 39 | Appends its ISO time, current UI-facing stage and message. |
| 40 | Ends the event helper. |
| 42 | Declares the helper that changes the UI-facing stage. |
| 43 | Copies the new stage into the public stage field. |
| 44 | Copies its instruction into the run object. |
| 45 | Records the stage transition in the history. |
| 46 | Ends move. |
| 48 | Keeps the public finish entry point used by the app, including database-save and connection errors. |
| 49 | Leaves an already finished run unchanged. |
| 50 | Asks the progress service to finish and captures its complete snapshot. An already completed service keeps its real result. |
| 51 | Supplies the overall verdict and explanation for an external application stop. |
| 52 | An application-level ERROR supplies a failed Application execution check; normal service completions keep their already evaluated checks. |
| 53 | Ends the supplied result object and finish call. |
| 54 | Copies the completed check list into the UI/save object without sharing its array with the service. |
| 55 | Chooses a valid end timestamp and prevents it from preceding the run start, even after a clock error. |
| 56 | Stores the final verdict in the object read by the UI. |
| 57 | Stores the explanation in that same object. |
| 58 | Converts the end timestamp to the ISO format expected by persistence. |
| 59 | Keeps formal bench acceptance false; one software run cannot establish it. |
| 60 | Changes the UI stage to COMPLETE and records the final event using the end time. |
| 61 | Ends finish. |
| 63 | Handles the operator's Cancel action. |
| 64 | Ignores cancellation after completion. |
| 65 | Asks your service to cancel and applies its ABORTED result to the UI-facing run. |
| 66 | Ends cancel. |
| 68 | Handles a clock update, including periods with no incoming data. |
| 69 | Ignores clock updates after completion. |
| 70 | Lets your service check its timers, then copies its progress or result into the run. |
| 71 | Ends tick. |
| 73 | Receives a raw packet and the time the app observed it. |
| 74 | Stops accepting packets after completion. |
| 75 | Declares the transport sample that will be used for compatible evidence and CSV export. |
| 76 | Checks that the raw packet has the app's transport shape. This is a format check, not a scenario calculation. |
| 77 | Handles a packet whose transport shape is invalid. |
| 78 | Finishes both the app and progress service as ERROR, using the parsing error message when available. |
| 79 | Stops processing that malformed packet. |
| 80 | Ends the error-handling block. |
| 81 | Prepares the packet and uses the supplied observation time rather than taking another clock reading. |
| 82 | Feeds it to your progress service and keeps the returned progress/result. |
| 83 | Gets the last saved transport sample, or undefined if the array is empty. |
| 84 | Checks whether the current and previous packets describe the same receipt instant. Date.parse also handles equivalent timezone formats. |
| 85 | Copies a new packet into evidence. Healthy repeats are skipped; a repeat that explains a terminal failure is retained. |
| 86 | Copies the service's answer into the UI-facing run. |
| 87 | Ends ingest. |
| 89 | Declares the adapter between your progress format and the existing app format. |
| 90 | Selects the branch for a completed test. |
| 91 | Joins reasons into one UI string. A successful result with no failure reasons receives a useful nonempty message, as required by saving. |
| 92 | Stores the verdict and closes the run through the existing finish entry point. |
| 93 | Stops so the completed result cannot fall through into running-stage handling. |
| 94 | Ends the completed-result branch. |
| 95 | Maps your SETUP stage onto the UI's existing BASELINE stage. Other stage names pass through. |
| 96 | Copies the evaluated checks from a running snapshot so SQLite checkpoints retain them too. |
| 97 | Starts with the service's current instruction. |
| 98 | Restores the full configured operator instruction while waiting for initial setup. |
| 99 | Selects the stage in which the operator must perform the requested action. |
| 100 | Chooses the instruction according to the selected test. |
| 101 | For T02, asks for the configured temperature increase while keeping pressure fixed. |
| 102 | For T03, asks for one defrost request and explains the powered-on DEFROST and 0% valve command expectation. |
| 103 | Ends the operator-action instruction branch. |
| 104 | If the stage changed, updates it and records a transition event. |
| 105 | If the stage stayed the same, updates only the instruction, avoiding an event on every poll. |
| 106 | Ends applyProgress. |
| 107 | Ends the Workflow class. |

**Other production changes**

WorkflowStage.ts declares the six stage strings already supported by the UI. It is stored in Types and exported by the validation index. Workflow re-exports it under the old Stage name to preserve compatibility.

ITestProgressService now imports TestValidationResult and declares finish(result: TestValidationResult): TestValidationProgress. This lets the wrapper stop a run for application-level failures, such as unsuccessful evidence saving.

The new method in TestProgressService is:

```ts
finish(result: TestValidationResult): TestValidationProgress {
    if (this.result) return this.getProgress();
    return this.complete(result);
}
```

The first line declares the method and its input/output types. The second line preserves an already completed result. The third line uses the existing completion helper to copy the result and finish the service. The fourth line closes the method.

The calculation checker also preserves the old workflow's consistency rule:

```ts
if (Math.abs(reading.SH - (reading.T_SUCTION - reading.T_SAT)) > this.settings.calculationToleranceKelvin) {
    failures.push(`Reading ${index + 1}: reported superheat does not match the reported temperatures.`);
}
```

The first line compares reported SH with the value obtained from the two reported temperatures, allowing the configured tolerance. The second line records a failure when they disagree. The final line closes that condition. These checks remain in the validator rather than in the UI wrapper.

**What remains separate**

The validator now returns verdict, reasons and actual individual checks. The progress service retains these outcomes and Workflow copies them into the existing UI/persistence format for both checkpoints and final results. Unperformed criteria are omitted. Persistence of test-window markers and observation timestamps remains the next task.

Normal stage events describe stages returned to the app. T03 enters its DEFROST stage on the first fresh sample reporting DEFROST after one request, checks the 0% valve command throughout, and begins recovery on the first fresh NORMAL sample. These state boundaries establish the duration; gaps and stale readings remain ERROR. SH calculations are checked in baseline and recovery, not during DEFROST. New runs record workflow version 1.2.0 so historical blackout evidence remains distinguishable.

**Verification**

`npm test` runs the Vitest workflow/validation regressions, including powered-on T03, 0% commands, duration boundaries, telemetry errors and recovery. `npm run build` runs strict TypeScript checking and the production build. `npm run test:python` covers adapter failures and the SQLite evidence store.

The Python tests save powered-on T03-shaped PASS/FAIL/ERROR/ABORTED fixtures through the real SQLite store in a temporary directory, restart the store and verify that settings, readings, checks and events survive unchanged. These are synthetic storage fixtures, not live controller runs. No real bench data or project database is touched.
