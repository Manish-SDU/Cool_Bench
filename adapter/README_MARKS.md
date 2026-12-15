# Controller connection

Open `COOL-BENCH.cmd` and choose **4** to start the app and read-only adapter
together. Setup is automatic if dependencies are missing. Enter the controller
IP, or press Enter for the simulator on this PC. Live controller is selected
automatically. Enter your name and start a test when fresh data arrives.
No approval file is required.

For separate terminals, choose **1** for the app, **2** once for adapter setup,
then **3** in another menu.

For custom settings, replace `CONTROLLER_IP` below:

```powershell
.\.venv\Scripts\python.exe adapter\marks_adapter.py --host CONTROLLER_IP --port 502 --unit-id 255 --address-offset -1 --word-order big
```

Select **Live controller** in the local app, not the online demo.
Defaults are bar(a), 250 ms polling and a 1-second freshness limit.
No controller writes are made.

## Two checks before testing

1. **Running build:** send the version shown in Alsmart and identify the loaded
   project/revision. Compare it with the adapter/app version.
   This checks that we are testing the intended program, not an older download.
2. **Connection:** run the app and adapter, change one safe input in Alsmart or
   on the bench, and check that the same value changes in both the adapter and
   app. Compare state, alarms and sensor validity too. Send a matching screenshot.
   This checks the whole controller -> adapter -> app path, not just the adapter.

This is not a request for new controller code. Build/mapping verification
remains the team's responsibility, but does not require software permission.
Without custom configuration, the observed app version is captured at Start
and must remain unchanged. Formal physical acceptance is separate from all runs.

The terminal now prints `APP_VERSION`. `[LIVE_VALID]` means the controller
was read; `[SERVICE_RECEIVED]` means the local service accepted telemetry
(logged on first delivery and recovery). Neither alone proves browser delivery.
In **Live controller**, check **Live data reached this browser** under
**Controller readings** and compare a safe input change. Tests are open with
fresh data; no approval lock remains. See the [troubleshooting steps](../docs/bench-guide.md).

## Register map

The [updated Word mapping](maps/Variable%20mapping.docx) supplies the addresses.
The table below describes the **current decoder**; confirm types/units against
the running controller. Addresses are documented 1-based holding registers.
One 32-bit value uses two consecutive 16-bit registers.

| Field | Address | Current decoding |
| --- | --- | --- |
| APP_VERSION | 5003-5007 | Major/minor/patch: 16-bit each; build: 32-bit |
| TEST_VALUE | 7287 | 1234 sentinel |
| STATE | 7288 | 0 INIT, 1 NORMAL, 2 DEFROST, 3 FAULT |
| HEARTBEAT | 7289 | Advancing 16-bit counter |
| T_SUCTION | 7291-7292 | float32, C |
| P_EVAP | 7293-7294 | float32, bar(a) |
| T_SAT | 7295-7296 | float32, C |
| SH | 7297-7298 | float32, K |
| VALVE_CMD | 7299 | 16-bit, 0-100% |
| ALARM_ACTIVE | 7300 | Boolean |
| DEFROST_ACTIVE | 7301 | Boolean; called DEFROST in Word |
| SENSOR_VALID | 7302 | Boolean |
| SMV_POS | 7303-7304 | float32, reported %, not measured feedback |
| SMV_ENABLED / SMV_CONFIG_ERROR | 7305 / 7306 | Booleans |
| PHYSICAL_SENSOR_VALID / SIMULATION_MODE | 7307 / 7308 | Booleans |
| DEFROST_REQUEST / FAULT_REQUEST / RESET_REQUEST | 7310 / 7311 / 7312 | Booleans |
| CondPress / LiquidTemp | 7313–7314 / 7315–7316 | REAL bar(a) / C |
| CondSatTemp / Subcooling | 7317–7318 / 7319–7320 | REAL C / K |
| FanCmd | 7321 | UINT 0–100% |
| FanActive / ExpSensorValid / SubcoolValid | 7322 / 7323 / 7324 | Booleans |

The expansion matches the supplied MB_Default.mdf holding addresses. FC03
reads 12 words starting at wire address 7312 (default offset -1). Use
`python adapter\marks_adapter.py --host CONTROLLER_IP --mapped-blocks` to
compare raw words and decoded `FAN` against Alsmart without publishing.
An illegal-address response for this block or a decoding error reports
`FAN_ERROR` without substituting mock readings or disabling the original map.
Other transport failures still invalidate the sample. See [fan checks](../docs/fan-project.md).

**Two Word descriptions need confirmation:**

- `VALVE_CMD` is labelled 32-bit at 7299, but that would also use alarm register
  7300. The adapter currently reads it as 16-bit. Confirm the width; do not
  change the decoder based on the conflicting description.
- `APP_VERSION` is labelled 32-bit at 5003. The adapter currently decodes
  5003-5007 as the version parts above. Confirm the complete layout.

F01 does not need the short reset pulse to be captured. Observe FAULT after
removing the fault, then reset physically and confirm it in the app.
