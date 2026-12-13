# COOL-BENCH

An operator app for the COOL-BENCH Alsmart refrigeration bench (SDU × Danfoss).
It guides T01 Normal superheat, T02 High superheat, and T03 Defrost sequence, then records
each run with a PASS, FAIL, ERROR, or ABORTED verdict.

## Requirements

- Node.js 22.12 or later
- Python 3.11 or later

## Run

```powershell
npm ci
npm start
```

Open <http://127.0.0.1:8765>. Stop the server with `Ctrl+C`.

## Use

1. Enter your name and leave **Data source** set to **Mock practice**.
2. Select a test and press **Start**.
3. Follow the on-screen instructions and adjust the controls as prompted.

Mock practice uses simulated readings and does not control real equipment. The
defrost request is used only for T03; press it once when prompted. The controller
should generate one accepted request per press, not repeat while held. T03 checks
NORMAL → DEFROST → NORMAL with fresh telemetry throughout and a 0% valve command
during DEFROST. It checks reported commands, not physical valve movement. Optional practice error controls
can fail or stop a run; leave them off for normal practice.

The Run notebook lists completed runs and supports JSON or CSV downloads. You
can search or filter runs, export the visible runs as JSON, or delete completed
mock runs. Deleting mock runs requires confirmation and offers a backup download.
Live and running evidence cannot be deleted. Run data is stored in SQLite at `data\runs\results.sqlite3`.

A mock PASS demonstrates the workflow only; it does not validate the controller.

JP has supplied a V1.0 acceptance baseline for the two-potentiometer setup.
It is recorded in [the report appendix](report/acceptance_criteria_v1.md).
The app still uses the older draft mock criteria and does not yet implement
V1.0. JP has clarified tolerances, freshness and recovery. Obtain Markel's
reference table and verify the controller signal mapping before acceptance.

For JP's simulator input settings, rebuild procedure and the reported runtime
editing progress, see [simulator guidance](adapter/README_MARKS.md#jps-simulator-inputs-11-december).

## Bench case

The draft bench case models a DX (direct expansion) cold room for chilled food
(dairy, fresh meat, produce) at about +2 °C. The refrigerant evaporates directly
in the evaporator, and the expansion valve controls superheat. The draft
evaporating range is −15 to −5 °C; the team has not yet confirmed the final
range. Below-zero operation can lead to frost, which motivates the defrost
sequence (T03). The sensor-fault alarm matters because EU Regulation (EC)
852/2004 requires an unbroken cold chain. JP confirms R513A as the current
working reference using dew-point saturation. Gustavo has updated the
thermodynamic reference, but its final table/source and acceptance parameters
still need review and approval.

## Provisional mock values (draft v0.4; acceptance pending)

Mock practice now uses JP's draft
[COOL-BENCH Test Parameters v0.4 – R513A Revision](https://docs.google.com/document/d/1d-QtQzfk8pB0gbC9qKqjvzeN9OTK9_tTBcfhF3Svi_I/edit)
and the
[controller behaviour note](https://docs.google.com/document/d/1w6wRX0-cEqg_7jXPjQ9KqcxbOCoA_yQRefZY0vL1Wws/edit).
T03 follows JP's powered-on proposal, clarified on 5 November: Alsmart stays on,
suspends normal SH control, and reports DEFROST with a 0% valve command for
30 seconds of simulated active defrost plus 5 seconds of drip-off. Both phases
remain in DEFROST; the separate 5-second recovery starts only after NORMAL returns.
JP expects state, valve command, alarm status, sensor validity, temperature and
pressure to remain readable. T_SAT and SH availability during DEFROST is still
to be confirmed. This supersedes the earlier telemetry-blackout assumption.
These values and the final behaviour are **not approved yet**, so live mode
stays locked.

| Value | Current draft |
| --- | --- |
| Baseline | −4 °C suction, 2.25 bar(a) (T_SAT ≈ −10 °C, SH ≈ 6 K), held for 3 s |
| Input tolerance | ±0.5 °C, ±0.1 bar |
| T_SAT / SH tolerance | ±1 K |
| Normal SH band | 4–8 K (setpoint 6 K) |
| Normal valve band | 20–80 % (carried over from v0.1; v0.4 leaves it to the control law) |
| T02 step | +5 °C (−4 → +1 °C, SH ≈ 6 → 11 K); draft response is ≥ 5 K SH and ≥ 5 valve points within 5 s |
| T03 entry | DEFROST within 2 s of one new request |
| T03 sequence | 35 s (30 s active + 5 s drip-off), with draft ±2 s tolerance, then NORMAL; fresh telemetry throughout |
| T03 valve command | Exactly 0% on every observed DEFROST sample |
| T03 recovery | 5 s of fresh NORMAL telemetry with SH and valve back in band |
| Setup timeout | 10 s |
| Max sample age | 2 s |
| Refrigerant table | Candidate R513A dew-point mock table; update from Gustavo's revised reference and obtain engineering approval |

What changed in the app (v0.1 → v0.4 draft):

- Mock reference table uses candidate R513A dew-point points; the revised
  thermodynamic table and final acceptance values still need review and approval.
- Baseline moved from 8 °C / 2.93 bar(a) to −4 °C / 2.25 bar(a); the normal
  SH band moved from 6–10 K to 4–8 K.
- The practice sliders now cover −15 to +10 °C and 1.84–2.70 bar(a), and reset
  to −4 °C / 2.25 bar(a). The mock valve law is centred on the 6 K setpoint.

Open design and implementation questions:

- The proposed 3 K low-SH and 12 K high-SH protection thresholds. v0.4 says
  they are operating limits for now, not automatic sensor faults or approved
  acceptance thresholds.
- T03 now checks one request, NORMAL → DEFROST → NORMAL, 35 s ± 2 s in
  DEFROST, a 0% valve command throughout, and 5 s of NORMAL recovery with SH
  and valve back in band. SH calculations and normal bands are not evaluated
  during DEFROST. T_SUCTION, P_EVAP, valve command, state, flags, version,
  quality and fresh timestamps remain required throughout. T_SAT and SH may be
  unavailable only during DEFROST; they are still required and checked in
  NORMAL baseline/recovery. The controller's actual availability there is not
  yet confirmed.
  Missing/stale/disconnected data gives ERROR, not an expected blackout.
  JP identifies the controller as Danfoss AS-CX06 Pro+ and the project as
  COOL_BENCH_DEV_V01. The intended state codes are INIT=0, NORMAL=1, DEFROST=2,
  FAULT=3. JP's PLC project is on Google Drive; Marks reports it runs in the
  Alsmart simulator and is checking the adapter's output values against it.
  Signal meanings, the deployed application build ID, and T_SAT/SH availability
  during DEFROST still need confirmation. Treat the simulator result as reported
  until the field-by-field comparison is shared.
  Matús's review fixes are merged.
  The 35 s DEFROST plus 5 s NORMAL recovery is an agreed simulation proposal,
  but exact timing/behavior and engineering approval of entry/timing tolerances
  and normal bands remain pending. The software
  sees one DEFROST state, so it cannot independently verify the 30/5-second
  internal split. A mock PASS does not validate the controller or physical valve movement.
- Gustavo previously cautioned that about 11 K is not a realistic efficient
  operating point. JP's latest proposal retains it as the T02 transient target;
  Mechatronics must confirm that challenge and its acceptance limits.

Still open before live mode:

- The app already runs T01/T02/T03 procedures, evaluates telemetry into
  PASS/FAIL/ERROR results, and stores run evidence in SQLite with JSON/CSV
  export. On 12 December Marks reported that simulator values can be changed
  at runtime and that the adapter detects live changes. On 13 December he
  reported that JP identified an inactive `sim_sensor_valid` as the reason
  for the simulator fault. After enabling it, Marks reported completing JP's
  requested tests and reading the changes successfully with his adapter.
  The specific cases, values, signal semantics and evidence still need to be
  shared. This is reported simulator progress, not proof of end-to-end app
  integration or physical controller acceptance.
  Marks's adapter work through commit `5331626` (8 December) is merged;
  JP's newer register layout is available as read-only `--mapped-blocks`
  diagnostics, not live publishing. Marks
  reported that JP's PLC program from Google Drive runs in the Alsmart
  simulator. Treat his simulator results as reported, not yet independently
  verified here; the next evidence needed is a field-by-field comparison of
  decoded adapter values with the PLC/Alsmart values, including units and flags.
  The included fake controller uses the older layout, not JP's mapped blocks.
  The merge retains a disconnected sample accepted by the service, and does not
  derive the separate `FAULT_REQUEST` physical input from `STATE == FAULT`.
  Confirm that mapping and the other output semantics before live use.
  Marks's five added diagnostics (SMV position, SMV enabled/configuration error,
  physical sensor validity, and simulation mode) are now captured in run
  samples, shown in sample details, and included in CSV evidence. They are
  capture-only and do not change verdicts; reported SMV position is not
  independent physical feedback. The supplied map is at
  [adapter/maps/MB_Default.mdf](adapter/maps/MB_Default.mdf), and its decoding
  still needs simulator comparison before live use.
- JP's PLC program and mappings have been provided to Marks; according to
  Marks, the program runs in the simulator. The current check is whether the
  adapter reads and decodes each output correctly, especially state,
  accepted-request behavior, fault-switch versus alarm signals, pressure
  basis, and deployed build ID. T_SAT/SH availability during DEFROST still
  needs confirmation. There is no continuous physical valve-position
  feedback; Angelo's pointer verification is the separate physical check.
- Sandra/Gaspar must provide controller/input details, calibrated temperature
  and pressure ranges, smallest repeatable adjustments, signal types and
  scaling/calibration from raw input (e.g. voltage/current/ADC) to °C and bar,
  pressure basis (absolute/gauge), wiring and hardware approval. A scaling
  equation means how the measured electrical input value is converted into the
  engineering value used by the app.
- Gustavo's revised R513A dew-point reference and final accepted operating
  values still need review. The 5 K T02 SH response and 5-point valve response
  within 5 s are draft criteria pending verification against the implemented
  PI control; the normal valve-command range is also unconfirmed. Gustavo
  considers 35 s a
  reasonable simulation duration compared with a physical defrost that may take
  up to 10 minutes; this is not yet a live-controller timing approval.
- Engineering approval of the configured limits and hardware, then verified
  live readings and acceptance runs. Live mode remains locked until these are
  complete.

## Live mode

Live mode remains locked until all of the following are ready:

1. A controller connection through Marks's adapter. See
   [adapter/README_MARKS.md](adapter/README_MARKS.md).
2. Approved test limits in `config\acceptance.local.json`. Start from
   [config/acceptance.example.json](config/acceptance.example.json) (it holds the
   draft v0.4 values), replace anything that changes during review, and
   complete the approval details.
   T03 uses `defrost_entry_timeout_ms` instead of the old
   `powerdown_entry_timeout_ms`; update any local configuration before use.
   New runs record workflow version `1.2.0`; historical blackout-run evidence
   is retained unchanged and must not be presented as a powered-on T03 result.
3. Hardware approval for power-up.

Progress is tracked in the
[data request form in Google Drive](https://docs.google.com/document/d/1diUMFZsKn1pXNeGw50k8a-ku4hF0WA6f/edit).
Items already provided or integrated are highlighted in dark green; the rest
are marked "Still needed".

Do not use live mode until the limits and hardware have been approved.

## Checks

```powershell
npm test
npm run test:python
npm run build
```

## Project files

- `src/`: TypeScript application and styles
- `server/`: local service for runs and telemetry
- `adapter/`: controller adapter
- `config/`: acceptance-limit configuration
- `public/`: local images used by the app
- `dist/`: generated application files, rebuilt by `npm start`
