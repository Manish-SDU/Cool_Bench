import './style.css';
import { fanArtwork } from './artwork';
import type { Mode, Sample } from '../contract';
import { sliderFill } from '../guidance';
import { DEFAULT_FAN_TELEMETRY, EMPTY_FAN_TELEMETRY, fanMotion, fanPreviewChecks, fanReadings, fanSnapshot, freshFan, type FanCheck, type FanSample, type FanTelemetry } from './model';
import { ready, reviewTrace, trials, type Trial } from './trace';

interface Field {
  key: keyof FanTelemetry;
  label: string;
  unit: string;
  range?: { min: number; max: number; step: number };
}

const speed: Field = { key: 'fan_command_pct', label: 'Fan speed', unit: '%', range: { min: 0, max: 100, step: 1 } };
const measurements: Field[] = [
  { key: 'condensing_pressure_bar', label: 'Condensing pressure · P3', unit: 'bar(a)', range: { min: 7, max: 13, step: 0.01 } },
  { key: 'liquid_temperature_c', label: 'Liquid temperature · P4', unit: '°C', range: { min: 20, max: 45, step: 0.1 } },
  { key: 'condensing_temperature_c', label: 'Condensing temperature', unit: '°C' },
  { key: 'subcooling_k', label: 'Subcooling', unit: 'K' },
];
const fields = [...measurements, speed];
const examples = [
  { ...DEFAULT_FAN_TELEMETRY, liquid_temperature_c: 25, subcooling_k: 12.4483 },
  DEFAULT_FAN_TELEMETRY,
  { ...DEFAULT_FAN_TELEMETRY, liquid_temperature_c: 35, subcooling_k: 2.4483 },
];

function previewControl({ key, label, unit, range }: Field): string {
  const id = `fan-${key}`;
  return `<div class="fan-control">
    <div class="slider-label"><label for="${id}">${label}</label>
      <span class="fan-exact"><input id="${id}" type="number" step="any" ${key === speed.key ? 'min="0" max="100"' : ''}
        value="${DEFAULT_FAN_TELEMETRY[key]}" placeholder="—" aria-label="${label} in ${unit}" aria-describedby="fan-error">${unit}</span>
    </div>
    ${range ? `<input type="range" id="${id}-slider" min="${range.min}" max="${range.max}" step="${range.step}" aria-label="Adjust ${label}">
      <div class="range-ends"><span>${range.min} ${unit}</span><span>${range.max} ${unit}</span></div>` : ''}
  </div>`;
}

type Download = (name: string, body: string, type: string) => void;

export function mountFanWorkspace(root: HTMLElement, download: Download) {
  const telemetry: FanTelemetry = { ...DEFAULT_FAN_TELEMETRY };
  let live = false;
  let current: FanSample | null = null;
  let maxAge = 1000;
  let recording = false;
  let trace: FanSample[] = [];
  let review: ReturnType<typeof reviewTrace> | null = null;
  let trial: Trial = 'T13A';
  const errors = new Map<string, string>();
  let paused = false;
  root.innerHTML = `
    <div class="section-heading"><div><h1 id="fan-title">Condenser Fan Control</h1><p>R513A · Fan monitoring and validation</p></div><span id="fan-source" class="pill"></span></div>
    <p id="fan-status" role="status"></p>
    <p id="fan-v1-running" role="status" hidden>A controller test is running in the background. <a href="#workbench">Return to its instructions.</a></p>
    <div class="fan-layout" id="fan-layout">
      <div class="panel fan-output-panel">
        <div class="panel-heading"><h2>Preview controls</h2><button id="fan-reset" class="text-button" type="button">Reset preview</button></div>
        <div class="fan-presets" role="group" aria-label="Load a reference example at 10 bar absolute">
          <span>Examples at 10 bar(a)</span>
          ${examples.map(({ liquid_temperature_c: t }) => `<button type="button" data-liquid="${t}">${t} °C</button>`).join('')}
        </div>
        ${measurements.map(previewControl).join('')}
        <p class="fine-print">Drag or type a value. Each reading is independent. Clear a field to simulate missing data.</p>
      </div>
      <div class="panel fan-readings"><h2>Controller values</h2><dl>
        ${fields.map(field => `<div><dt>${field.label}</dt><dd id="fan-reading-${field.key}"></dd></div>`).join('')}
      </dl><p id="fan-flags"></p><p id="fan-base" class="fine-print"></p></div>
      <div id="resize-fan" class="workbench-resizer" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Resize readings and virtual fan" aria-valuenow="60" title="Drag or use arrow keys to resize. Double-click to reset."></div>
      <div class="panel fan-display">
        <div class="panel-heading"><h2>Virtual fan</h2><span id="fan-motion" class="pill"></span></div>
        <div id="fan-frame" class="fan-frame" role="img" aria-label="Virtual condenser fan">${fanArtwork}</div>
        <div class="fan-command-readout"><strong id="fan-command-reading"></strong><span>fan command</span></div>
        ${previewControl(speed)}
        <button id="fan-pause" class="text-button" type="button" aria-pressed="false">Pause animation</button>
      </div>
    </div>
    <p id="fan-error" class="value-error" role="alert" hidden></p>
    <div class="panel fan-checks" aria-labelledby="fan-checks-title"><h2 id="fan-checks-title">Proposed limits · T11–T12</h2>
      <div class="fan-results"><p id="fan-reference"></p><p id="fan-command-check"></p><p id="fan-subcooling-check"></p></div>
      <p id="fan-range-status"></p>
      <p class="fine-print">P3: 7–13 bar(a). P4: 20–45 C. Normal fan: 0–100% from 8 to 12 bar(a), ±1 point. Shutdown: exactly 0%. Subcooling: ±0.2 K.</p>
    </div>
    <div id="fan-trials" class="panel fan-checks" hidden>
      <h2>Record a controller check · Proposed limits</h2>
      <select id="fan-trial" aria-label="Expansion check">${Object.entries(trials).map(([id, label]) => `<option value="${id}">${label.split('.')[0]}</option>`).join('')}</select>
      <p id="fan-guide"></p>
      <button id="fan-record" class="secondary-button" type="button">Start recording</button>
      <p id="fan-review" role="status"></p>
      <p class="fine-print">Use an approved bench procedure or simulator. Start from valid NORMAL. Finish after recovery. Download before starting another recording or leaving the app.</p>
    </div>
    <div class="fan-export"><button id="fan-export" class="secondary-button" type="button">Download JSON</button><span class="fine-print">Diagnostic only. Not physical acceptance or a notebook entry.</span></div>`;

  function node<T extends HTMLElement = HTMLElement>(selector: string): T {
    const found = root.querySelector<T>(selector);
    if (!found) throw new Error(`Missing fan workspace element: ${selector}.`);
    return found;
  }

  function render(): void {
    const fan = current?.FAN;
    const readings = live ? fan ?? EMPTY_FAN_TELEMETRY : fanReadings(telemetry);
    node('.fan-output-panel').hidden = live;
    node('.fan-display .fan-control').hidden = live;
    node('.fan-readings').hidden = !live;
    node('#fan-trials').hidden = !live;
    node('#fan-source').textContent = !live ? 'MOCK PREVIEW' : !current ? 'UNAVAILABLE'
      : current.SIMULATION_MODE === true ? 'ALSMART SIMULATOR' : 'LIVE · READ ONLY';
    node('#fan-flags').textContent = fan ? `Fan active: ${fan.fan_active} · Expansion sensors valid: ${fan.expansion_sensor_valid} · Subcooling valid: ${fan.subcooling_valid}` : '';
    node('#fan-base').textContent = current ? `${current.STATE} · Alarm: ${current.ALARM_ACTIVE} · Valve: ${current.VALVE_CMD ?? '—'}% · P1: ${current.T_SUCTION ?? '—'} C · P2: ${current.P_EVAP?.toFixed(3) ?? '—'} bar(a) · Heartbeat: ${current.HEARTBEAT ?? '—'} · ${current.APP_VERSION}` : '';
    const motion = fanMotion(readings.fan_command_pct);
    const frame = node('#fan-frame');
    frame.dataset.motion = motion.state;
    frame.dataset.paused = String(paused);
    frame.style.setProperty('--fan-period', `${motion.period_s}s`);
    frame.setAttribute('aria-label', readings.fan_command_pct === null ? 'Fan command unavailable' : `Virtual fan: ${readings.fan_command_pct}% command, not measured RPM`);
    node('#fan-motion').textContent = motion.state === 'running' ? 'Running' : motion.state === 'stopped' ? 'Stopped' : 'Unavailable';
    node('#fan-command-reading').textContent = readings.fan_command_pct === null ? 'Unavailable' : `${readings.fan_command_pct}%`;
    for (const field of fields) {
      const value = readings[field.key];
      if (!live && field.range) {
        const slider = node<HTMLInputElement>(`#fan-${field.key}-slider`);
        const { min, max } = field.range;
        slider.disabled = value === null || value < min || value > max || errors.has(`fan-${field.key}`);
        if (value !== null && !slider.disabled) {
          slider.value = String(value);
          slider.style.setProperty('--fill', sliderFill(value, min, max));
          slider.setAttribute('aria-valuetext', `${slider.value} ${field.unit}`);
        } else {
          slider.setAttribute('aria-valuetext', 'Enter a value within the slider range');
        }
      }
      node(`#fan-reading-${field.key}`).textContent = value === null ? fan ? 'Invalid' : 'Unavailable' : `${value.toFixed(field.key === 'fan_command_pct' ? 2 : 4)} ${field.unit}`;
    }
    const checks = fanPreviewChecks(readings, current?.STATE, fan?.expansion_sensor_valid);
    const showCheck = (id: string, label: string, check: FanCheck | null, unit: string, missing: string) => {
      const card = node(id);
      const invalid = !live && errors.size > 0;
      const mismatch = id === '#fan-command-check' && fan && fan.fan_active !== (fan.fan_command_pct > 0);
      const status = invalid ? 'Check input' : mismatch ? 'Flag mismatch' : !check ? 'Waiting' : check.within_tolerance ? 'Within limits' : 'Outside limits';
      const detail = invalid ? 'Correct the highlighted value.' : mismatch ? 'Fan active flag disagrees with command.' : !check ? missing
        : `Expected ${Number(check.expected.toFixed(4))} ${unit} ${check.tolerance ? `±${check.tolerance} ${unit === '%' ? 'point' : unit}` : 'exactly'}`;
      card.dataset.tone = invalid || mismatch || (check && !check.within_tolerance) ? 'warning' : check ? 'good' : 'waiting';
      card.textContent = `${label}\n${status}\n${detail}`;
    };
    const range = (label: string, value: number | null, min: number, max: number): string =>
      `${label}: ${value === null ? 'unavailable' : value >= min && value <= max ? 'within range' : 'outside range'}`;
    node('#fan-range-status').textContent = !live && errors.size ? 'Correct invalid input.'
      : `${range('Pressure', readings.condensing_pressure_bar, 7, 13)}; ${range('liquid temperature', readings.liquid_temperature_c, 20, 45)}.`;
    showCheck('#fan-reference', 'T11 · Subcooling', checks.reference, 'K', 'Use 10 bar(a) and 25, 30 or 35 °C with valid subcooling.');
    showCheck('#fan-command-check', 'T12 · Fan command', checks.fan_command, '%', 'Check pressure and fan command.');
    showCheck('#fan-subcooling-check', 'Temperature difference', checks.subcooling, 'K', 'Check temperatures and subcooling.');
    node('#fan-pause').textContent = paused ? 'Resume animation' : 'Pause animation';
    node('#fan-pause').setAttribute('aria-pressed', String(paused));
    node('#fan-error').hidden = live || errors.size === 0;
    node('#fan-error').textContent = [...errors.values()].join(' ');
    node<HTMLButtonElement>('#fan-export').disabled = live ? recording || (!current && !review) : errors.size > 0;
    node('#fan-export').textContent = live && review ? `Download ${trial} recording JSON` : 'Download snapshot JSON';
    node<HTMLSelectElement>('#fan-trial').disabled = recording;
    node('#fan-record').textContent = recording ? 'Finish recording' : 'Start recording';
    node<HTMLButtonElement>('#fan-record').disabled = !recording && (!current || !ready(current));
    const message = recording ? `Recording ${trial}` : review ? `${trial}: ${review.status} · ${review.reason}` : '';
    if (node('#fan-review').textContent !== message) node('#fan-review').textContent = message;
  }

  for (const field of fields) {
    const input = node<HTMLInputElement>(`#fan-${field.key}`);
    if (field.range) {
      const slider = node<HTMLInputElement>(`#fan-${field.key}-slider`);
      slider.oninput = () => {
        input.value = slider.value;
        input.dispatchEvent(new Event('input'));
      };
    }
    input.oninput = () => {
      const value = input.value.trim() ? input.valueAsNumber : null;
      try {
        if (input.validity.badInput) throw new Error(`${field.label}: enter a number or leave it blank.`);
        const next = { ...telemetry, [field.key]: value };
        fanReadings(next);
        Object.assign(telemetry, next);
        input.removeAttribute('aria-invalid');
        errors.delete(input.id);
      } catch (error) {
        input.setAttribute('aria-invalid', 'true');
        errors.set(input.id, `${error instanceof Error ? error.message : String(error)} Changes not applied.`);
      }
      render();
    };
  }
  node('#fan-pause').onclick = () => { paused = !paused; render(); };
  function loadExample(example: Readonly<FanTelemetry>): void {
    Object.assign(telemetry, example);
    paused = false;
    errors.clear();
    for (const field of fields) {
      const input = node<HTMLInputElement>(`#fan-${field.key}`);
      input.value = String(telemetry[field.key] ?? '');
      input.removeAttribute('aria-invalid');
    }
    render();
  }
  node('#fan-reset').onclick = () => loadExample(DEFAULT_FAN_TELEMETRY);
  for (const example of examples) {
    node(`[data-liquid="${example.liquid_temperature_c}"]`).onclick = () => loadExample(example);
  }
  const selector = node<HTMLSelectElement>('#fan-trial');
  const selectedTrial = () => selector.value as Trial;
  selector.onchange = () => { node('#fan-guide').textContent = trials[selectedTrial()]; };
  node('#fan-guide').textContent = trials[trial];
  node('#fan-record').onclick = () => {
    if (recording) {
      review = reviewTrace(trial, trace);
      recording = false;
    } else if (current && freshFan(current, Date.now(), maxAge) && ready(current)) {
      trial = selectedTrial();
      trace = [current];
      review = null;
      recording = true;
    }
    render();
  };
  node('#fan-export').onclick = () => {
    if (live) {
      if (!review && !freshFan(current, Date.now(), maxAge)) {
        node('#fan-status').textContent = 'Cannot export stale expansion readings.';
        return;
      }
      const data = review ? { trial, review, samples: trace } : {
        sample: current, checks: current && fanPreviewChecks(current.FAN, current.STATE, current.FAN.expansion_sensor_valid),
      };
      download(`fan-controller-${Date.now()}.json`, JSON.stringify({
        mode: 'LIVE', official_acceptance: false, criteria: 'Proposed T11–T17', ...data,
      }, null, 2), 'application/json');
      return;
    }
    if (errors.size) return;
    download(`condenser-fan-preview-${Date.now()}.json`, JSON.stringify(fanSnapshot(telemetry, Date.now()), null, 2), 'application/json');
  };
  render();
  return {
    recording: () => recording,
    update(mode: Mode, sample: Sample | null, age: number) {
      live = mode === 'LIVE';
      maxAge = age;
      current = live && freshFan(sample, Date.now(), age) ? sample : null;
      if (recording) {
        const previous = trace.at(-1)!;
        const gap = current ? Date.parse(current.sample_received_at) - Date.parse(previous.sample_received_at) : Infinity;
        if (!current || gap < 0 || gap > age || trace.length >= 2400) {
          recording = false;
          review = { status: 'INCOMPLETE', reason: trace.length >= 2400 ? 'Recording limit reached.' : 'Missing, stale or interrupted telemetry.' };
        } else if (gap > 0) trace.push(current);
      }
      const status = !live ? 'Manual preview. For Alsmart, use option 4 in the Windows app.'
        : current ? 'Read-only Alsmart telemetry' : sample?.FAN_ERROR ?? 'Waiting for fresh expansion readings. Check the adapter and controller build.';
      if (node('#fan-status').textContent !== status) node('#fan-status').textContent = status;
      render();
    },
  };
}
