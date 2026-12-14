import './style.css';
import { parseControlValue, sliderFill } from '../guidance';
import { fanArtwork } from './artwork';
import {
  DEFAULT_FAN_INPUTS, DEFAULT_FAN_OUTPUTS, FAN_PENDING, fanMotion, fanReadings, fanSnapshot,
  type FanInputs, type FanOutputs,
} from './model';

const controls: { key: keyof FanInputs; label: string; unit: string; min: number; max: number; step: number }[] = [
  { key: 'suction_temperature_c', label: 'P1 / Suction temperature', unit: 'C', min: -15, max: 10, step: 0.1 },
  { key: 'evaporating_pressure_bar_a', label: 'P2 / Evaporating pressure', unit: 'bar(a)', min: 1.52, max: 3.83, step: 0.01 },
  { key: 'condensing_pressure_bar_a', label: 'P3 / Condensing pressure', unit: 'bar(a)', min: 1, max: 30, step: 0.1 },
  { key: 'liquid_temperature_c', label: 'P4 / Liquid temperature', unit: 'C', min: -20, max: 80, step: 0.1 },
];

type Download = (name: string, body: string, type: string) => void;

export function mountFanWorkspace(root: HTMLElement, download: Download): void {
  const inputs: FanInputs = { ...DEFAULT_FAN_INPUTS };
  const outputs: FanOutputs = { ...DEFAULT_FAN_OUTPUTS };
  const errors = new Map<string, string>();
  let lastCommand = DEFAULT_FAN_OUTPUTS.fan_command_pct;
  let paused = false;
  root.innerHTML = `
    <div class="section-heading"><div><h2 id="fan-title">Fan project</h2><p>Four-potentiometer preview. Live fan tests await JP.</p></div><span class="pill mock">MOCK PREVIEW</span></div>
    <div class="fan-layout">
      <div class="panel fan-inputs"><h3>Virtual potentiometers</h3><p class="fine-print">Preview ranges, not calibrated hardware limits. These controls are separate from T01-F01.</p>
        <div class="fan-pot-grid">${controls.map(control => `
          <div class="control-group"><div class="slider-label"><label for="fan-${control.key}">${control.label}</label>
            <span class="fan-number"><input id="fan-${control.key}-value" type="number" min="${control.min}" max="${control.max}" step="${control.step}" value="${inputs[control.key]}" required aria-label="${control.label} in ${control.unit}" aria-describedby="fan-error"><span>${control.unit}</span></span></div>
            <input id="fan-${control.key}" type="range" min="${control.min}" max="${control.max}" step="${control.step}" value="${inputs[control.key]}">
          </div>`).join('')}</div>
        <button id="fan-reset" class="secondary-button" type="button">Reset preview</button>
      </div>
      <div class="panel fan-display">
        <div class="panel-heading"><h3>Condenser fan</h3><span id="fan-motion" class="pill"></span></div>
        <div id="fan-frame" class="fan-frame" role="img" aria-label="Virtual condenser fan">${fanArtwork}</div>
        <div class="fan-command-readout"><strong id="fan-command-reading"></strong><span>command preview</span></div>
        <button id="fan-pause" class="text-button" type="button" aria-pressed="false">Pause animation</button>
        <p class="fine-print">Animation speed is illustrative, not measured RPM.</p>
        <p class="fine-print">Artwork: <a href="https://codepen.io/keamo/pen/WMJvRj" target="_blank" rel="noopener noreferrer">Tyler / Dev3lop</a> · <a href="${import.meta.env.BASE_URL}fan-license.txt" target="_blank" rel="noopener noreferrer">MIT license</a></p>
      </div>
    </div>
    <div class="panel fan-output-panel"><h3>Controller output preview</h3><p class="fine-print">Enter mock outputs manually. No fan control law or high-pressure temperature table is assumed.</p>
      <div class="fan-output-grid">
        <div><label for="fan-command-value">Fan command (%)</label><input id="fan-command-value" type="number" min="0" max="100" step="1" value="${outputs.fan_command_pct}" required aria-describedby="fan-error">
          <input id="fan-command" aria-label="Fan command preview" type="range" min="0" max="100" step="1" value="${outputs.fan_command_pct}">
          <label class="fan-available"><input id="fan-command-available" type="checkbox" checked>Command available</label></div>
        <label for="fan-saturation">Condensing saturation (C)<input id="fan-saturation" type="number" min="-50" max="120" step="0.1" placeholder="Unavailable" aria-describedby="fan-saturation-note fan-error"><small id="fan-saturation-note">Manual output; blank means unknown. Not derived from P3.</small></label>
        <label for="fan-alarm">High-pressure alarm<select id="fan-alarm"><option value="unknown">Unavailable</option><option value="inactive">Inactive</option><option value="active">Active</option></select><small>Manual output, not a pressure-threshold check.</small></label>
      </div>
    </div>
    <p id="fan-error" class="value-error" role="alert" hidden></p>
    <div class="panel fan-readings"><h3>Preview readings</h3><dl>
      <div><dt>Reference superheat</dt><dd id="fan-sh"></dd></div>
      <div><dt>Evaporating saturation</dt><dd id="fan-evap-sat"></dd></div>
      <div><dt>Subcooling preview</dt><dd id="fan-sc"></dd></div>
      <div><dt>Condensing pressure</dt><dd id="fan-cond-pressure"></dd></div>
      <div><dt>High-pressure alarm</dt><dd id="fan-alarm-reading"></dd></div>
    </dl><p class="fine-print">SH = suction temperature - evaporating saturation. SC = condensing saturation - liquid temperature. SC is a preview calculation, not an independent reference check.</p></div>
    <div class="fan-checks" aria-label="Pending fan tests">
      <div class="panel"><h3>Fan response</h3><p>Waiting for setpoint, control law and response time.</p><button class="secondary-button" type="button" disabled>Not configured</button></div>
      <div class="panel"><h3>Subcooling validation</h3><p>Waiting for high-side reference and tolerance.</p><button class="secondary-button" type="button" disabled>Not configured</button></div>
      <div class="panel"><h3>Alarm validation</h3><p>Waiting for thresholds, delays and reset rules.</p><button class="secondary-button" type="button" disabled>Not configured</button></div>
    </div>
    <div class="fan-export"><button id="fan-export" class="secondary-button" type="button">Download preview JSON</button><span class="fine-print">Not a test result. Not saved in the notebook.</span></div>
    <details class="fan-pending"><summary>Needed from JP</summary><ul>${FAN_PENDING.map(item => `<li>${item}</li>`).join('')}</ul></details>`;

  function node<T extends HTMLElement = HTMLElement>(selector: string): T {
    const found = root.querySelector<T>(selector);
    if (!found) throw new Error(`Missing fan workspace element: ${selector}.`);
    return found;
  }

  function render(): void {
    const readings = fanReadings(inputs, outputs);
    const motion = fanMotion(outputs.fan_command_pct);
    const frame = node('#fan-frame');
    frame.dataset.motion = motion.state;
    frame.dataset.paused = String(paused);
    frame.style.setProperty('--fan-period', `${motion.period_s}s`);
    frame.setAttribute('aria-label', outputs.fan_command_pct === null ? 'Fan command unavailable' : `Virtual fan: ${outputs.fan_command_pct}% command, not measured RPM`);
    node('#fan-motion').textContent = motion.state === 'running' ? 'Running preview' : motion.state === 'stopped' ? 'Stopped' : 'Unavailable';
    node('#fan-command-reading').textContent = outputs.fan_command_pct === null ? '—' : `${outputs.fan_command_pct}%`;
    node('#fan-sh').textContent = `${readings.reference_superheat_k.toFixed(2)} K`;
    node('#fan-evap-sat').textContent = `${readings.evaporating_saturation_c.toFixed(2)} C`;
    node('#fan-sc').textContent = readings.preview_subcooling_k === null ? 'Unavailable' : `${readings.preview_subcooling_k.toFixed(2)} K`;
    node('#fan-cond-pressure').textContent = `${readings.condensing_pressure_bar_a.toFixed(2)} bar(a)`;
    node('#fan-alarm-reading').textContent = readings.high_pressure_alarm === null ? 'Unavailable' : readings.high_pressure_alarm ? 'Active (manual)' : 'Inactive (manual)';
    node('#fan-pause').textContent = paused ? 'Resume animation' : 'Pause animation';
    node('#fan-pause').setAttribute('aria-pressed', String(paused));
    for (const control of controls) {
      const slider = node<HTMLInputElement>(`#fan-${control.key}`);
      slider.value = String(inputs[control.key]);
      slider.style.setProperty('--range-fill', sliderFill(inputs[control.key], control.min, control.max));
    }
    const available = outputs.fan_command_pct !== null;
    node<HTMLInputElement>('#fan-command').disabled = !available;
    node<HTMLInputElement>('#fan-command-value').disabled = !available;
    if (available) {
      node<HTMLInputElement>('#fan-command').value = String(outputs.fan_command_pct);
      node('#fan-command').style.setProperty('--range-fill', `${outputs.fan_command_pct}%`);
    }
    node('#fan-error').hidden = errors.size === 0;
    node('#fan-error').textContent = [...errors.values()].join(' ');
    node<HTMLButtonElement>('#fan-export').disabled = errors.size > 0;
  }

  function apply(input: HTMLInputElement, change: () => void): void {
    try {
      change();
      input.removeAttribute('aria-invalid');
      errors.delete(input.id);
    } catch (error) {
      input.setAttribute('aria-invalid', 'true');
      errors.set(input.id, `${error instanceof Error ? error.message : String(error)} Changes not applied.`);
    }
    render();
  }

  function number(input: HTMLInputElement, min: number, max: number, step: number): number {
    const parsed = parseControlValue(input.value, min, max, step);
    if ('error' in parsed) throw new Error(parsed.error);
    return parsed.value;
  }

  for (const control of controls) {
    const slider = node<HTMLInputElement>(`#fan-${control.key}`);
    const value = node<HTMLInputElement>(`#fan-${control.key}-value`);
    value.oninput = () => apply(value, () => { inputs[control.key] = number(value, control.min, control.max, control.step); });
    slider.oninput = () => {
      value.value = slider.value;
      apply(value, () => { inputs[control.key] = number(value, control.min, control.max, control.step); });
    };
  }
  const commandValue = node<HTMLInputElement>('#fan-command-value');
  commandValue.oninput = () => apply(commandValue, () => {
    lastCommand = number(commandValue, 0, 100, 1);
    outputs.fan_command_pct = lastCommand;
  });
  node<HTMLInputElement>('#fan-command').oninput = event => {
    commandValue.value = (event.target as HTMLInputElement).value;
    commandValue.dispatchEvent(new Event('input'));
  };
  node<HTMLInputElement>('#fan-command-available').onchange = event => {
    outputs.fan_command_pct = (event.target as HTMLInputElement).checked ? lastCommand : null;
    commandValue.removeAttribute('aria-invalid');
    errors.delete(commandValue.id);
    commandValue.value = String(lastCommand);
    render();
  };
  const saturation = node<HTMLInputElement>('#fan-saturation');
  saturation.oninput = () => apply(saturation, () => {
    if (saturation.validity.badInput) throw new Error('Enter a saturation temperature or leave it blank.');
    outputs.condensing_saturation_c = saturation.value.trim() ? number(saturation, -50, 120, 0.1) : null;
  });
  node<HTMLSelectElement>('#fan-alarm').onchange = event => {
    const value = (event.target as HTMLSelectElement).value;
    outputs.high_pressure_alarm = value === 'unknown' ? null : value === 'active';
    render();
  };
  node('#fan-pause').onclick = () => { paused = !paused; render(); };
  node('#fan-reset').onclick = () => {
    Object.assign(inputs, DEFAULT_FAN_INPUTS);
    Object.assign(outputs, DEFAULT_FAN_OUTPUTS);
    lastCommand = DEFAULT_FAN_OUTPUTS.fan_command_pct;
    paused = false;
    errors.clear();
    root.querySelectorAll('[aria-invalid]').forEach(input => input.removeAttribute('aria-invalid'));
    for (const control of controls) node<HTMLInputElement>(`#fan-${control.key}-value`).value = String(inputs[control.key]);
    commandValue.value = String(lastCommand);
    node<HTMLInputElement>('#fan-command-available').checked = true;
    saturation.value = '';
    node<HTMLSelectElement>('#fan-alarm').value = 'unknown';
    render();
  };
  node('#fan-export').onclick = () => {
    if (errors.size) return;
    download(`fan-preview-${Date.now()}.json`, JSON.stringify(fanSnapshot(inputs, outputs, Date.now()), null, 2), 'application/json');
  };
  render();
}
