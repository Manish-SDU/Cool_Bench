**Individual check results — code walkthrough**

The engine already decided PASS, FAIL, ERROR or ABORTED. This change adds the actual evaluated conditions to that result and carries them into the existing UI and SQLite persistence.

```text
Validation comparisons -> TestValidationResult.checks
                      -> TestProgressService retains the outcomes
                      -> Workflow.run.checks
                      -> existing UI checklist and SQLite evidence JSON
```

**1. The result shape**

```ts
import type { TestVerdict } from "./TestVerdict.js";
import type { TestValidationCheck } from "./TestValidationCheck.js";

export type TestValidationResult = {
    verdict: TestVerdict;
    reasons: string[];
    checks: TestValidationCheck[];
};
```

The first import supplies the overall verdict type. The second supplies the shape of one check. verdict remains the overall decision. reasons remains the list of explanations. checks is now a required array of individual outcomes. Each item uses name, passed and reason, matching the existing app contract.

A false check means that condition was not met. The existing code still distinguishes an untrustworthy test (ERROR) from a controller failing an acceptance criterion (FAIL). It does not infer that distinction by counting red checkboxes.

**2. One collector per validation call**

```ts
    validateNormalSuperheat(readings: ControllerSample[]): TestValidationResult {
        const checks: TestValidationCheck[] = [];
        const inputErrors = this.getInputErrors(readings, 3, checks);
        if (inputErrors.length > 0) return { verdict: "ERROR", reasons: inputErrors, checks };

        const samples = readings as ValidControllerSample[];
        const statusFailures = this.getControllerStatusFailures(samples, checks);
        if (statusFailures.length > 0) return { verdict: "FAIL", reasons: statusFailures, checks };
        const setupErrors = this.getNormalSetupErrors(samples, checks);
        if (setupErrors.length > 0) return { verdict: "ERROR", reasons: setupErrors, checks };

        const failures = this.getCalculationFailures(samples, checks);
        failures.push(...this.getNormalBehaviourFailures(samples, checks));
        return { verdict: failures.length === 0 ? "PASS" : "FAIL", reasons: failures, checks };
    }
```

Line by line:

1. The method receives the completed readings and returns a TestValidationResult.
2. checks starts as an empty list for this call. No assumed passes are inserted.
3. getInputErrors checks usable settings, fields, quality, sensors, version, timestamps and reference coverage, adding outcomes to the same list.
4. If usable data is missing, the result is ERROR and contains only the checks evaluated so far.
5. samples is the typed view used after all required fields have been checked.
6. getControllerStatusFailures evaluates alarms, the fault switch, FAULT state and the 0-100 percent command bounds, appending their outcomes.
7. A controller-status failure returns FAIL with the checks already evaluated.
8. getNormalSetupErrors checks the actual baseline count, duration and starting conditions, adding outcomes.
9. An unusable setup returns ERROR before later controller criteria are reported.
10. getCalculationFailures evaluates the three calculation/consistency rules and records separate outcomes.
11. getNormalBehaviourFailures checks state, request, the reported operating band and valve band. Its failure messages are added to failures.
12. The return keeps the existing PASS/FAIL decision and now includes checks alongside reasons.

Braces close the method or its return object. Blank lines only separate the groups visually. The T02 and T03 methods use the same collector pattern, adding their response and powered-on defrost/recovery criteria at the points where they are evaluated.

**3. Recording an individual outcome**

```ts
    private addCheck(checks: TestValidationCheck[], name: string, failures: string[], successReason: string): string[] {
        const reasons = [...new Set(failures)];
        checks.push({
            name,
            passed: reasons.length === 0,
            reason: reasons.length > 0 ? reasons.join(" ") : successReason,
        });
        return reasons;
    }
```

- checks is the destination list passed by the calling validation method.
- name is the readable criterion label.
- failures contains the messages produced by the actual comparisons for this criterion.
- successReason describes what was verified when the criterion had no failure messages.
- new Set(failures) removes identical repeated messages. Spreading it creates a normal string array.
- checks.push adds one criterion object.
- name uses the supplied label.
- passed is true only when that criterion has no failures.
- reason combines its failure messages or uses the verified success description.
- return reasons lets a caller also append these failures to the overall decision's reasons.

For example, Connection quality comes from comparing each supplied reading's transport_quality to the configured expectedQuality. Sensor validity comes from SENSOR_VALID. A correct controller version can therefore be green while sensor validity is red. A failed overall result is never simply copied into every row.

**4. Keeping results across a running test**

```ts
    private recordChecks(checks: TestValidationCheck[]): void {
        for (const check of checks) {
            const index = this.checks.findIndex(existing => existing.name === check.name);
            if (index === -1) this.checks.push(structuredClone(check));
            else if (this.checks[index]?.passed) this.checks[index] = structuredClone(check);
        }
    }
```

- The loop processes the newly evaluated check objects.
- findIndex looks for the same readable criterion name in the accumulated list.
- A new name is copied into the list.
- An existing passing entry can be updated by newer evidence, including a failure.
- An existing failed entry is retained, so later data cannot silently turn it green.
- structuredClone prevents callers from changing the service's private outcome objects.

The service records shared reading checks whenever addReading evaluates a packet. It also records the accepted baseline checks, and the real stage/timing checks when their observations occur. Each criterion has one row, not one row per polling cycle. Baseline and Recovery use different prefixes because they evaluate different periods.

While T02 waits, observed increases can be recorded as passed. An increase that has not occurred is not declared a failed deadline in advance. When the response deadline actually expires, the engine records the missing increases, missing combined response and failed deadline. T03 checks DEFROST entry and its 0% valve command on fresh samples, records duration on return to NORMAL, and validates the recovery hold. It never treats missing telemetry as expected or judges normal SH control during DEFROST.

**5. Completing a run**

```ts
    private complete(result: TestValidationResult): TestValidationProgress {
        this.recordChecks(result.checks);
        this.result = { ...structuredClone(result), checks: structuredClone(this.checks) };
        this.stage = "COMPLETE";
        return this.getProgress();
    }
```

The first line declares the completion helper. recordChecks merges the final method's evaluated outcomes. The next line copies the result and replaces its local checks list with the complete accumulated list. The stage becomes COMPLETE. getProgress returns a protected snapshot. The final brace closes the method.

Cancellation supplies ABORTED with an empty new checks list; the helper still preserves checks genuinely completed earlier. Cancelling before any observation therefore has no test checks. An interrupted run can also retain the evaluated checks already written in its latest checkpoint.

**6. Copying checks into the app**

A running snapshot now includes checks, and applyProgress copies them with:

```ts
this.run.checks = structuredClone(progress.checks);
```

This makes the evaluated outcomes available to the normal checkpoint save. The UI currently shows its result checklist after completion; no new UI controls or layout are required.

The finished-run path is:

```ts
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
```

The guard preserves a terminal run. progressService.finish supplies an external application result when needed, such as an evidence-save error. That external ERROR carries an Application execution failure. If the test engine already completed, finish returns its actual existing result instead, preserving its criterion outcomes. The next line copies that completed list into run.checks. The remaining lines keep the existing verdict, explanation, end-time, formal-acceptance and final-event handling.

**7. UI and SQLite**

The UI already iterates workflow.run.checks and displays name, passed and reason. The save path snapshots workflow.run and posts it to the existing API. SQLite stores the entire evidence JSON, including checks. No database schema change or extra endpoint is needed. A reload returns the same booleans, names and descriptions. Running checkpoints carry partial evaluated lists too.

**Examples and test scope**

The tests cover true passes, individual failures, unperformed-stage omission, cancellation, retained failures, unique names and independent snapshot arrays. They also prove that a reported value can be within its operating band while its calculation is wrong: those two criteria receive different outcomes.

The mock run below has an overall FAIL because the valve never produced the required increase. Its earlier successful conditions remain passed:

| Check | Condition met? |
| --- | --- |
| Controller application version | Yes |
| Sensor validity | Yes |
| Baseline duration | Yes |
| Superheat increase | Yes |
| Valve opening increase | No |
| Combined opening response | No |
| Response deadline | No |

Strict TypeScript checks and mock regressions are used for verification. Existing Vitest-style cases are exercised through the temporary Node test adapter because the app dependencies are not installed; this is not a claim that npm test or a browser session was run. A real SQLite-store round-trip also verifies final results and interrupted-checkpoint recovery with the full check lists. These tests use mock data and a temporary database; they do not change the project's real saved runs.

Saving accepted test-window markers and observation timestamps remains the next evidence task.
