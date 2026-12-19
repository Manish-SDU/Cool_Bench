# COOL-BENCH

Guided, read-only testing for an Alsmart refrigeration controller, with a
separate condenser fan monitoring page.

[Try the mock demo](https://manish-sdu.github.io/Cool_Bench/) ·
[Download the Windows app](https://github.com/Manish-SDU/Cool_Bench/releases/latest) ·
[Bench guide](docs/bench-guide.md)

![Controller Tests page in mock practice mode](docs/screenshots/controller-tests.png)

## What it does

- Guides **T01 normal superheat**, **T02 high superheat**, **T03 defrost** and
  **F01 fault and manual reset** tests.
- Reads controller values over Modbus TCP and compares superheat against an
  independent R513A pressure-temperature reference.
- Shows test checks and reasons, saves controller runs locally, and exports
  results as JSON and samples as CSV.
- Displays condenser pressure, temperatures, subcooling and fan command on a
  separate page, with proposed T11–T17 checks and a command-driven virtual fan.
- Provides mock controls and problem simulations for practice without hardware.

Alsmart performs the control logic and operational calculations. COOL-BENCH
only reads and checks reported values; it does not operate the valve or fan.
Reported commands do not prove physical actuator movement. Test results are
diagnostic evidence, not physical acceptance.

## Get started

### Try the demo

Open the [online demo](https://manish-sdu.github.io/Cool_Bench/) to practise
without installing anything. It uses mock data only; its notebook is stored in
your browser.

### Connect a controller

1. Install **Python 3.11 or newer**. The Windows ZIP does not require Node.js
   or a GitHub account.
2. Download **COOL-BENCH-Windows.zip** from the
   [latest release](https://github.com/Manish-SDU/Cool_Bench/releases/latest)
   and extract it. Stop any older COOL-BENCH terminals first.
3. Open `COOL-BENCH.cmd` and choose **4** to start the app and read-only
   adapter together. First-time adapter setup requires internet access.
4. Enter the controller IP address, or press Enter for a simulator on this PC.
   The browser opens in **Live controller** mode. Keep the terminal open.
5. Wait for fresh readings, enter your name, select a test and follow the
   prompts. Export the results for review. `Ctrl+C` stops the app and adapter.

Choose **1** instead for local mock practice. Before starting a controller test,
set the bench to the prompted baseline and allow the readings to settle. No
approval file is needed to run diagnostic tests. The reported controller version
is captured at Start and checked throughout the run.

See the [bench guide](docs/bench-guide.md) for troubleshooting and the
[test criteria](docs/acceptance-criteria.md) for procedures and limits.

## Condenser Fan Control

![Condenser Fan Control page with mock reference values](docs/screenshots/condenser-fan.png)

In the Windows app, use option **4** with the four-input Alsmart project and
open **Condenser Fan Control**. The fan illustration follows the reported fan
command, not a measured rotational speed. Missing or invalid live measurements
remain unavailable; mock values are never substituted.

The [fan guide](docs/fan-project.md) explains the readings, reference cases,
proposed T11–T17 checks and JSON exports. Physical calibration, timing and
acceptance limits still require bench verification.

## Project structure

| Location | Purpose |
| --- | --- |
| [src](src) | Browser interface, test workflows and validation logic |
| [server](server) | Local service and controller-run storage |
| [adapter](adapter/README_MARKS.md) | Read-only Modbus connection and register map |
| [config](config/acceptance.example.json) | Optional custom criteria and controller version |
| [docs](docs/bench-guide.md) | Bench instructions, test criteria and fan checks |
| [tests](tests) | Frontend, adapter and service tests |
| [R513A reference](R513A_PT_table.pdf) | Pressure-temperature table in bar(a) |

Controller results are stored locally in `data\runs\results.sqlite3`; they are
not uploaded. Keep the local service on the computer and do not expose port
8765 to the internet.

## Software contributors

| Contributor | Contribution |
| --- | --- |
| **[Manish](https://github.com/Manish-SDU)** | Integrated the workbench, live workflows and condenser diagnostics; prepared the launcher, demo, documentation and releases. |
| **[Marks](https://github.com/Ktoto198)** | Developed the Modbus reader, register mapping, decoding and freshness checks; tested changing simulator readings. |
| **[Matúš](https://github.com/Matthew170304)** | Implemented validation and test-progress services in the interface, improved verdict handling and added regression tests. |

## Development

Requirements: **Node.js 22.12+** and **Python 3.11+**.

```powershell
npm ci
npm start
```

Build and test:

```powershell
npm run build
npm run build:demo
npm test
npm run test:python
```
