# COOL-BENCH

An operator app for the COOL-BENCH Alsmart refrigeration bench (SDU × Danfoss).
It guides T01 Normal superheat, T02 High superheat, and T03 Defrost, then records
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
defrost switch is used only for T03; switch it on once when prompted. You can
leave it on, but it must not start a second cycle. Optional practice error
controls can fail or stop a run; leave them off for normal practice.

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
852/2004 requires an unbroken cold chain. The proposed refrigerant is R513A:
A1, near-zero glide, GWP 631 (AR4), a medium-temperature replacement for R134a.

## Test values in use (draft v0.4, R513A)

Mock practice now uses JP's draft
[COOL-BENCH Test Parameters v0.4 – R513A Revision](https://docs.google.com/document/d/1d-QtQzfk8pB0gbC9qKqjvzeN9OTK9_tTBcfhF3Svi_I/edit)
and the
[controller behaviour note](https://docs.google.com/document/d/1w6wRX0-cEqg_7jXPjQ9KqcxbOCoA_yQRefZY0vL1Wws/edit).
These values are **not approved yet**, so live mode stays locked.

| Value | Draft v0.4 |
| --- | --- |
| Baseline | −4 °C suction, 2.25 bar(a) (T_SAT ≈ −10 °C, SH ≈ 6 K), held for 3 s |
| Input tolerance | ±0.5 °C, ±0.1 bar |
| T_SAT / SH tolerance | ±1 K |
| Normal SH band | 4–8 K (setpoint 6 K) |
| Normal valve band | 20–80 % (carried over from v0.1; v0.4 leaves it to the control law) |
| T02 step | +5 °C (−4 → +1 °C, SH ≈ 11 K); SH must rise ≥ 4 K and valve ≥ 5 points within 5 s |
| T03 entry | DEFROST within 2 s of the request |
| T03 defrost | 35 s ± 2 s at 0 % ± 0.5 points |
| T03 recovery | 5 s in NORMAL with SH and valve back in band; no second cycle |
| Setup timeout | 10 s |
| Max sample age | 2 s |
| Refrigerant table | R513A dew point (Q = 1), CoolProp 8.0.0 `R513A.mix`, 1.783–2.807 bar(a) (−16 to −4 °C, 1 K steps) |

What changed in the app (v0.1 → v0.3):

- Refrigerant table switched from R134a to the R513A dew-point table.
- Baseline moved from 8 °C / 2.93 bar(a) to −4 °C / 2.25 bar(a); the normal
  SH band moved from 6–10 K to 4–8 K.
- The practice sliders now cover −15 to +10 °C and 1.84–2.70 bar(a), and reset
  to −4 °C / 2.25 bar(a). The mock valve law is centred on the 6 K setpoint.

Open design and implementation questions:

- The proposed 3 K low-SH and 12 K high-SH protection thresholds. v0.4 says
  they must be reviewed first and must not be treated as sensor faults.
- T03 currently requires the temperature, pressure, saturation and superheat
  readings throughout defrost and checks their calculations. Gustavo has
  questioned whether those values are meaningful or available during defrost.
  The team must agree on the required signals and test before this behavior
  changes; a mock PASS does not resolve that question.
- Gustavo confirmed the reference examples are mathematically correct but
  cautioned that the T02 endpoint of about 11 K is not a realistic efficient
  operating condition. The team must confirm the transient test and limits.

Still open before live mode:

- Approved R513A reference table (source, version and dew-point choice signed
  off by Mechatronics).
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
