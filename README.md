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
defrost switch is used only for T03; turn it on when prompted and leave it on
until the test ends. Optional practice error controls can fail or stop a run;
leave them off for normal practice.

The Run notebook lists completed runs and supports JSON or CSV downloads. You
can search or filter runs, export the visible runs as JSON, or delete completed
mock runs. Deleting mock runs requires confirmation and offers a backup download.
Live and running evidence cannot be deleted. Run data is stored in `data\runs\`.

A mock PASS demonstrates the workflow only; it does not validate the controller.

## Live mode

Live mode remains locked until all of the following are ready:

1. A controller connection through Marks's adapter. See
   [adapter/README_MARKS.md](adapter/README_MARKS.md).
2. Approved test limits in `config\acceptance.local.json`. Start from
   [config/acceptance.example.json](config/acceptance.example.json), enter the
   approved refrigerant table and tolerances, and complete the approval details.
3. Hardware approval for power-up.

The team is still completing the
[data request form in Google Drive](https://docs.google.com/document/d/1diUMFZsKn1pXNeGw50k8a-ku4hF0WA6f/edit).
Once it is filled in, the three of us on the software team can review the
requirements and continue preparing the approved live-mode configuration.

Do not use live mode until the limits and hardware have been approved.

## Checks

```powershell
npm test
npm run test:python
npm run build
```

## Project files

- `src/` — TypeScript application and styles
- `server/` — local service for runs and telemetry
- `adapter/` — controller adapter
- `config/` — acceptance-limit configuration
- `public/` — local images used by the app
- `dist/` — generated application files, rebuilt by `npm start`
