# COOL-BENCH: Manish's guided operator workflow

Runnable operator interface and T01/T02/T03 sequencing for the COOL-BENCH
Alsmart refrigeration demonstrator. TypeScript implements the workflow and UI;
a small Python standard-library service provides local evidence persistence and
the normalized telemetry handoff. No Python packages, cloud service, database,
or controller writes are required.

## Status and ownership

**Manish's pre-hardware workflow deliverable is implemented and tested.**
Mock demonstrations are available immediately. Live bench acceptance is **not**
claimed: the supplied reviewed baseline leaves the live read path, refrigerant
reference, numerical limits and hardware approvals open.

The implementation follows [Problem Formulation V3](Docs/Problem_V3.docx.pdf),
Sections 5.2/5.3 and Appendix A, and
[Interface Baseline v0.2](Docs/COOL_BENCH_Interface_Baseline_v0.2_REVIEWED.docx),
Sections 3, 8, 9, 11 and 14.

| Owner | Boundary |
| --- | --- |
| Manish | Operator interface, instructions, selection, start/cancel and T01/T02/T03 progression: implemented here. |
| Marks | Demonstrate one real controller read method and map it into the normalized telemetry contract. No invented register addresses or MQTT topics are embedded here. |
| Matus | Review/own final acceptance checks and evidence handling. The tested draft checks/export here make the workflow independently demonstrable, not a change of ownership. |
| Gustavo / JP / Sandra | Supply approved reference data, controller behavior, timing, app version and integration decisions. Controller logic is not replaced by the mock simulator. |

Alsmart Design was found installed on this computer. No starter/controller
application is supplied in this workspace, so no Alsmart application was changed,
compiled, deployed, or claimed as verified. Keep using the native Service Tool for
full monitoring; the values here are the small set needed to guide the tests.

## Run on Windows

Requirements: Node.js 22.12+ and Python 3.11+ on PATH. Tested here with Node 22.20
and Python 3.12.4. Use PowerShell from this project directory.

```powershell
npm ci
npm start
```

Open **http://127.0.0.1:8765** in a browser. `npm start` type-checks and builds the
UI before starting the Python service. Stop it with Ctrl+C. After the first build,
`python -m server` starts the existing production build without rebuilding.
The app has no runtime internet dependency or external font requests.

If the default port is occupied, use:

```powershell
npm run build
python -m server --port 8766
```

Development uses two terminals:

```powershell
python -m server
```

```powershell
npm run dev
```

Visit http://127.0.0.1:5173; Vite proxies `/api` to the local Python service.
`npm run preview` alone does not provide the API; use the Python production
server to try the complete built application.

## Operator walkthrough

1. Leave **Data source = Mock demonstrator**. Enter an operator name.
2. Choose one of the three scenario cards.
3. Click **Reset mock inputs**: temperature 3 C, pressure 3 bar(a), requests
   off, communication healthy.
4. Start the selected test. Configuration is snapshotted and the initial record
   is saved before the run progresses.
5. Follow the current instruction:

| Scenario | Action after starting | Demonstration expectation |
| --- | --- | --- |
| T01 Normal superheat | Leave baseline controls steady for 2 seconds. | Independent synthetic reference gives T_SAT = -5 C and SH = 8 K; NORMAL, no alarm, intermediate command. |
| T02 High superheat | Wait for **Turn up the temperature**, then raise suction temperature from 3 to at least 6 C. Keep pressure at 3 bar(a). | SH rises at least 2.5 K and command rises at least 10 percentage points within 12 seconds. |
| T03 One defrost cycle | Wait for **Request one defrost cycle**, then enable **Defrost request** and keep it enabled through recovery. | NORMAL -> DEFROST -> NORMAL; 6-second demo defrost at 0% command, followed by 2 seconds of normal recovery without retrigger. |

These are **synthetic demonstration numbers**, not approved engineering limits.
The mock table is deliberately labeled non-refrigerant. It uses
`T_SAT = -20 + 5 * P_EVAP`, `SH = T_SUCTION - T_SAT`, and a bounded illustrative
valve response. It does not model plant dynamics, a real refrigerant, actuator
position, or an industrial controller.

The held-request instruction in T03 is an explicit operator procedure to cover
the formulation's no-retrigger requirement. Releasing it before recovery
completes makes this run ERROR, not a partial PASS.

### Failure and cancellation demonstrations

- **Cancel run** saves ABORTED with the samples collected so far.
- Under **Communication failure demo**, enable **Disconnect telemetry** or
  **Freeze sample timestamp** during a run: it becomes ERROR, never PASS.
- **Fault request** is a separate F01 training control, not a fourth automated
  test. In the mock it shows FAULT/alarm/0% command and invalid sensor status.
  It does not prove detection of a physically disconnected analog sensor.
- Invalid preconditions or a missing operator stimulus time out as ERROR.
  Valid input with an incorrect controller response is FAIL.
- For a save error, starting another run is blocked. Keep the page open,
  download a backup, restore the service/disk and click **Retry evidence save**.
  A controller-response PASS without a successful final save is not completed
  evidence.

## Evidence and interrupted runs

Records are written to `data\runs\<UUID>.json`, ignored by Git. Each contains:

- Unique run ID, operator, scenario and MOCK/LIVE source.
- Workflow version, baseline/configuration snapshot, reference ID, app version
  and any named approval.
- Start/end timestamps, stage events, observed samples, verdict and reason.
- Named assertion outcomes and reasons.

The initial record, approximately one-second checkpoints, and the final record
are saved with a flushed temporary file and atomic replacement. A crash can lose
the time since the last checkpoint; there is no claim of lossless acquisition
or power-loss-proof storage. Completed records and run configuration cannot be
overwritten through the API.

On **service restart**, saved RUNNING records become ABORTED with the last
checkpoint preserved. On **browser reload**, unfinished records remain visible
as RUNNING; use **Close interrupted run** to save them as ABORTED before starting
another run. If the service restarts while the browser is still holding a run,
download the unsaved browser snapshot and reload; the stored ABORTED record is
authoritative and is not overwritten.

**Download JSON** exports the full run. **Download samples CSV** exports the
sample trace; the JSON is the authoritative verdict/configuration record. The
notebook also exposes saved JSON. If the embedded VS Code browser blocks file
downloads, use an external browser, the API below, or the saved JSON on disk.
No individual run asserts integrated official acceptance:
`official_acceptance` remains false even for an approved LIVE PASS.

## Handoff to Marks: normalized telemetry

The stable contract is [src/contract.ts](src/contract.ts), not native controller
registers. The Python bridge is a local JSON handoff, **not** an implemented or
verified Modbus/MQTT controller connection.

| Field | Required representation |
| --- | --- |
| `sample_received_at` | ISO 8601 with timezone, generated by the PC adapter when a new coherent sample is received. Do not refresh this timestamp when returning cached data. |
| `transport_quality` | `MOCK`, `LIVE_VALID`, `STALE`, or `DISCONNECTED`. |
| `T_SUCTION`, `T_SAT` | Finite number in C, or `null` when unavailable. |
| `P_EVAP` | Finite number in **bar(a)**, or `null`. Approve any upstream gauge-to-absolute conversion. |
| `SH` | Finite number in K, or `null`. |
| `VALVE_CMD` | Finite commanded percentage; outside 0-100 causes FAIL. Never label it measured pointer position. |
| `STATE` | `INIT`, `NORMAL`, `DEFROST`, `FAULT`; Marks maps provisional raw enum 0/1/2/3 before publishing. |
| `DEFROST_REQUEST`, `FAULT_REQUEST`, `SENSOR_VALID`, `ALARM_ACTIVE` | Actual JSON booleans, not numeric/string approximations. |
| `APP_VERSION` | Nonempty controller app version, matching the approved run configuration. |

If the controller cannot expose its application version, the adapter may attach
the version from a verified deployment record, as allowed by the shared baseline.
Document that provenance rather than treating it as independently read telemetry.

Publish with `POST /api/telemetry`, `Content-Type: application/json`. Read with
`GET /api/telemetry`. The adapter must only mark `LIVE_VALID` after proving real
controller access, correct mapping/scaling and a coherent read. A malformed
publish invalidates the cached packet instead of leaving a previous good packet
available as if nothing failed. Until a publish arrives, GET returns 503.
Cached data retains its original timestamp; the workflow detects staleness.
The bridge never upgrades quality to LIVE_VALID.

UI acquisition runs about every 250 ms, plus request/save latency. The default
demonstration freshness limit is 2 seconds; exact duplicates do not advance
holds, backwards timestamps and excessive gaps produce ERROR. Values beyond the
independent reference table are rejected without extrapolation. Approve polling,
latency and timing tolerances with the real adapter before acceptance.

### Local API

| Method / path | Purpose |
| --- | --- |
| GET `/api/health` | Service readiness, `hardware_writes: false`. |
| GET `/api/config` | Live configuration or `live_config: null`. |
| POST / GET `/api/telemetry` | Publish/read the latest normalized packet. No hardware command path. |
| GET `/api/runs` | Run summaries, newest first. |
| GET `/api/runs/<UUID>` | Full saved JSON evidence. |
| POST `/api/runs` | Save a running checkpoint or terminal result. Immutable metadata and completed records are protected. |
| POST `/api/runs/<UUID>/abort` | Explicitly close an interrupted browser run as ABORTED; JSON body `{}`. |

The service binds only to loopback and rejects nonlocal hosts/untrusted browser
origins. This is a single-workstation lab tool, not a multiuser/authenticated
production service. The local adapter is trusted; JSON labels are not hardware
attestation. Do not expose the service publicly. Only built UI assets are
served; source documents and evidence directories are not static web roots.

## Handoff to Matus / integration: enabling live runs

1. Prove one actual controller-to-PC read path with Marks. Record protocol,
   addresses/topics, scaling, enum mapping, units, scan/poll rate and observed
   disconnection behavior outside the workflow core.
2. Approve the exact controller app, refrigerant and independent saturation
   reference, including dew/bubble convention where relevant and pressure basis.
3. Copy [config/acceptance.example.json](config/acceptance.example.json) to
   `config\acceptance.local.json`. **Every numeric value/reference in the example
   is unapproved synthetic data**. Replace it with reviewed engineering values.
   Populate `approval` only after team sign-off:

   ```json
   { "approved_by": "Named engineering approver", "approved_at": "2026-11-01T10:00:00+01:00" }
   ```

4. Use strictly increasing `[pressure_bar_absolute, saturation_temperature_c]`
   reference pairs spanning the full allowed pressure range. State the actual
   source/refrigerant in `reference_id`. Set all test setpoints/tolerances,
   defrost command/duration, recovery hold, freshness, and controller version.
5. Click **Reconnect service** or reload to validate/load the configuration.
   Invalid configuration is surfaced and blocks runs. Switch to LIVE; virtual
   controls are disabled. The configuration snapshot for an existing run never
   changes when files are edited.
6. Review the draft assertions in [src/workflow.ts](src/workflow.ts) against the
   final shared contract. Extend/change them only through team change control.
7. Run the integrated bench. Formal project acceptance still requires **three
   consecutive successful LIVE runs per scenario**, the separate manual F01
   record, physical pointer measurements/repeatability, and hardware approvals.
   This app saves individual runs; it does not certify that whole acceptance set.

**Hardware HOLD:** The reviewed baseline explicitly says the ordered 24 V/1 A
adapter is not approved against the controller's 30 W figure, the stepper-capable
controller variant must be confirmed, and I/O/motor wiring and current limits
need approval. This repository is not a wiring or power-up specification.

## Verification

```powershell
npm test
npm run test:python
npm run build
```

The TypeScript suite covers all three sequences, exact tolerance/deadline
boundaries, independently wrong SH, malformed/unknown data, stale/duplicate/
out-of-order/gapped telemetry, wrong quality/app, cancellation, fixed-pressure
requirements, stuck valve, defrost timing/command/retrigger and configuration
validation. Python tests exercise the actual HTTP service, read/publish/save,
atomic-write failures, restart recovery, immutable evidence, invalid adapter
updates, and loopback/static-file boundaries.

Browser verification on this workstation exercised T01/T02/T03 to saved MOCK
PASS, cancellation, frozen telemetry, failed-save/retry, reload/interrupted-run
closure, live-mode locking, and desktop/mobile layout. This is software/mock
verification, not live Alsmart or electrical verification.

## Implementation map

- [src/main.ts](src/main.ts): accessible operator UI, local API orchestration,
  controls, notebook and JSON/CSV export.
- [src/workflow.ts](src/workflow.ts): deterministic sequencer and draft checks;
  injectable clock inputs for tests, no DOM/network dependencies.
- [src/contract.ts](src/contract.ts): normalized variables, runtime guards,
  configuration and independent interpolation.
- [src/simulator.ts](src/simulator.ts): deliberately synthetic mock source.
- [src/evidence.ts](src/evidence.ts): stable sample CSV formatting and spreadsheet
  formula-string protection without altering numeric temperatures.
- [server/app.py](server/app.py): loopback HTTP, telemetry mailbox, atomic local
  evidence, restart recovery.
- [tests/workflow.test.ts](tests/workflow.test.ts) and
  [tests/test_server.py](tests/test_server.py): repeatable automated checks.

The supplied [Template](Template/) remains unchanged. Its soft palette, rounded
cards, dark action buttons, typographic hierarchy and illustrated hero informed
the workflow UI; unrelated adoption-center behavior was not reused. Original
[Docs](Docs/) are retained unchanged. Git is local; nothing is published to
GitHub automatically.
