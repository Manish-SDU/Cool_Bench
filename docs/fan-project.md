# Fan project preview

Open COOL-BENCH and select **Fan project** in the top navigation.
The existing T01/T02/T03/F01 workbench is unchanged.

## Try it now

- Move P1/P2 for suction temperature and evaporating pressure.
- Move P3/P4 for condensing pressure and liquid temperature.
- Under **Controller output preview**, enter a fan command from 0 to 100%.
  The requested fan artwork changes animation speed; 0% stops it.
  Uncheck **Command available** to preview a missing signal.
- Enter a mock condensing saturation temperature to see
  `SC = saturation temperature - liquid temperature`. Blank means unavailable.
- Preview the alarm using its selector. No alarm threshold is assumed.
- Download preview JSON to save the current values. It is not a PASS/FAIL
  result and is not added to the existing test notebook.

These are independent mock controls, not calibrated potentiometer ranges.
The fan speed and saturation temperature are **manual mock outputs**. Changing
P3 does not automatically change either: that control logic belongs in Alsmart.
Animation is illustrative, not measured RPM. It can be paused and respects
reduced-motion settings.

## Needed from JP before live fan tests

1. Register addresses, data types, scaling, units and pressure basis.
2. Approved high-pressure R513A liquid/bubble-point reference and operating range.
   The existing low-pressure dew-point table is not extrapolated for subcooling.
3. Fan setpoint, control law, limits, hysteresis and response time.
4. Subcooling tolerance and alarm thresholds, delays and reset behaviour.

Live fan acquisition and acceptance tests are not enabled. The adapter remains
read-only; no new registers or controller writes have been invented.

Fan artwork: [Tyler / Dev3lop on CodePen](https://codepen.io/keamo/pen/WMJvRj),
adapted under MIT and bundled locally. Open **MIT license** below the fan
to read the licence and attribution.
