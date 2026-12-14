# Public demo and physical bench

## Anyone can try the app

Open **<https://manish-sdu.github.io/Cool_Bench/>**. No installation or GitHub
account is needed. Use a nickname, choose a test and follow the virtual controls.

This is **mock practice only**: it cannot contact Alsmart, approve hardware or
collect real acceptance evidence. The notebook belongs to that browser/profile
on that device, not to a shared team database. Export JSON/CSV to share results.
Private/incognito windows may erase data when closed. Browser storage is
limited; download completed practice runs and delete old mock runs before it
fills. If storage is blocked/full, the app reports **NOT SAVED** instead of
pretending the evidence was recorded. Do not enter sensitive information.

## Physical testers: Windows PC connected to the bench

1. Install **Python 3.11 or newer** with the Windows Python launcher. Node.js is
   **not required for the prebuilt package**.
2. With a GitHub account that has access to the private repository, download
   `COOL-BENCH-Windows.zip` from the [latest bench release](https://github.com/Manish-SDU/Cool_Bench/releases/latest).
   Ask Manish for repository access if needed. Extract the **whole ZIP** to a
   writable local folder; do not run it inside the ZIP or an old bench folder.
3. Double-click `COOL-BENCH.cmd`, choose **1**, and keep its terminal open.
   The browser opens <http://127.0.0.1:8765>. First do a mock T01 and confirm
   that its result appears in the notebook after refreshing the page.
4. For real readings, open a second `COOL-BENCH.cmd`. Choose **2** once to
   create an isolated adapter environment and install its requirements
   (internet required). Reopen the menu, choose **3**, and enter the controller
   IP address confirmed by Marks. Leave both terminals running. Start the app
   before the adapter. Stop each with `Ctrl+C`.
5. Select **Live controller**. Check freshness, heartbeat, version, units,
   states, alarms, requests and sensor validity with Marks. The adapter only
   **reads** the controller; inputs/reset remain physical operator actions.
   Its defaults (unit 255, address offset -1, big word order, bar(a)) must be
   verified. For non-default mappings/ports use the
   [adapter CLI guide](../adapter/README_MARKS.md), not guessed settings.
6. Copy `config\acceptance.example.json` to `config\acceptance.local.json`.
   Keep Markel's supplied R513A **bar(a)** reference; set the actual verified
   controller build and obtain genuine setup/hardware approval. Do not invent
   sign-off to unlock the app. Reload/reconnect after editing. Viewing live
   readings is possible before approval; starting live tests remains locked.

If running from source instead, install Node.js 22.12+, run `npm ci` and
`npm run build`, then use the same menu. No administrator rights, PowerShell
execution-policy changes, public port forwarding or cloud PLC access are needed.
After the initial download/setup, the local app and adapter do not require
internet access.

## Test-day handoff

- **Marks:** verify the controller build, register mapping, signals, network
  and adapter readings against the deployed controller.
- **JP / setup owner:** approve the actual setup and safe operating procedure.
  Approval of the reference/reset method alone is not hardware sign-off.
- **Matúš / physical test team:** prepare and perform the four tests using the
  approved [V1.0 criteria](../report/acceptance_criteria_v1.md), capture real
  results/development evidence and append them to the report.
- **Manish:** provide the app/package and help with configuration or app errors.

Start at -4 °C suction and 2.25 bar(a), requests off and valid sensors.
Follow the app's instructions rather than moving controls early:

| Test | Physical operator action |
| --- | --- |
| T01 | Hold the baseline steady. |
| T02 | When prompted, raise suction by +1 ± 0.5 °C while keeping pressure steady. |
| T03 | When prompted, trigger one defrost request; observe entry, 35 ± 2 s duration and recovery. No power-down/T3 sensor-value assertion is required. |
| F01 | Apply fault, remove its cause and **observe FAULT still latched before reset**. Then physically reset and press **I performed manual reset** in the app. NORMAL, valid sensors, no alarm and current regulation must recover for 5 s. |

Export each real run's **JSON and samples CSV**. Include controller version,
setup approval, date/operator, relevant physical observations and any deviations
in the team handoff/report. A reported command is not independent proof of
physical valve movement. A mock PASS is never a physical PASS.

## Evidence and troubleshooting

- Real runs/configuration remain on the bench PC. Back up `data\runs` and
  `config\acceptance.local.json` securely; stop the app before copying SQLite
  files. Exported JSON contains the captured criteria, events and readings.
- Refreshing does not turn an interrupted run into a PASS. Close it through
  **Close interrupted run** if needed, then repeat the test.
- `NOT SAVED`: keep the page open, download the backup, fix disk/browser storage
  and retry saving. Do not present unsaved results as recorded evidence.
- Port occupied: use the already running app or stop **its own** terminal.
  Do not terminate unrelated processes or expose the service on `0.0.0.0`.
- Missing Python/build/dependency: read the terminal error. Use the complete
  extracted release and menu option 2 for adapter dependencies.
- Downloads, the public demo and local SQLite notebooks are separate.
  Neither the website nor another tester's PC automatically receives bench data.
