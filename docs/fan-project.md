# Condenser Fan Control

Select **Condenser Fan Control** in the app (on small screens: **Fan**).
It is a separate page; **V1.0 validation** returns to the unchanged
T01/T02/T03/F01 workbench. Switching pages does not cancel a running test.

The page displays condensing pressure, condensing temperature, liquid
temperature, subcooling and the 0-100% fan speed command.
**Alsmart owns all control logic and calculations.** The app displays reported
values; it does not calculate subcooling or regulate the fan.

## Try the layout

The current page is **mock only**, not connected to Alsmart. Enter independent
values under **Preview controls**. Blank means unavailable. The virtual fan
follows the entered command: 0% stops it; blank pauses it as unavailable.
Animation is illustrative, not measured RPM; pause and reduced-motion are supported.
JSON export saves a preview, not a PASS/FAIL result or V1.0 notebook entry.

Preview units are bar, C and K, not confirmation of the pressure basis or
calibration. No operating ranges are invented.

## Still needed

- **JP:** operating ranges, units/pressure basis, control parameters,
  Modbus addresses/types/scaling and acceptance criteria.
- **Manish:** connect the agreed read-only telemetry and add validation
  after those details are supplied.

Fan artwork: [Tyler / Dev3lop on CodePen](https://codepen.io/keamo/pen/WMJvRj),
adapted under MIT. Licence and attribution are bundled in
`dist/fan-license.txt` (Windows package) or `public/fan-license.txt` (source).
