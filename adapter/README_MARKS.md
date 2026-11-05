# Hi Marks 👋 Your part: controller to PC

Hey Marks, Manish here. The workflow UI (T01/T02/T03, verdicts, evidence) is done
and runs on mock data. Your next integration task is getting real
values out of the Alsmart controller; approved criteria and electrical/hardware
sign-off are also required before live tests. That's your part (baseline v0.2, section 11,
open point **A11**).

## What you need to do

1. **Pick one read path** that actually works with our controller: Modbus or MQTT
   (whichever the Alsmart Service Tool examples prove). Read only, never write.
2. **Find where each variable lives** (register/topic, scaling, units) and fill in
   `read_controller()` in [marks_adapter.py](marks_adapter.py). That's the only
   function you have to write; mapping, timestamps and sending are done.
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
| `STATE` | code 0/1/2/3 | mapped to INIT/NORMAL/DEFROST/FAULT for you |
| `DEFROST_REQUEST`, `FAULT_REQUEST`, `SENSOR_VALID`, `ALARM_ACTIVE` | true/false | `DEFROST_REQUEST` is the raw button/input level. One press starts one cycle; holding it must not start another. |
| `APP_VERSION` | text | controller application version |

If a value can't be read during ordinary operation, return `None` for it. Never
make one up.

T03 follows JP's powered-on clarification (5 November): Alsmart stays on,
reports NORMAL → DEFROST → NORMAL, and holds `VALVE_CMD` at exactly 0% during
the 35-second DEFROST interval (30 s active defrost plus 5 s drip-off, both
reported as DEFROST), followed by another 5 s of NORMAL recovery. Continue publishing fresh samples throughout.
Normal SH control/calculations are not judged during DEFROST, but the current
schema still requires finite sensor values, valid sensor status and the other
mapped fields. JP expects state, valve command, alarm status, sensor validity,
temperature and pressure to remain readable. Verify the full mapping and actual
availability against Alsmart, including version and request inputs; never invent missing values.
SH and valve must return to their normal bands for the recovery hold.
Every read failure, including during DEFROST, publishes `DISCONNECTED` and
terminates the test as ERROR. There is no expected-blackout suppression.
A PASS checks the reported state and command, not physical valve movement.

## How to test it

```powershell
npm ci        # first time only
npm start     # starts the workflow at http://127.0.0.1:8765
```

In a second terminal:

```powershell
python adapter/marks_adapter.py --fake   # checks the connection without a controller
python adapter/marks_adapter.py          # real controller, once read_controller() is done
```

Open http://127.0.0.1:8765/api/telemetry and you should see your latest values
updating. If a read fails at any stage, the adapter sends
`DISCONNECTED` and the workflow gives ERROR (never PASS). That's intended.

Work on your own branch (`git switch -c marks-adapter`) and only touch the
`adapter/` folder, so we don't step on each other. Questions → ask me 🙂
