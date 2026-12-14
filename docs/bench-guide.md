# Bench quick start

1. Install Python 3.11+, [download](https://github.com/Manish-SDU/Cool_Bench/releases/latest)
   and extract the Windows ZIP. Stop older COOL-BENCH terminals first.
2. Open `COOL-BENCH.cmd`, choose **4** and keep that window open.
   Dependencies are installed automatically if missing; first-time setup needs internet.
3. Enter the controller IP, or press Enter for the simulator on this PC.
4. The local browser opens in **Live controller**. Wait for fresh readings,
   enter your name, choose a test and press **Start**.

No approval file or manual configuration is required. All four V1 workflows
are available with fresh controller data. Built-in JP V1 criteria and Markel's
bar(a) R513A table are included. The reported `APP_VERSION` is captured at Start
and must stay unchanged. `config\acceptance.local.json` is optional: if supplied,
its limits and expected version are used and must be valid; approval may be null.

Runs with controller simulation enabled are labelled **controller simulator**.
All runs remain **not physical acceptance**, even when PASS. The test team owns
bench verification and formal sign-off; missing, stale or invalid telemetry
still produces an error, never a fabricated pass.

## Connection problems

- `[LIVE_VALID]`: the adapter read the controller.
- `[SERVICE_RECEIVED]`: the local service accepted a sample.
- **Live data reached this browser**: browser delivery is confirmed.
  Compare one safe input change with Alsmart; check heartbeat and `APP_VERSION`.
- No fresh data: check controller/simulator availability and the IP address.
  Check terminal errors. The service defaults to <http://127.0.0.1:8765>.
- Port busy: stop the older COOL-BENCH terminal before starting the new ZIP.
  Never close unrelated processes.

Options **1** (app), **2** (adapter setup) and **3** (adapter in another window)
remain available for advanced use. Default Modbus settings: port 502, unit 255,
address offset -1, big word order. See [adapter settings](../adapter/README_MARKS.md).
The adapter never writes. Use the controller or bench controls for inputs/reset.
`Ctrl+C` in the combined window stops both app and adapter. Do not expose port 8765.

## Tests and responsibilities

Start at -4 C and 2.25 bar(a), requests off and valid sensors.
Follow the app prompts and the [full criteria](acceptance-criteria.md).

| Test | What to do |
| --- | --- |
| T01 | Hold the baseline steady. |
| T02 | Change suction to +1 C, within 0.5 C. Keep pressure steady. |
| T03 | Trigger defrost once; observe entry, 35 +/- 2 s duration and recovery. |
| F01 | Apply fault, remove it and observe FAULT still latched. Physically reset, then press **I performed manual reset**. |

- **Marks:** verify controller mapping/build and compare Alsmart, adapter and app.
- **JP:** prepare/verify the physical bench and safe test procedure; implement fan variables and provide their Modbus mapping and remaining validation details.
- **Matus / test team:** run integrated tests, export JSON/CSV and review real results.
- **Manish:** software maintenance; no individual permission is needed to use it.

## Saved results

- Local app: `data\runs\results.sqlite3`. Stop the app before backing up `data\runs`.
- Online demo: browser only. Export before clearing browser data.
- **NOT SAVED:** keep the page open, download JSON, fix storage and retry saving.
