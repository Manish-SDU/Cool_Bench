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
Live and running evidence cannot be deleted. Run data is stored in `data\runs\`.

A mock PASS demonstrates the workflow only; it does not validate the controller.

## Test values in use (draft v0.1)

Mock practice now uses JP's draft
[COOL-BENCH Test Parameters v0.1](https://docs.google.com/document/d/1d-QtQzfk8pB0gbC9qKqjvzeN9OTK9_tTBcfhF3Svi_I/edit)
and the
[controller behaviour note](https://docs.google.com/document/d/1w6wRX0-cEqg_7jXPjQ9KqcxbOCoA_yQRefZY0vL1Wws/edit).
These values are **not approved yet**, so live mode stays locked.

| Value | Draft v0.1 |
| --- | --- |
| Baseline | 8 °C suction, 2.93 bar(a), held for 3 s |
| Input tolerance | ±0.5 °C, ±0.1 bar |
| T_SAT / SH tolerance | ±1 K |
| Normal SH band | 6–10 K |
| Normal valve band | 20–80 % |
| T02 step | +5 °C; SH must rise ≥ 4 K and valve ≥ 5 points within 5 s |
| T03 entry | DEFROST within 2 s of the request |
| T03 defrost | 35 s ± 2 s at 0 % ± 0.5 points |
| T03 recovery | 5 s in NORMAL with SH and valve back in band; no second cycle |
| Setup timeout | 10 s |
| Max sample age | 2 s |
| Refrigerant table | R134a (proposed), saturation points from CoolProp 8.0.0, 2.006–4.43 bar(a) (−10 to 12 °C) |

What changed in the app:

- The response timeout is now split in two: `high_response_timeout_ms` (T02)
  and `defrost_entry_timeout_ms` (T03). The old `response_timeout_ms` key is
  gone, so older local configs must be updated.
- T03 follows the controller note: one accepted press starts one cycle. The
  request may be a short pulse or stay held. A second press during the check
  gives ERROR; a repeated DEFROST cycle gives FAIL.
- The practice sliders now cover 0–25 °C and 2.01–4.43 bar(a), and reset to
  8 °C / 2.93 bar(a).

Still open before live mode:

- Refrigerant: the thermodynamics note says R-410A, the test sheet says R134a.
  Mechatronics must confirm one and supply the approved saturation table.
- Verified PLC/app version ID (`controller_app_version`).
- Sensor calibration and the adapter tag/address map from Marks.
- Sign-off of the values above (`approval` in the config).

## Live mode

Live mode remains locked until all of the following are ready:

1. A controller connection through Marks's adapter. See
   [adapter/README_MARKS.md](adapter/README_MARKS.md).
2. Approved test limits in `config\acceptance.local.json`. Start from
   [config/acceptance.example.json](config/acceptance.example.json) (it holds the
   draft v0.1 values), replace anything that changes during review, and
   complete the approval details.
3. Hardware approval for power-up.

Progress is tracked in the
[data request form in Google Drive](https://docs.google.com/document/d/1diUMFZsKn1pXNeGw50k8a-ku4hF0WA6f/edit).
Items already provided are highlighted in dark green; the rest are marked
"Still needed".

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
