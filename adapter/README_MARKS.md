# Hi Marks 👋 Your part: controller to PC

Hey Marks, Manish here. The workflow UI (T01/T02/T03/F01, verdicts, evidence) is done
and runs on mock data. The adapter now has a read-only live path for JP's
candidate register map. The map and its semantics still need confirmation
against the Alsmart Service Tool; approved criteria and electrical/hardware
sign-off are also required before live acceptance tests (baseline v0.2, section 11,
open point **A11**).

## Current integration (14 December)

The app now includes the `5fc5bf6` request-register update and JP's V1.0
numerical validation rules. Earlier observations below are retained as
history, not unresolved software implementation blockers.

- 7301 is **DEFROST_ACTIVE**, not the request. Request registers are
  7310/7311/7312 (defrost/fault/reset).
- Live output includes all three requests and heartbeat 7289. Fault request
  comes from its own register, never from state or alarm.
- Live reads and browser polling use 250 ms. A failed/invalid read, a read
  taking over one second or heartbeat unchanged for over one second stops
  validation with ERROR. Rollover is valid. Diagnostic probes retain their
  separate 3-second timeout and cannot yield an acceptance verdict.
- A latched defrost request may remain true during NORMAL recovery. The app
  checks the separate active flag.
- F01 first observes fault input, then removal while FAULT and alarm remain
  latched. Perform manual reset, release it and select **I performed manual
  reset**. Five continuous seconds of valid NORMAL regulation are required.
  Confirmation is operator evidence, not proof of sampling the short pulse.
- Preview is available without approval; live tests remain locked until the
  verified version, approved reference table and approval are configured.
  The supplied Markel R513A table is now configured; real-controller acceptance
  and setup approval remain pending.

At 16:52 on December 14, JP explicitly approved operator-confirmed reset and
confirmed that no additional Alsmart reset changes are needed now. The
pre-reset FAULT latch check remains mandatory. JP also confirmed that Markel's
prepared R513A table can be used. The subsequently supplied
[R513A_PT_table.pdf](../R513A_PT_table.pdf) is now included and its 26 bar(a)
points are configured with linear interpolation. This closes the reset-design question,
not the real-controller validation.

The checked-in MDF below predates the new request registers. The additional
addresses come from Marks's December 14 branch; obtain the matching exported
MDF from the team rather than treating the older file as the current map.

## Controller project status

The controller is a Danfoss AS-CX06 Pro+ running project
`COOL_BENCH_DEV_V01`. Marks reports JP's updated PLC project runs in the Alsmart
simulator; the exact deployed application version and build ID still need
confirmation.

## JP's simulator inputs (11 December)

For simulator testing, JP identified these inputs:

| Input | Value or purpose |
| --- | --- |
| `CB_SIM_MODE` | `TRUE` to use simulation inputs |
| `CB_SIM_SUCTION_TEMP` | `-4.0` °C for the baseline or `+1.0` °C for the high-SH challenge |
| `CB_SIM_EVAP_PRESSURE` | `2.25` bar(a) |
| `CB_SIM_DEFROST` | `TRUE` to request defrost |
| `CB_SIM_FAULT` | `TRUE` to simulate a sensor fault |

JP says to keep simulator `S01` OFF when rebuilding and downloading the
application, then turn it ON again afterwards. `CB_STATE` and `CB_GO_*` are
outputs of the PLC logic: observe them, but do not change them to force a
state. The PC adapter remains read-only and does not write these inputs.

On 12 December Marks reported that simulator values can be changed while it is
running and that the adapter detects live changes, but a fault prevented
complete checks. On 13 December he reported that JP found `sim_sensor_valid`
was off and kept Alsmart in fault. After turning it on, Marks reported that
JP's requested tests worked and the adapter read them successfully. The
specific tests, values, runtime procedure and signal semantics still need to
be recorded. Do not assume that changing a global initial value changes a
running PLC.

Compare simultaneous PLC and adapter
readings for the baseline, the +1 °C challenge, defrost and the sensor fault.
Record the application build, inputs, state transitions, request, alarm,
sensor-validity flags, temperatures, pressure, saturation and superheat, with
timestamps and any unavailable fields. The earlier team-reported baseline
snapshot had sensor-valid FALSE; it is not an accepted run. Confirm how
simulation mode affects both validity flags and whether the simulated fault is
represented by the separately required `FAULT_REQUEST` signal; do not infer one
signal from another. A missing or invalid required sensor is a data-quality
ERROR in the current workflow, not evidence that the controller passed.

Marks's `5513c29` adds console readings to his adapter branch. The main branch
also displays the published sample values. The adapter's live reader maps
`FAULT_REQUEST` from its own register, never from `STATE == FAULT`; the map and
other signal meanings still need confirmation. Use `--mapped-blocks --repeat`
for read-only candidate diagnostics. It does not publish to the app. The live
path publishes `DISCONNECTED` on a failed or stale read, and a disconnected log
reports no readings rather than presenting the contract's placeholder state as
a real controller value.

Ask Marks for the test cases, simultaneous Alsmart and adapter readings, and
the application build. In particular, confirm whether the tests included
defrost request, state transitions and recovery, and record timestamps and
signal availability. Confirm the distinct fault input and its mapping against
the PLC before treating the main-branch live publisher as accepted or changing
validation.

## Marks's simulator snapshots (13 December)

Marks reported the following decoded adapter snapshots for application version
`7.8.0.0`. These are team-reported simulator observations, not a physical
acceptance run or proof that every signal was continuously available.

| Reported phase | State | `defrost` | Other decoded values |
| --- | --- | --- | --- |
| Normal | 1 | false | `t_suction` -4.0, `p_evap` 2.25, `t_sat` -9.84464168548584, `sh` 5.84464168548584, `valve` 0.0 |
| Defrost | 2 | true | The same temperature, pressure, saturation, superheat and valve values |
| After automatic return | 1 | false | The same temperature, pressure, saturation, superheat and valve values |

All three snapshots report `alarm=false`, `fault=false`, `sensor_ok=true`,
`smv_pos=0.0`, `smv_enabled=true`, `smv_config_error=false`,
`physical_sensor_valid=false` and `simulation_mode=true`. Marks said that a
defrost request remains true after return to NORMAL until reset, although the
returned snapshot shows `defrost=false`. Ask which PLC and Modbus variables
these represent and whether one is a request and the other is a state or
active flag. JP's V1.0 recovery criteria require `DEFROST=false`; confirm the
intended signal and reset semantics before changing T03.

Marks also says the adapter reads fault status rather than requests. The current
app contract requires a separate `FAULT_REQUEST`, and JP's fault-recovery test
requires evidence of fault removal and manual reset. Confirm the actual
signal(s), register addresses and semantics with JP rather than substituting
fault state for a fault request.

Marks reported testing `python adapter/marks_adapter.py` and `--blocks` on the
merged version. At the time of that report, main's `read_controller()` was
deliberately blocked, and its `--blocks` output used a different diagnostic
format. The live reader is now implemented against the candidate map; obtain
the exact commit, command, full output and register map to reconcile the
reported test. Obtain timed traces and heartbeat
values to check defrost duration, recovery and freshness. Confirm pressure
basis and the meaning of the physical sensor validity flag in simulation.

## What you need to do

1. **Pick one read path** that actually works with our controller: Modbus or MQTT
   (whichever the Alsmart Service Tool examples prove). Read only, never write.
2. **Verify the candidate register map below** (addressing, encoding, scaling,
   units and meaning) against the Service Tool. The live reader in
   [marks_adapter.py](marks_adapter.py) implements the candidate map, but that
   is not evidence that the map or controller behavior has been accepted.
3. **Check the mapping** against the Service Tool: the same values should show up
   in both places.
4. Tell me / Sandra the final mapping table so we can put it in the baseline.

## The variables I need

| Name | Unit | Notes |
| --- | --- | --- |
| `T_SUCTION`, `T_SAT` | °C | |
| `P_EVAP` | bar(a) | absolute! convert if the controller gives gauge |
| `SH` | K | superheat |
| `VALVE_CMD` | 0 to 100 % | the valve *command* |
| `STATE` | intended code 0/1/2/3 | 0=INIT, 1=NORMAL, 2=DEFROST, 3=FAULT; confirm implementation and map to names |
| `DEFROST_REQUEST` | true/false | Generated by an accepted press; holding the button must not retrigger |
| `FAULT_REQUEST` | true/false | Physical fault-switch input |
| `SENSOR_VALID` | true/false | False when a required sensor fails the controller's validity checks |
| `ALARM_ACTIVE` | true/false | True when a fault alarm is active; confirm agreed reset/latching behavior |
| `APP_VERSION` | text | Deployed application version/build ID; still to be confirmed |
| `SMV_POS` | 0 to 100 % | Controller-reported SMV position, not independent physical feedback |
| `SMV_ENABLED`, `SMV_CONFIG_ERROR` | true/false | SMV status diagnostics |
| `PHYSICAL_SENSOR_VALID` | true/false | Controller-reported physical sensor validity |
| `SIMULATION_MODE` | true/false | Controller-reported simulation status |

Do not treat these intended definitions as implemented or verified. If a
required live value is unavailable, keep live validation blocked rather than
substituting a mock or calculated value.

## Marks's candidate register map (9 November)

These are supplied candidates, not a verified live map. Modbus words are 16 bits;
a 32-bit value takes two words. "32 bits" alone does not establish float versus
integer, signedness, scaling or word order.

| Logical field | Supplied candidates | Still to verify |
| --- | --- | --- |
| `T_SUCTION` | `AI_RegulationTemperature` 41000 or `STVar_RegulationTemperatureValue` 6054 (32 bits) | Actual suction measurement, encoding, scale, °C |
| `P_EVAP` | `AI_SupplyPressure` 41014 or `STVar_SupplyPressureValue` 6056 (32 bits) | Actual evaporating pressure, encoding, units, absolute versus gauge |
| `T_SAT`, `SH` | Gustavo confirms both are displayed in Alsmart; JP will expose the controller variables | Locate/map the actual Alsmart outputs and compare live readings; do not substitute PC-derived values for controller outputs |
| `VALVE_CMD` | `STVar_ValvePositionValue` 6063 or `SMV_ValveOD` 41012 (32 bits) | Confirm which is the command and scale; there is no continuous position sensor. Pointer estimate is not physical feedback |
| `FAULT_REQUEST` | `DI_GeneralAlarm` 41004 (bool) | Candidate only; confirm it is the physical fault-switch input, not an alarm |
| `ALARM_ACTIVE` | Any of 6058–6061 (bool) | Register versus bit encoding, active polarity, OR aggregation |
| `APP_VERSION` | 5001–5006 (six 16-bit words) | Decode/version format and match to JP's deployed application |
| `STATE` | JP's intended codes: INIT=0, NORMAL=1, DEFROST=2, FAULT=3 | Register, width, signedness and decoding still need live confirmation |
| `DEFROST_REQUEST`, `FAULT_REQUEST`, `SENSOR_VALID`, `ALARM_ACTIVE` | JP's intended semantics are listed above | Map each distinct signal and verify polarity, latching/reset behavior and availability |

## Mapping update (10 December)

Commit `5331626` on `origin/marks-adapter` corrects readings based on JP's
comments. Its register decoding is merged as `--mapped-blocks` diagnostics.
Marks reports successful simulator tests after enabling `sim_sensor_valid`.
The detailed mapping and test evidence have not been independently verified.

| Field | Addresses and decoding in the branch | Still to verify |
| --- | --- | --- |
| App version | 5003-5007: major/minor/patch plus 32-bit build | Match the decoded value to JP's deployed app/build ID |
| Sentinel / heartbeat | 7287 should equal 1234; 7289 should advance | Confirm both exist and heartbeat behavior on the deployed controller |
| `STATE` | 7288, 16-bit code | Confirm implemented codes and map to INIT/NORMAL/DEFROST/FAULT |
| `T_SUCTION` | 7291-7292, float32 | Confirm encoding, word order and °C scale |
| `P_EVAP` | 7293-7294, float32; code no longer adds atmospheric pressure | Confirm encoding, units and absolute pressure basis |
| `T_SAT`, `SH` | 7295-7296 and 7297-7298, float32 | Confirm source, word order and availability during DEFROST |
| `VALVE_CMD` | 7299, 16-bit value with scale 1.0 | Confirm this is the command and that the raw scale is 0-100% |
| `ALARM_ACTIVE` | 7300, 16-bit nonzero means active | Confirm polarity and alarm semantics |
| `DEFROST_ACTIVE` | 7301, 16-bit boolean | Distinct from the accepted request at 7310; confirm meaning and polarity |
| `SENSOR_VALID` | 7302, 16-bit nonzero means true | Confirm polarity and which sensors it covers |
| `SMV_POS` | 7303-7304, float32, 0-100% | Confirm encoding, word order, scale and whether this is only a reported estimate |
| `SMV_ENABLED` | 7305, 16-bit boolean | Confirm encoding and polarity |
| `SMV_CONFIG_ERROR` | 7306, 16-bit boolean | Confirm encoding and polarity |
| `PHYSICAL_SENSOR_VALID` | 7307, 16-bit boolean | Confirm encoding, polarity and covered sensors |
| `SIMULATION_MODE` | 7308, 16-bit boolean | Confirm encoding and polarity |
| `DEFROST_REQUEST` | 7310, 16-bit boolean | Confirm this is the accepted request signal |
| `FAULT_REQUEST` | 7311, 16-bit boolean | Confirm this is the physical fault-switch request, not alarm or state |
| `RESET_REQUEST` | 7312, 16-bit boolean | Confirm reset semantics and availability |

The updated supplied map is kept at `adapter/maps/MB_Default.mdf`. The live
reader also reads the new request registers and includes the extra signals in
telemetry. The V1.0 workflow uses the separate request and active semantics
reported on December 14; their real-controller mapping still needs verification.

The live adapter reads documented addresses with a default offset of `-1`,
big-word-order float32 values, and absolute pressure. The offset is configurable
with `--address-offset 0` or `--address-offset -1`. These assumptions need
confirmation against JP's map and
simultaneous Service Tool readings. The branch's committed
`fake_controller_server.py` still serves the older 5001/6050-6076 map, not the
new 7287-7302 layout. I tested the earlier branch's `--blocks` command against
that server; it failed on register 5001. This only invalidates that separate fake
server test; it does not prevent testing against JP's PLC simulator. On
8 December, Marks reported that JP's program from Google Drive runs in Alsmart
and that he is checking whether all outputs are correct. That report has not
yet been independently verified here. Compare every decoded field against
simultaneous PLC/Alsmart values and confirm units, flags, and pressure basis.
Update the fake server and add mapping tests before treating the fake-server
path as evidence. Neither fake-server output nor a mock PASS verifies the
physical controller.

The branch used `STATE="UNKNOWN"` on disconnect, which the service rejected.
The adapter retains the service-compatible disconnected sample. The INIT value
in a disconnected sample is only a contract placeholder, not a controller state
reading.
Do not equate `STATE == FAULT` with the separate physical `FAULT_REQUEST`
input without JP's confirmation.

Confirm TCP host/port, unit ID, function code, zero/one-based address convention,
polling rate and a controller update counter/heartbeat. The raw diagnostic uses
holding registers (function 03); confirm that this applies to each candidate.
The 41000-style addresses must not be silently treated as wire addresses or
converted into 4xxxx offsets without checking the controller documentation.

The current T03 implementation requires fresh `T_SUCTION` and `P_EVAP` during
DEFROST, but does not judge SH calculations or normal-control bands there.
Because JP has not confirmed that `T_SAT` and `SH` remain available during
DEFROST, the app now accepts those two fields as unavailable only in that state;
they remain required and checked in NORMAL baseline and recovery. Confirm their
actual availability against Alsmart before live acceptance. Do not silently
replace controller values with PC calculations, since that would not independently
validate Alsmart's SH calculation.

Marks reported on 21 November that his branch polls registers repeatedly and
detects slow or disconnected reads, and that register reads return values in his
setup. His workflow HTTP requests timed out; the cause is not yet established.
On the same date, a newly created AS-CX06 Pro+ full-template project was built
and downloaded to Alsmart's simulator. Marks's original `--blocks` command
read both blocks at `127.0.0.1:502`, and its publishing loop sent six distinct
samples to an isolated local workflow service. This was the stock template, not
JP's application or the physical controller. The simulator read used Marks's
`-1` address offset; it does not prove that the real controller uses it.
The adapter now has repeatable, read-only block diagnostics and his fake Modbus
server for local checks. The diagnostic float decoding is only a hypothesis.
The live reader applies that candidate map to normalized telemetry, but this
does not prove correct decoding. Missing or invalid values cause the read to
fail and publish `DISCONNECTED`; values are not fabricated to make a sample
appear complete.

T03 follows JP's powered-on proposal: Alsmart stays on, reports
NORMAL → DEFROST → NORMAL, and holds `VALVE_CMD` at exactly 0% during
the 35-second DEFROST interval (30 s active defrost plus 5 s drip-off, both
reported as DEFROST), followed by another 5 s of NORMAL recovery. Continue publishing fresh samples throughout.
Normal SH control/calculations are not judged during DEFROST. JP's intended
contract keeps state, valve command, alarm status, sensor validity, suction
temperature and pressure available; `T_SAT` and `SH` availability still needs
confirmation. Missing or stale required data remains ERROR; do not invent values.
SH and valve must return to their normal bands for the recovery hold.
Every read failure, including during DEFROST, publishes `DISCONNECTED` and
terminates the test as ERROR. There is no expected-blackout suppression.
A PASS checks the reported state and commanded valve value, not physical valve
movement. JP says the bench has a stepper pointer but no continuous physical
position feedback; Angelo's pointer verification is a separate physical test.
Gustavo considers 35 s reasonable for a simulation even though a physical
defrost may take up to 10 minutes. Confirm exact timing and behavior on Alsmart
before approving live T03.

## How to test it

```powershell
npm ci        # first time only
npm start     # starts the workflow at http://127.0.0.1:8765
```

In a second terminal:

```powershell
python adapter\marks_adapter.py --fake   # no pymodbus or controller required
python -m pip install -r adapter\requirements.txt  # needed only for Modbus reads
python adapter\marks_adapter.py --host 192.0.2.1 --unit-id 255 --id
python adapter\marks_adapter.py --host 192.0.2.1 --read-address 6054 --count 2
python adapter\marks_adapter.py --host 192.0.2.1 --read-address 6056 --count 2
python adapter\marks_adapter.py --host 127.0.0.1 --mapped-blocks --repeat
```

`--mapped-blocks` reads JP's candidate blocks with the default `-1`
address offset and big-word-order float decoding. It prints raw registers and
candidate values, checks the sentinel and heartbeat, and never publishes to
the workflow. Pressure, valve and flag values are shown without assumed
conversion or polarity; confirm them against the simulator. The older fake
server below does not implement these blocks.

The live publisher reads the same mapped blocks, including the distinct request
registers at 7310 (`DEFROST_REQUEST`), 7311 (`FAULT_REQUEST`) and 7312
(`RESET_REQUEST`). Register 7301 is published separately as `DEFROST_ACTIVE`.
Each must be 0 or 1. Live reads fail if a read takes over one second or heartbeat
7289 does not change for over one second; a 16-bit rollover is accepted. The
default poll period is 250 ms. Samples additionally include `DEFROST_ACTIVE`,
`RESET_REQUEST`, and nullable `HEARTBEAT`; these extra telemetry fields do not
change the app's existing validation criteria.

For a complete local diagnostic check, run the fake server in a separate
terminal and poll it from another:

```powershell
python adapter\fake_controller_server.py
python adapter\marks_adapter.py --port 5020 --blocks --repeat --clock-address 6075
```

`--blocks` reads candidate words 5001–5007 and 6050–6076 on one connection,
prints raw words and candidate float32 values for 6054, 6056 and 6063, and
never publishes them. Pressure is shown raw: absolute/gauge and scaling are
not assumed. Use `--word-order little` if comparing little-word-order data.
`--clock-address 6075` is an optional **unverified** two-word diagnostic
heartbeat: it reports an unchanged value after 3 seconds; omit it until the
controller's clock encoding and update behavior are confirmed. A slow read over
3 seconds is also reported. Use `--period` to change the diagnostic interval
(default 250 ms).
The fake server's frozen-clock mode (`--freeze-clock`) can exercise this check.

Replace the example host with the bench address. `--id` reads raw words at
5001–5006, not a decoded application version. `--read-address` prints raw words
once and never publishes telemetry. Raw probes and `--blocks` default to no
offset; live reads and `--mapped-blocks` default to `-1`. Use
`--address-offset` to select either convention explicitly. Save the
raw output alongside simultaneous Service Tool readings to establish decoding.
No live hardware has been verified by the automated tests.

Open http://127.0.0.1:8765/api/telemetry and you should see your latest values
updating when the publishing loop is running (not in diagnostic mode). If a
read fails at any stage, the adapter sends
`DISCONNECTED` and the workflow gives ERROR (never PASS). That's intended.

For Marks's workflow timeout, leave `npm start` running and wait until it prints
the ready URL, then check `http://127.0.0.1:8765/api/health` on the **same
machine** as the adapter. Run `python adapter\marks_adapter.py --fake` to test
HTTP publishing independently of Modbus. A local fake Modbus server and local
workflow HTTP service passed that check here; that does not reproduce Marks's
environment. If his request still times out, send the exact command, service
URL, health response or error, and workflow-server log. The adapter now reports
HTTP rejection status/body separately from connection or timeout errors.
