# COOL-BENCH: guided test workflow

Operator app for the COOL-BENCH Alsmart refrigeration bench (SDU × Danfoss, Group 23).
It guides the operator through **T01 Normal superheat**, **T02 High superheat** and
**T03 Defrost**, gives a **PASS / FAIL / ERROR / ABORTED** verdict and saves every run.
Danffy, the mascot, explains each step on the page.

Owner: **Manish** (software workflow). Built from
[Interface Baseline v0.2](docs_Cool-Bench/COOL_BENCH_Interface_Baseline_v0.2_REVIEWED.docx).

## Start

You need **Node.js 22+** and **Python 3.11+**.

```powershell
npm ci        # first time only
npm start
```

Open **http://127.0.0.1:8765**. Stop with `Ctrl+C`.

## Use

1. Type your name. Leave **Data source = Mock demonstrator**.
2. Pick a test card, then press **Start**.
3. Follow the instruction box (Danffy explains it too):

| Test | What you do | Expected |
| --- | --- | --- |
| T01 | Keep 3 °C / 3 bar(a) steady for 2 s | PASS |
| T02 | When asked, raise suction temperature to ≥ 6 °C | PASS |
| T03 | When asked, switch **Defrost request** on and keep it on | PASS after ~8 s |

- **Cancel run** → ABORTED. **Communication failure demo** → ERROR.
- Every run is listed in the **Run notebook**; download it as JSON or CSV.
  Files are stored in `data\runs\`.

Mock values are synthetic, so a mock PASS only proves the workflow, not the controller.

## Going live

Live mode stays locked until three things exist:

1. **Controller connection:** Marks, see [adapter/README_MARKS.md](adapter/README_MARKS.md).
2. **Approved limits:** copy [config/acceptance.example.json](config/acceptance.example.json)
   to `config\acceptance.local.json`, enter the approved refrigerant table and
   tolerances, and fill in `approval` (name and date).
3. **Hardware approved for power-up** (open points A1-A4 in the baseline).

Ask teammates to fill in the data request form (`COOL_BENCH_Data_Request_Manish.docx`, kept outside the repo).

**Alsmart Design:** Gustavo and JP use it for the controller calculations and
states, with Sandra coordinating integration. Marks uses the exposed variables
and Service Tool to check his adapter. You do not need Design to run this app.
Mock mode runs without it. Live mode reads the controller through Marks's adapter.

## Check

```powershell
npm test; npm run test:python; npm run build
```

## Files

| Path | What |
| --- | --- |
| `src/workflow.ts` | T01/T02/T03 state machine and checks |
| `src/main.ts`, `src/style.css` | Operator page and Danffy guide |
| `src/contract.ts` | Shared variable names and config |
| `server/app.py` | Local service: saves runs, receives telemetry |
| `adapter/` | Marks's controller adapter |
