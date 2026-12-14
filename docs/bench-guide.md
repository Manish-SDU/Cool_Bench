# Bench quick start

1. Install Python 3.11+. [Download](https://github.com/Manish-SDU/Cool_Bench/releases/latest)
   and extract the Windows ZIP. Repository access is required.
2. Open `COOL-BENCH.cmd`, choose **1** and keep the window open.
3. In a second menu, choose **2** once to install adapter dependencies
   (internet required), then **3** to enter the controller IP.
4. Select **Live controller**. Compare its readings with Alsmart.
5. Copy `config\acceptance.example.json` to `config\acceptance.local.json`.
   Set the verified controller version and genuine setup approval.
   Reload/reconnect. Preview works before approval; live tests stay locked.

## Terminal updates, but the app says tests are locked

The lock is **setup approval**, not proof of a connection failure.
Open **http://127.0.0.1:8765** on the same PC, select **Live controller**
and check **Controller readings**, even while Start is locked.

- `[LIVE_VALID]` proves the adapter read the controller, not delivery to the app.
- `[SERVICE_RECEIVED]` confirms the local service accepted a sample.
- **Live data reached this browser** confirms browser delivery. Compare one
  safe changing input with Alsmart; check heartbeat and `APP_VERSION`.
- No fresh readings: keep menu **1** and **3** open and send any publishing error.
- The Alsmart **BASIC TEMPLATE APP / VER 7.08** screen alone does not establish
  the loaded project revision. Confirm the reported `APP_VERSION` and loaded
  project/revision with Marks; do not approve the setup from that screen.

FAULT with valid sensors and the fault request off supports the latch check.
INIT after a reset request is not yet a passed reset test: observe NORMAL,
valid sensors and no alarm continuously for the required recovery interval.

The adapter only reads. Use physical controls for inputs and reset.
Defaults: unit 255, address offset -1, big word order, bar(a).
See [adapter commands and mapping](../adapter/README_MARKS.md) before changing them.
Stop each terminal with `Ctrl+C`. Do not expose port 8765 to the internet.

## Who does what

- **Marks:** check the running controller version and compare Alsmart,
  adapter and app readings. Send the version and a matching screenshot.
- **JP / setup owner:** approve the actual setup and safe test procedure.
- **Matúš / test team:** run the tests and save the real results.
- **Manish:** maintain the app and help with app/configuration errors.

## Tests

Start at -4 C and 2.25 bar(a), requests off and valid sensors.
Follow the app prompts and the [full criteria](acceptance-criteria.md).

| Test | What to do |
| --- | --- |
| T01 | Hold the baseline steady. |
| T02 | Change suction to +1 C, within 0.5 C. Keep pressure steady. |
| T03 | Trigger defrost once; observe entry, 35 +/- 2 s duration and recovery. |
| F01 | Apply fault, remove it and observe FAULT still latched. Physically reset, then press **I performed manual reset**. |

Export JSON and samples CSV after each run. Include the version and physical
observations. Mock results are not physical test results.

## Saved results

- Local app: `data\runs\results.sqlite3`. Stop the app before backing up `data\runs`.
- Online demo: this browser only. Export before clearing browser data.
- **NOT SAVED:** keep the page open, download JSON, fix storage and retry saving.
- Port busy: use the existing app or stop its own terminal.
