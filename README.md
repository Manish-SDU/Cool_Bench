# COOL-BENCH

[Open demo](https://manish-sdu.github.io/Cool_Bench/) ·
[Download Windows app](https://github.com/Manish-SDU/Cool_Bench/releases/latest)

## Download and use

1. Install **Python 3.11+**. No Node.js or GitHub account is needed for the ZIP.
2. Open **Download Windows app**. Under **Assets**, download
   **COOL-BENCH-Windows.zip** and extract it. Stop any older COOL-BENCH terminals.
3. Open `COOL-BENCH.cmd`:
   - **1:** mock practice, no controller needed.
   - **4:** app + controller adapter together. First-time setup needs internet.
     Enter the controller IP, or press Enter for the simulator on this PC.
4. Enter your name, select **T01, T02, T03 or F01**, and press **Start**.
   Option 4 selects Live controller automatically. Wait for fresh readings.
5. Follow the prompts. Export **JSON and samples CSV** for the test team.
   Keep the terminal open; `Ctrl+C` stops the app and its adapter.

**No approval file is needed to run tests.** Built-in JP V1 rules and Markel's
R513A reference are included. The reported controller version is recorded at
Start and checked throughout the run. Results are not physical acceptance.
The controller connection is read-only.

The online demo is mock only; its notebook stays in your browser.
For **Condenser Fan Control**, use option **4** with the four-input Alsmart
project, then open **Fan**. [Readings and T11–T17 checks](docs/fan-project.md).

## Where things are

| Location | Purpose |
| --- | --- |
| [src](src), [public](public) | App, test logic and images |
| [server](server) | Local service and saved results |
| [adapter](adapter/README_MARKS.md) | Controller connection and mapping |
| [config](config/acceptance.example.json) | Optional custom limits/version; not required |
| [docs](docs/bench-guide.md) | Troubleshooting and [test rules](docs/acceptance-criteria.md) |
| [R513A table](R513A_PT_table.pdf) | Pressure/temperature reference, bar(a) |
| `data\runs\results.sqlite3` | Local results; not uploaded |

## Source development

Node.js 22.12+ and Python 3.11+: `npm ci`, then `npm start`.
Build: `npm run build` or `npm run build:demo`.
Tests: `npm test` and `npm run test:python`.
Keep port 8765 local; do not expose it to the internet.
