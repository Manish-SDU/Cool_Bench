# Hi Marks 👋 Your part: controller to PC

Hey Marks, Manish here. The workflow UI (T01/T02/T03, verdicts, evidence) is done
and runs on mock data. Your next integration task is getting real
values out of the Alsmart controller; approved criteria and electrical/hardware
sign-off are also required before live tests. That's your part (baseline v0.2, section 11,
open point **A11**).

## What you need to do

1. **Pick one read path** that actually works with our controller: Modbus or MQTT
   (whichever the Alsmart Service Tool examples prove). Read only, never write.
2. **Verify the candidate register map below** (addressing, encoding, scaling,
   units and meaning), then complete `read_controller()` in
   [marks_adapter.py](marks_adapter.py). Raw Modbus reads and diagnostics are
   integrated; live normalization is intentionally blocked until the map is complete.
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

<<<<<<< HEAD
=======
## Marks's candidate register map (9 November)

These are supplied candidates, not a verified live map. Modbus words are 16 bits;
a 32-bit value takes two words. "32 bits" alone does not establish float versus
integer, signedness, scaling or word order.

| Logical field | Supplied candidates | Still to verify |
| --- | --- | --- |
| `T_SUCTION` | `AI_RegulationTemperature` 41000 or `STVar_RegulationTemperatureValue` 6054 (32 bits) | Actual suction measurement, encoding, scale, °C |
| `P_EVAP` | `AI_SupplyPressure` 41014 or `STVar_SupplyPressureValue` 6056 (32 bits) | Actual evaporating pressure, encoding, units, absolute versus gauge |
| `T_SAT`, `SH` | No registers supplied; Marks says these need computing | Approved refrigerant/dew-point reference and independent calculation-validation strategy |
| `VALVE_CMD` | `STVar_ValvePositionValue` 6063 or `SMV_ValveOD` 41012 (32 bits) | Command versus measured position, width, scale and 0–100 % units |
| `FAULT_REQUEST` | `DI_GeneralAlarm` 41004 (bool) | Alarm indication is not necessarily the physical fault-request input; confirm meaning |
| `ALARM_ACTIVE` | Any of 6058–6061 (bool) | Register versus bit encoding, active polarity, OR aggregation |
| `APP_VERSION` | 5001–5006 (six 16-bit words) | Decode/version format and match to JP's deployed application |
| `STATE`, `DEFROST_REQUEST`, `SENSOR_VALID` | Not supplied | Addresses, encodings and availability throughout DEFROST |

Confirm TCP host/port, unit ID, function code, zero/one-based address convention,
polling rate and a controller update counter/heartbeat. The raw diagnostic uses
holding registers (function 03); confirm that this applies to each candidate.
The 41000-style addresses must not be silently treated as wire addresses or
converted into 4xxxx offsets without checking the controller documentation.

Computing `T_SAT` from pressure and `SH = T_SUCTION - T_SAT` on the PC can supply
derived monitoring values, but does **not** independently validate the controller's
SH calculation. Do not feed reference-derived values back as controller-reported
values to obtain a PASS. The current guided tests still require finite reported
`T_SAT`/`SH`, even during DEFROST when their calculations are skipped. JP/Matús
must agree whether to expose those values or revise the test contract and label
derived values explicitly. That change is not implemented or approved here.

>>>>>>> 295c0d447ec801f15cb0e66c9e78c8c073ef7f4c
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
python adapter\marks_adapter.py --fake   # no pymodbus or controller required
python -m pip install -r adapter\requirements.txt  # needed only for Modbus reads
python adapter\marks_adapter.py --host 192.0.2.1 --unit-id 255 --id
python adapter\marks_adapter.py --host 192.0.2.1 --read-address 6054 --count 2
python adapter\marks_adapter.py --host 192.0.2.1 --read-address 6056 --count 2
```

Replace the example host with the bench address. `--id` reads raw words at
5001–5006, not a decoded application version. `--read-address` prints raw words
once and never publishes telemetry. Use `--address-offset -1` only if verified
one-based documented addresses require it; the default is no offset. Save the
raw output alongside simultaneous Service Tool readings to establish decoding.
No live hardware has been verified by the automated tests.

Open http://127.0.0.1:8765/api/telemetry and you should see your latest values
<<<<<<< HEAD
updating. If a read fails at any stage, the adapter sends
=======
updating when the publishing loop is running (not in diagnostic mode). Live
publishing stays `DISCONNECTED` until `read_controller()` is completed. If a read fails at any stage, the adapter sends
>>>>>>> 295c0d447ec801f15cb0e66c9e78c8c073ef7f4c
`DISCONNECTED` and the workflow gives ERROR (never PASS). That's intended.

Work on your own branch (`git switch -c marks-adapter`) and only touch the
`adapter/` folder, so we don't step on each other. Questions → ask me 🙂
