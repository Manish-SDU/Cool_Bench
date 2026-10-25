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

1. Type your name. Leave **Data source = Mock practice**.
2. Pick a test card, then press **Start**.
3. Follow the instruction box (Danffy explains it too):

A soft coral marker shows what to adjust; the note beside it gives the target.
Use **Find slider** or **Find switch** to jump to the control. Sliders also support
arrow keys. Click a value to type an exact number. Enter or clicking away applies
it to the slider; Escape restores the applied value. Invalid entries show the
allowed range or precision and do not change the applied input.
In **Mock practice**, sliders change simulated readings only; they never control
real equipment. The defrost switch appears only for T03. Keep it off until T03
prompts you to turn it on, then leave it on until the test ends. Optional practice
error controls deliberately stop or fail a run; leave them off for normal tests.
**Reset all practice controls** restores the default slider values and turns all
switches off.
Optional practice problems open a card beside the workbench on wide screens and
below the controls on smaller screens. Switch a problem off when finished, then
use the card's close button to dismiss it. On desktop, drag the dividers between
workbench panels to resize them within their minimum widths. The slim red resize
handles stay visible; use the arrow keys, Home, or End
to resize with a keyboard. Danffy's instruction bubble adapts to its panel width.
Green **Observing** means hold the inputs steady.
Danffy holds the instrument for the step. Errors give a recovery action, with
technical details kept below. **Help** explains unfamiliar terms.
The optional **Technical test limits** section in Help contains the demonstration
criteria and controller setup details; these are reference information, not approved
acceptance limits.
The selected test card expands gently on larger screens. Danffy provides concise
status guidance; navigation buttons appear only when they help locate a control.
Service errors include a small repair pose and a plain-language next step.
Danffy's original arm and glove stay intact; his board shows the instrument for
the step. His gauge needle responds on hover and checklist ticks appear on a pass.
Motion respects your system's reduced-motion setting.

| Test | What you do | Expected |
| --- | --- | --- |
| T01 | Keep 3 °C / 3 bar(a) steady for 2 s | PASS |
| T02 | When asked, raise suction temperature to ≥ 6 °C | PASS |
| T03 | When asked, switch **Defrost request** on and keep it on | PASS after ~8 s |

- **Cancel run** → ABORTED. **Communication failure demo** → ERROR.
- Every run is listed in the **Run notebook**; download it as JSON or CSV.
  Files are stored in `data\runs\`.
- Search the notebook or filter by source. **Export** backs up the visible runs as JSON.
- **Delete** removes one completed mock run. **Clear mock runs** removes all completed
  mock runs, even those outside the current filter. Both ask for confirmation and
  offer a backup download. **Live and running evidence cannot be deleted.**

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

`src/` is the editable TypeScript source. `dist/` is the generated page served by
Python. Both are needed when running the app, but only the source belongs in Git.
`npm start` rebuilds `dist/` automatically. `public/` contains the local images
copied into each build. The imported design folder is no longer needed.

Danfoss wordmark: [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Danfoss-Logo.svg).
Danfoss branding and Danffy belong to their respective owners.

Interaction references: [Adam Argyle's CodePen hover study](https://codepen.io/argyleink/pen/poEjvpd),
[IBM Carbon notifications](https://carbondesignsystem.com/patterns/notification-pattern/) and
[W3C slider guidance](https://www.w3.org/WAI/ARIA/apg/patterns/slider/).
Additional CodePen studies: [Temani Afif's custom slider](https://codepen.io/t_afif/pen/01a150b9-e78d-71ee-9dea-3adfe3e18538)
and [A Home for Your Next Detour](https://codepen.io/grauconejo13/pen/01a15aba-3c86-7165-9767-0b10cafb2592),
discovered on the trending page. Used for interaction ideas, not as imported code.
The expanding panels and reactive status character also draw inspiration from
[ARCO Accordion](https://codepen.io/emanuelbento/pen/ByWYrNm) and
[EWW reaction study](https://codepen.io/grauconejo13/pen/01a12cb7-d9d1-7798-b521-2cec8d2c85c4).
The interface code and instrument illustrations are original; no demo dependencies are included.
