# COOL-BENCH

[Open demo](https://manish-sdu.github.io/Cool_Bench/) ·
[Download Windows app](https://github.com/Manish-SDU/Cool_Bench/releases/latest)
(team access).

## Use on Windows

Install **Python 3.11+**, download and extract the ZIP, then open
`COOL-BENCH.cmd`:

- **1:** Start the app at <http://127.0.0.1:8765>.
- **2:** Set up the adapter once.
- **3:** Start the adapter in a second window; enter the controller IP.

Choose a test and follow the instructions. Stop with `Ctrl+C`.
Live tests need approved local settings. The online demo is mock only;
its results stay in your browser. Export JSON/CSV to share results.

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
