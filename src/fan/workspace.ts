import './style.css';
import { fanArtwork } from './artwork';
import { DEFAULT_FAN_TELEMETRY, FAN_PENDING, fanMotion, fanReadings, fanSnapshot, type FanTelemetry } from './model';

const fields: { key: keyof FanTelemetry; label: string; unit: string }[] = [
  { key: 'condensing_pressure_bar', label: 'Condensing pressure', unit: 'bar (preview)' },
  { key: 'condensing_temperature_c', label: 'Condensing temperature', unit: 'C' },
  { key: 'liquid_temperature_c', label: 'Liquid temperature', unit: 'C' },
  { key: 'subcooling_k', label: 'Subcooling', unit: 'K' },
  { key: 'fan_command_pct', label: 'Fan speed command', unit: '%' },
];

type Download = (name: string, body: string, type: string) => void;

export function mountFanWorkspace(root: HTMLElement, download: Download): void {
  const telemetry: FanTelemetry = { ...DEFAULT_FAN_TELEMETRY };
  const errors = new Map<string, string>();
  let paused = false;
  root.innerHTML = `
    <div class="section-heading"><div><h1 id="fan-title">Condenser Fan Control</h1><p>Additional functionality, separate from V1.0 validation.</p></div><span class="pill mock">MOCK PREVIEW</span></div>
    <p class="notice">Not connected to Alsmart yet. This page previews the layout with manually entered mock controller values. Alsmart owns all control logic and calculations.</p>
    <p id="fan-v1-running" role="status" hidden>A V1.0 test is running in the background. <a href="#workbench">Return to its instructions.</a></p>
    <div class="fan-layout">
      <div class="panel fan-readings"><h2>Controller values</h2><dl>
        ${fields.map(field => `<div><dt>${field.label}</dt><dd id="fan-reading-${field.key}"></dd></div>`).join('')}
      </dl><p class="fine-print">Subcooling is a reported controller value, not calculated here. Pressure basis, units and operating ranges await confirmation. No acceptance verdict is issued.</p></div>
      <div class="panel fan-display">
        <div class="panel-heading"><h2>Virtual fan</h2><span id="fan-motion" class="pill"></span></div>
        <div id="fan-frame" class="fan-frame" role="img" aria-label="Virtual condenser fan">${fanArtwork}</div>
        <div class="fan-command-readout"><strong id="fan-command-reading"></strong><span>command preview</span></div>
        <button id="fan-pause" class="text-button" type="button" aria-pressed="false">Pause animation</button>
        <p class="fine-print">Animation follows the displayed command; it is not measured RPM. Live animation will use the command received from Alsmart once mapping is agreed.</p>
        <p class="fine-print">Artwork: <a href="https://codepen.io/keamo/pen/WMJvRj" target="_blank" rel="noopener noreferrer">Tyler / Dev3lop</a> · <a href="${import.meta.env.BASE_URL}fan-license.txt" target="_blank" rel="noopener noreferrer">MIT license</a></p>
      </div>
    </div>
    <details class="panel fan-output-panel" open><summary>Preview controls (mock only)</summary>
      <p class="fine-print">Each value is independent. Blank means unavailable. These inputs do not set physical controls or define approved ranges.</p>
      <div class="fan-output-grid">${fields.map(field => `
        <label for="fan-${field.key}">${field.label} (${field.unit})<input id="fan-${field.key}" type="number" step="any" ${field.key === 'fan_command_pct' ? 'min="0" max="100"' : ''} value="${telemetry[field.key] ?? ''}" placeholder="Unavailable" aria-describedby="fan-error"></label>`).join('')}</div>
      <button id="fan-reset" class="secondary-button" type="button">Reset preview</button>
    </details>
    <p id="fan-error" class="value-error" role="alert" hidden></p>
    <div class="fan-export"><button id="fan-export" class="secondary-button" type="button">Download preview JSON</button><span class="fine-print">Not a test result. Not saved in the V1.0 notebook.</span></div>
    <details class="fan-pending" open><summary>Needed from JP before live integration and validation</summary><ul>${FAN_PENDING.map(item => `<li>${item}</li>`).join('')}</ul></details>`;

  function node<T extends HTMLElement = HTMLElement>(selector: string): T {
    const found = root.querySelector<T>(selector);
    if (!found) throw new Error(`Missing fan workspace element: ${selector}.`);
    return found;
  }

  function render(): void {
    const readings = fanReadings(telemetry);
    const motion = fanMotion(readings.fan_command_pct);
    const frame = node('#fan-frame');
    frame.dataset.motion = motion.state;
    frame.dataset.paused = String(paused);
    frame.style.setProperty('--fan-period', `${motion.period_s}s`);
    frame.setAttribute('aria-label', readings.fan_command_pct === null ? 'Fan command unavailable' : `Virtual fan: ${readings.fan_command_pct}% command, not measured RPM`);
    node('#fan-motion').textContent = motion.state === 'running' ? 'Running preview' : motion.state === 'stopped' ? 'Stopped' : 'Unavailable';
    node('#fan-command-reading').textContent = readings.fan_command_pct === null ? 'Unavailable' : `${readings.fan_command_pct}%`;
    for (const field of fields) {
      const value = readings[field.key];
      node(`#fan-reading-${field.key}`).textContent = value === null ? 'Unavailable' : `${value.toFixed(2)} ${field.unit}`;
    }
    node('#fan-pause').textContent = paused ? 'Resume animation' : 'Pause animation';
    node('#fan-pause').setAttribute('aria-pressed', String(paused));
    node('#fan-error').hidden = errors.size === 0;
    node('#fan-error').textContent = [...errors.values()].join(' ');
    node<HTMLButtonElement>('#fan-export').disabled = errors.size > 0;
  }

  for (const field of fields) {
    const input = node<HTMLInputElement>(`#fan-${field.key}`);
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
  node('#fan-reset').onclick = () => {
    Object.assign(telemetry, DEFAULT_FAN_TELEMETRY);
    paused = false;
    errors.clear();
    for (const field of fields) {
      const input = node<HTMLInputElement>(`#fan-${field.key}`);
      input.value = String(telemetry[field.key] ?? '');
      input.removeAttribute('aria-invalid');
    }
    render();
  };
  node('#fan-export').onclick = () => {
    if (errors.size) return;
    download(`condenser-fan-preview-${Date.now()}.json`, JSON.stringify(fanSnapshot(telemetry, Date.now()), null, 2), 'application/json');
  };
  render();
}
