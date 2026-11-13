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
defrost switch is used only for T03; switch it on once when prompted. T03 checks
NORMAL → DEFROST → NORMAL with fresh telemetry throughout and a 0% valve command
during DEFROST. It checks reported commands, not physical valve movement. Optional practice error controls
can fail or stop a run; leave them off for normal practice.

The Run notebook lists completed runs and supports JSON or CSV downloads. You
can search or filter runs, export the visible runs as JSON, or delete completed
mock runs. Deleting mock runs requires confirmation and offers a backup download.
Live and running evidence cannot be deleted. Run data is stored in SQLite at `data\runs\results.sqlite3`.

A mock PASS demonstrates the workflow only; it does not validate the controller.

## Bench case

The draft bench case models a DX (direct expansion) cold room for chilled food
(dairy, fresh meat, produce) at about +2 °C. The refrigerant evaporates directly
in the evaporator, and the expansion valve controls superheat. The draft
evaporating range is −15 to −5 °C; the team has not yet confirmed the final
range. Below-zero operation can lead to frost, which motivates the defrost
sequence (T03). The sensor-fault alarm matters because EU Regulation (EC)
852/2004 requires an unbroken cold chain. The final refrigerant has not yet been
confirmed. The mock reference currently uses a provisional R513A candidate only;
it is not an approved or final refrigerant choice.

## Provisional mock values (draft v0.4; refrigerant confirmation pending)

Mock practice now uses JP's draft
[COOL-BENCH Test Parameters v0.4 – R513A Revision](https://docs.google.com/document/d/1d-QtQzfk8pB0gbC9qKqjvzeN9OTK9_tTBcfhF3Svi_I/edit)
and the
[controller behaviour note](https://docs.google.com/document/d/1w6wRX0-cEqg_7jXPjQ9KqcxbOCoA_yQRefZY0vL1Wws/edit).
T03 follows JP's powered-on proposal, clarified on 5 November: Alsmart stays on,
suspends normal SH control, and reports DEFROST with a 0% valve command for
30 seconds of simulated active defrost plus 5 seconds of drip-off. Both phases
remain in DEFROST; the separate 5-second recovery starts only after NORMAL returns.
JP expects state, valve command, alarm status, sensor validity, temperature and
pressure to remain readable; actual availability still needs live verification. This supersedes
the earlier telemetry-blackout assumption. These values and the final behaviour
are **not approved yet**, so live mode stays locked.

| Value | Draft v0.4 |
| --- | --- |
| Baseline | −4 °C suction, 2.25 bar(a) (T_SAT ≈ −10 °C, SH ≈ 6 K), held for 3 s |
| Input tolerance | ±0.5 °C, ±0.1 bar |
| T_SAT / SH tolerance | ±1 K |
| Normal SH band | 4–8 K (setpoint 6 K) |
| Normal valve band | 20–80 % (carried over from v0.1; v0.4 leaves it to the control law) |
| T02 step | +5 °C (−4 → +1 °C, SH ≈ 11 K); SH must rise ≥ 4 K and valve ≥ 5 points within 5 s |
| T03 entry | DEFROST within 2 s of one new request |
| T03 sequence | 35 s (30 s active + 5 s drip-off), with draft ±2 s tolerance, then NORMAL; fresh telemetry throughout |
| T03 valve command | Exactly 0% on every observed DEFROST sample |
| T03 recovery | 5 s of fresh NORMAL telemetry with SH and valve back in band |
| Setup timeout | 10 s |
| Max sample age | 2 s |
| Refrigerant table | Provisional R513A mock-only dew-point table; replace after refrigerant confirmation and engineering approval |

What changed in the app (v0.1 → v0.3):

- Mock reference table switched to a provisional R513A dew-point table; final
  refrigerant confirmation is still pending.
- Baseline moved from 8 °C / 2.93 bar(a) to −4 °C / 2.25 bar(a); the normal
  SH band moved from 6–10 K to 4–8 K.
- The practice sliders now cover −15 to +10 °C and 1.84–2.70 bar(a), and reset
  to −4 °C / 2.25 bar(a). The mock valve law is centred on the 6 K setpoint.

Open design and implementation questions:

- The proposed 3 K low-SH and 12 K high-SH protection thresholds. v0.4 says
  they must be reviewed first and must not be treated as sensor faults.
- T03 now checks one request, NORMAL → DEFROST → NORMAL, 35 s ± 2 s in
  DEFROST, a 0% valve command throughout, and 5 s of NORMAL recovery with SH
  and valve back in band. SH calculations and normal bands are not evaluated
  during DEFROST. The existing telemetry schema still requires finite sensor
  fields, valid sensors, version, quality and fresh timestamps throughout.
  Missing/stale/disconnected data gives ERROR, not an expected blackout.
<<<<<<< HEAD
  JP has clarified the intended signals and timer semantics; Matús review,
=======
  JP has clarified the intended signals and timer semantics, and Matús's review
  fixes are merged. Agreement on reported versus computed T_SAT/SH,
>>>>>>> 295c0d447ec801f15cb0e66c9e78c8c073ef7f4c
  Alsmart implementation/live verification and engineering approval of the
  entry deadline, timing tolerance and normal bands remain pending. The software
  sees one DEFROST state, so it cannot independently verify the 30/5-second
  internal split. A mock PASS does not validate the controller or physical valve movement.
- Gustavo confirmed the reference examples are mathematically correct but
  cautioned that the T02 endpoint of about 11 K is not a realistic efficient
  operating condition. The team must confirm the transient test and limits.

Still open before live mode:

<<<<<<< HEAD
=======
- Marks's Modbus TCP groundwork and raw register diagnostics are integrated, along
  with Matús's incomplete-recovery verdict and simulated fault-status fixes.
  The [candidate register map](adapter/README_MARKS.md#markss-candidate-register-map-9-november)
  records Marks's 9 November input; decoding, missing state/request/sensor tags
  and real readings are not yet verified.
- Marks reports that `T_SAT` and `SH` need external computation. Guided tests
  currently expect controller-reported values; computing both from our own
  reference would not independently validate Alsmart's SH calculation.
  JP/Matús must agree on reported versus derived telemetry before changing that
  contract. Live mode remains locked; no computed substitutes are fabricated.
>>>>>>> 295c0d447ec801f15cb0e66c9e78c8c073ef7f4c
- Final refrigerant confirmation and an approved independent reference table
  (source, version and dew-point choice signed off by Mechatronics).
- Verified PLC/app version ID (`controller_app_version`).
- Sensor calibration and the adapter tag/address map from Marks.
- Sign-off of the values above (`approval` in the config).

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
