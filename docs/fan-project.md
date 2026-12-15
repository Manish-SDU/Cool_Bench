# Condenser Fan Control

Select **Condenser Fan Control** in the app (on small screens: **Fan**).
It is a separate page; **Controller Tests** returns to the unchanged
T01/T02/T03/F01 workbench. Switching pages does not cancel a running test.

The page displays condensing pressure, condensing temperature, liquid
temperature, subcooling and the 0-100% fan speed command.
**Alsmart owns all control logic and operational calculations.** The app
displays reported values and compares them with independent references; it
does not regulate the fan or replace Alsmart's reported values.

## Connect and verify

Start the four-input Alsmart project. Choose **4** in `COOL-BENCH.cmd`,
enter its IP (Enter for the local simulator), then open **Fan**. This page
shares the Controller Tests data source. The manual preview opens at 10 bar(a),
30 C and 50% fan command. Drag the pressure, liquid temperature or speed
slider, or type an exact value. The controls are independent: only the
speed command drives the animation. Choose **25, 30 or 35 °C** to load a
complete example. **Reset preview** restores the 30 °C example.
Live mode is read-only and never substitutes examples for missing readings.

Drag the red divider to resize the panels, or focus it and use the arrow
keys. Double-click to restore the default split. Narrow screens stack the panels.
Compare the [eight readings](../adapter/README_MARKS.md) with Alsmart, including
the three flags and changing heartbeat. The animation follows FanCmd, not
pressure or measured RPM. Stale or missing data stops the preview.
Invalid measurements are unavailable, never a substitute 0 K.

R513A inputs: P1 −15 to 4 C, P2 1.84–2.69 bar(a), P3 7–13 bar(a), P4 20–45 C.
Alsmart applies the 0.3 filter on a 200 ms cycle; allow initialization (15 s)
and wait for stable values. The app polls every 250 ms, without refiltering.

## Proposed checks, not physical acceptance

- **T11:** At exactly 10 bar(a), compare P4 = 25 / 30 / 35 C against
  12.4483 / 7.4483 / 2.4483 K, respectively (±0.2 K). Condensing temperature
  reference: 37.4483 C. A separate consistency check compares the two reported
  temperatures with subcooling. No extrapolation to other reference points.
- **T12:** In NORMAL, expect 0 / 25 / 50 / 75 / 100% at 8 / 9 / 10 / 11 / 12
  bar(a), linear between, flat outside within range (±1 percentage point).
  Defrost, fault or invalid expansion sensors require exactly 0%.

Download a snapshot for each point. For **T13–T17**, use the simulator or
approved bench procedure. Start recording in healthy NORMAL before the change,
finish after recovery, and download the JSON before another recording or reload.
Recordings stay in memory (2,400 samples maximum), separate from the notebook.

- **T13:** Change P1/P2 or P3/P4 separately; check the other command stays
  within 1 percentage point of baseline. Verify the intended input manually.
- **T14:** Observe the defrost request, both commands off within 2 s,
  DEFROST for 34–36 s and automatic NORMAL recovery.
- **T15:** Observe the fault request, both commands off and alarm within 2 s,
  latched FAULT after release, then manual reset and NORMAL. Check the
  three-second accepted reset signal; the operator must verify manual action.
- **T16:** Observe invalid expansion sensors, stopped fan, invalid subcooling
  and unchanged valve demand with steady P1/P2.
- **T17:** Verify invalid calibration independently; observe both flags false,
  stopped fan, then restored validity without reset.

Times use the first observed request and state transitions, not physical button
timestamps. Missing requests or interrupted data cannot establish compliance.
Physical timing, accuracy, calibration and final limits still need bench review.

Fan artwork: [Tyler / Dev3lop on CodePen](https://codepen.io/keamo/pen/WMJvRj),
adapted under MIT. Licence and attribution are bundled in
`dist/fan-license.txt` (Windows package) or `public/fan-license.txt` (source).
