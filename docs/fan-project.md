# Condenser Fan Control

Select **Condenser Fan Control** in the app (on small screens: **Fan**).
It is a separate page; **Controller Tests** returns to the unchanged
T01/T02/T03/F01 workbench. Switching pages does not cancel a running test.

The page displays condensing pressure, condensing temperature, liquid
temperature, subcooling and the 0-100% fan speed command.
**Alsmart owns all control logic and operational calculations.** The app
displays reported values and compares them with independent references; it
does not regulate the fan or replace Alsmart's reported values.

## Try the layout

The current page is **mock only**, not connected to Alsmart. Enter independent
values under **Preview controls**. Blank means unavailable. The virtual fan
follows the entered command: 0% stops it; blank pauses it as unavailable.
Animation is illustrative, not measured RPM; pause and reduced-motion are supported.
JSON export saves a preview, not a PASS/FAIL result or V1.0 notebook entry.

## JP's preview checks

- Refrigerant: R513A. P3 / AI3 condensing pressure: 7–13 bar(a).
- P4 / AI4 liquid temperature: 20–45 C. Fan command: 0–100%.
- Fan reference: 0% at or below 8 bar(a), 100% at or above 12 bar(a),
  linear between; tolerance ±2 percentage points.
- Subcooling reference: reported condensing temperature minus reported liquid
  temperature; tolerance ±1 K. This does not independently verify the reported
  condensing temperature or the pressure-to-temperature relationship.

The page shows individual instantaneous preview comparisons, not a timed test
or acceptance verdict. It highlights values outside the specified operating
ranges without hiding them. The real controller has not yet been connected.
JSON export includes the preview comparisons and remains non-acceptance evidence.

## Still needed

- **JP:** implement additional variables; supply Modbus addresses, types and
  scaling; confirm validation timing/settling, alarm/reset behaviour and how
  condensing temperature should be independently verified.
- **Manish:** connect the agreed read-only telemetry and implement live
  validation once those details are supplied.

Fan artwork: [Tyler / Dev3lop on CodePen](https://codepen.io/keamo/pen/WMJvRj),
adapted under MIT. Licence and attribution are bundled in
`dist/fan-license.txt` (Windows package) or `public/fan-license.txt` (source).
