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
