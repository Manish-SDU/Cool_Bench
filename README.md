# COOL-BENCH

COOL-BENCH is a local, operator-guided validation app for an Alsmart
refrigeration controller. It guides four tests, checks readings and records
the evidence behind each result.

> **Current status:** JP's V1.0 rules and Marks's read-only live adapter are
> integrated. Mock practice and software tests work.
> Markel's supplied R513A table is configured. Physical acceptance still needs
> verified controller mapping/build, setup approval and actual controller tests.
> Live telemetry can be previewed without unlocking tests.

## Try it online

**Public mock demo: <https://manish-sdu.github.io/Cool_Bench/>**

No installation or account required. The demo has no controller access and
stores practice runs **only in your browser**, not in a shared team notebook.
Use a nickname and export JSON/CSV before clearing browser data. Storage failures
are shown explicitly; mock results never count as physical acceptance.

## Physical bench: easy-start Windows package

Download and fully extract **COOL-BENCH-Windows.zip** from the
[latest private bench release](https://github.com/Manish-SDU/Cool_Bench/releases/latest)
(repository access required). Install Python 3.11+, then double-click
`COOL-BENCH.cmd` and choose **1**. The prebuilt package needs no Node.js.
For live readings, use **2** once to set up the adapter, then **3** in a second
window. Real setup approval is still required before live tests can start.

See the [bench team's testing guide](docs/bench-guide.md) for exact steps,
responsibilities, physical inputs, evidence export and troubleshooting.
Keep real controller connections and evidence local; do not expose port 8765
or the PLC to the internet.

## App preview

The screenshots show the actual app using **synthetic mock data**. The example
PASS is a practice result, not a physical-controller acceptance result.

![Guided workbench and virtual controls in mock practice](docs/images/mock-workbench.png)

![Notebook showing an example completed mock run](docs/images/mock-notebook.png)

## Run from source

Requirements: Node.js 22.12 or later and Python 3.11 or later.

```powershell
npm ci
npm start
```

Open <http://127.0.0.1:8765>. To stop the service, press `Ctrl+C` in its
terminal.

1. Enter an operator name and choose **Mock practice**.
2. Select T01, T02, T03 or F01 and press **Start**.
3. Follow the on-screen instructions and adjust the virtual controls.
4. Review the result and its checks in the notebook. Export a run as JSON or
   export its samples as CSV.

The virtual controls generate simulated readings. They do not operate the
PLC or physical bench. The service stores run evidence locally in
`data\runs\results.sqlite3`. Completed mock runs can be deleted from the
notebook; live and running evidence is protected.

## Tests and results

| Test | Purpose |
| --- | --- |
| T01: Normal superheat | Check a stable baseline and superheat calculation. |
| T02: High superheat | Increase suction temperature and observe the response. |
| T03: Defrost | Observe the reported state sequence, valve command and recovery. |
| F01: Fault and manual reset | Observe fault input, removal while FAULT stays latched, operator-confirmed reset and recovery. |

The app reports **PASS**, **FAIL**, **ERROR** or **ABORTED**, with checks and
reasons. A valve command or controller-reported position is not independent
proof that the physical valve moved.

JP's [V1.0 acceptance criteria](report/acceptance_criteria_v1.md) are for the
current two-potentiometer setup and are implemented in the current workflow:

- Valve regulation: `clamp(10 * (SH - 6), 0, 100)` within 2 percentage points.
- T01: 3 seconds, SH variation at most 0.5 K and command variation at most 3 points.
- T02: +1 ± 0.5 °C, pressure 2.25 ± 0.05 bar(a), pressure variation at most
  0.05 bar, SH rise at least 4 K and valve rise at least 5 points within 5 seconds.
- T03: DEFROST within 2 seconds, lasting 35 ± 2 seconds, command 0 ± 0.5 points.
  Five seconds of NORMAL recovery use the **current** SH, not the previous opening.
- Polling: 250 ms; missing/invalid data or a frozen heartbeat over 1000 ms
  produces ERROR. Heartbeat rollover is accepted.

F01 requires a fresh FAULT reading after the fault request is removed, before
manual reset. It then records the operator's **I performed manual reset**
confirmation and checks 5 continuous seconds of NORMAL regulation. A short
reset pulse need not appear in telemetry. No minimum pre-reset latch duration
has been specified by JP; the evidence records the observed samples, not an
invented timing requirement.

JP confirmed this reset approach on 14 December: no additional Alsmart reset
changes are needed now. He also approved using Markel's prepared R513A table.
The supplied [R513A PDF](R513A_PT_table.pdf) is now included and its 26 printed
**bar(a)** points are configured, with linear interpolation and no extrapolation.
At 2.25 bar(a), saturation is -10 °C and baseline SH is 6 K.

Historical runs retain their captured draft configuration. New mock runs use
V1.0 numerical rules and the supplied table, but their readings remain synthetic.

## Controller integration

Marks's `5fc5bf6` update supplies separate request registers. The adapter now
publishes `DEFROST_ACTIVE` (7301), `DEFROST_REQUEST` (7310), `FAULT_REQUEST`
(7311), `RESET_REQUEST` (7312) and the heartbeat (7289). Fault request is never
inferred from FAULT state. A defrost request may remain true after automatic
NORMAL recovery; recovery checks the active flag instead.

Before using live acceptance:

1. Use the supplied [R513A reference](R513A_PT_table.pdf), already transcribed
   into the example configuration. Do not use its bar(g) column.
2. Confirm the adapter mapping, units, pressure basis, controller build,
   heartbeat and the separate fault and defrost signals against Alsmart.
3. Copy [the example configuration](config/acceptance.example.json) to
   `config\acceptance.local.json`. Retain the supplied reference points and ID,
   set the verified controller version, then obtain real setup approval.
   Reference approval does not grant hardware or deployed-controller approval.
4. Obtain hardware approval and perform the physical tests with the team.

With the app running, start the **read-only live publisher**:

```powershell
python -m pip install -r adapter\requirements.txt
python adapter\marks_adapter.py --host 127.0.0.1
```

Select **Live controller** to preview readings. Tests remain locked without an
approved local configuration. The defaults are unit 255, address offset -1,
big word order and bar(a); verify these against the controller.
`--mapped-blocks --repeat` is diagnostic-only and never publishes to the app.
See [adapter setup](adapter/README_MARKS.md) for all commands.

## Development

```powershell
npm run build
npm run build:demo
npm test
npm run test:python
```

| Path | Contents |
| --- | --- |
| [src](src) | TypeScript interface, simulator and validation logic |
| [server](server) | Local telemetry service and SQLite run storage |
| [adapter](adapter) | Read-only controller adapter and diagnostics |
| [config](config) | Example acceptance configuration |
| [report](report) | Software report, editable diagrams and V1.0 criteria |
| [tests](tests) | Application and Python tests |

`dist` is the local bench build; `dist-demo` is the explicitly mock-only static
build for the `/Cool_Bench/` Pages path. The deployment workflow tests both
runtimes and publishes **only `dist-demo`**, not local configuration, PLC maps,
reports, SQLite evidence or the private bench ZIP. A separate Windows ZIP is
available to repository members as a workflow artifact and release download.
Local data and acceptance configuration are not committed.
