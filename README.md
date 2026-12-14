# COOL-BENCH

[Open demo](https://manish-sdu.github.io/Cool_Bench/) ·
[Download Windows app](https://github.com/Manish-SDU/Cool_Bench/releases/latest)
(team access).

## Mechatronics team: download and test

1. Install **Python 3.11+**. No Node.js needed for the download.
2. Open **Download Windows app** above and sign in to GitHub. Under **Assets**,
   download **COOL-BENCH-Windows.zip** and extract it. Ask Manish for repository
   access if the page is unavailable.
3. Open `COOL-BENCH.cmd`, choose **1**, and keep the window open.
   The app opens at <http://127.0.0.1:8765>.
4. First try **Mock practice**: enter your name, select **T01**, press **Start**
   and follow the instructions. Refresh afterwards to check the result was saved.
5. For the real bench, open a second `COOL-BENCH.cmd`: choose **2** once for
   adapter setup (internet required), then **3** and enter the controller IP
   confirmed by Marks. Select **Live controller**. Live tests need approved
   local settings; follow the [bench setup steps](docs/bench-guide.md).
6. Run **T01, T02, T03 and F01** as prompted. Export **JSON and samples CSV**
   and send them to Matúš/the test team. Stop both terminals with `Ctrl+C`.

The online demo is mock only; its results stay in your browser.

**Fan project:** select **Fan project** in the app for the four-potentiometer
and animated fan preview. [What works and what JP still needs to provide](docs/fan-project.md).

## Run from source

Requires Node.js 22.12+ and Python 3.11+.

```powershell
npm ci
npm start
```

## Where things are

| Location | Purpose |
| --- | --- |
| [src](src), [public](public) | App, test logic and images |
| [server](server) | Local service and saved results |
| [adapter](adapter/README_MARKS.md) | Controller connection, commands and mapping |
| [config](config/acceptance.example.json) | Copy to `acceptance.local.json`; enter verified version and real approval |
| [docs](docs/bench-guide.md) | Bench steps and [test rules](docs/acceptance-criteria.md) |
| [R513A table](R513A_PT_table.pdf) | Pressure/temperature reference, using bar(a) |
| [tests](tests) | Run `npm test` and `npm run test:python` |
| `data\runs\results.sqlite3` | Local results; not uploaded |
| `dist` / `dist-demo` | Generated bench / website builds |

Build: `npm run build` or `npm run build:demo`.
Keep the controller connection local, not exposed to the internet.
