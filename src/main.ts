import './style.css';
import {
  DEMO_CRITERIA, type Criteria, type Mode, type Run, type Sample, type Scenario,
  isRecord, parseCriteria, parseSample,
} from './contract';
import { Simulator } from './simulator';
import { Workflow } from './workflow';
import { samplesCsv } from './evidence';

const scenarios: { id: Scenario; name: string; description: string; color: string; symbol: string }[] = [
  { id: 'T01', name: 'Normal superheat', description: 'Establish a steady baseline. Check superheat against an independent reference.', color: 'blue', symbol: '01' },
  { id: 'T02', name: 'High superheat', description: 'Raise suction temperature. Observe the valve command opening at fixed pressure.', color: 'green', symbol: '02' },
  { id: 'T03', name: 'One defrost cycle', description: 'Request defrost. Follow the timed sequence all the way back to normal.', color: 'lilac', symbol: '03' },
];
const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Application root is missing.');
const star = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3v34M3 20h34M8 8l24 24M8 32 32 8"/></svg>';
app.innerHTML = `
  <header class="wrap site-header">
    <a class="brand" href="#home" aria-label="COOL-BENCH home">${star}<span>cool-bench<span class="brand-sub">ALSMART / GUIDED VALIDATION</span></span></a>
    <span class="header-note">A small bench. A clearer picture.</span>
    <a class="history-link" href="#evidence">Run notebook <span id="run-count">0</span> <span aria-hidden="true">&#8599;</span></a>
  </header>
  <main class="wrap" id="home">
    <section class="hero" aria-labelledby="hero-title">
      <div>
        <span class="eyebrow"><span class="dot"></span> FROM INPUT TO EVIDENCE</span>
        <h1 id="hero-title">A little guidance.<br>A <em>clearer result.</em></h1>
        <p>Three fixed tests for your Alsmart application.<br>Set the controls. Follow the response. Keep the evidence.</p>
        <a class="primary-button" href="#scenarios">Choose your test <span aria-hidden="true">&#8595;</span></a>
        <span class="hero-footnote">Manish's operator workflow &middot; Interface baseline v0.2</span>
      </div>
      <div class="hero-art" aria-hidden="true">
        <svg viewBox="0 0 360 250" class="bench-drawing">
          <path class="orbit" d="M36 155C12 64 119 5 248 32s132 167 22 190S49 225 36 155Z"/>
          <g transform="rotate(-5 180 130)">
            <rect x="65" y="46" width="232" height="147" rx="13" class="drawing-paper"/>
            <path d="M65 76h232M82 61h2m8 0h2m8 0h2"/>
            <rect x="84" y="95" width="77" height="48" rx="5" class="drawing-screen"/>
            <path d="M95 127h12l9-18 11 23 9-11h13"/>
            <path d="M186 143a44 44 0 0 1 88 0m-44 0 27-29"/>
            <circle cx="230" cy="143" r="4" class="drawing-dark"/>
            <path d="M84 166h77m36 2h21m15 0h22M86 193l-5 17m197-17 5 17"/>
            <circle cx="177" cy="166" r="6" class="drawing-green"/>
          </g>
          <path d="m39 40 4-11 4 11 11 4-11 4-4 11-4-11-11-4Zm270 157 4-10 4 10 10 4-10 4-4 10-4-10-10-4Z" class="drawing-dark"/>
          <g transform="rotate(8 278 47)"><rect x="230" y="25" width="100" height="35" rx="17" class="drawing-lilac"/><text x="244" y="47">let's test it</text></g>
        </svg>
        <span class="art-caption">a command is not a measured pointer position</span>
      </div>
    </section>

    <div id="notice" class="notice" role="status">Connecting to the local evidence service...</div>
    <div id="error" class="error-banner" role="alert" hidden></div>
    <div class="utility-row"><button id="reconnect" class="text-button" type="button">Reconnect service</button><span>Read-only controller boundary &middot; No hardware writes</span></div>

    <section id="scenarios" class="section" aria-labelledby="tests-title">
      <div class="section-heading"><div><span class="eyebrow muted">THE TEST COLLECTION</span><h2 id="tests-title">Three tests. No guesswork.</h2><p>Choose a scenario, then work through it one step at a time.</p></div><span class="pill">3 fixed workflows</span></div>
      <div class="scenario-grid">${scenarios.map(s => `
        <button type="button" class="scenario-card ${s.color}" data-scenario="${s.id}" aria-pressed="${s.id === 'T01'}">
          <span class="card-top"><span>${s.id} / GUIDED TEST</span><span class="card-arrow" aria-hidden="true">&#8599;</span></span>
          <span class="scenario-symbol">${s.symbol}<span aria-hidden="true">${s.id === 'T03' ? '&#10035;' : '&#8767;'}</span></span>
          <strong>${s.name}</strong><span class="card-description">${s.description}</span>
          <span class="card-bottom"><span data-select-label="${s.id}">${s.id === 'T01' ? 'Selected for your next run' : 'Choose this test'}</span><span aria-hidden="true">&#8594;</span></span>
        </button>`).join('')}
      </div>
    </section>

    <section id="workbench" class="section" aria-labelledby="workbench-title">
      <div class="section-heading"><div><span class="eyebrow muted">YOUR WORKBENCH</span><h2 id="workbench-title">Let's make it observable.</h2></div><span id="mode-label" class="pill mock">MOCK / NOT LIVE ACCEPTANCE</span></div>
      <div class="workspace">
        <div class="workflow-panel panel">
          <div class="panel-heading"><span id="selected-test" class="eyebrow">T01 / NORMAL SUPERHEAT</span><span id="run-state" class="state-badge">READY</span></div>
          <div class="run-settings">
            <label>Operator name<input id="operator" type="text" placeholder="e.g. Manish" autocomplete="name" maxlength="100"></label>
            <label>Data source<select id="mode"><option value="MOCK">Mock demonstrator</option><option value="LIVE">Live / approved adapter</option></select></label>
          </div>
          <ol id="steps" class="steps" aria-label="Workflow stages"></ol>
          <div class="instruction-box" aria-live="polite" aria-atomic="true"><span id="step-caption" class="eyebrow muted">BEFORE YOU START</span><h3 id="instruction-title">Establish your baseline.</h3><p id="instruction">Set suction temperature to 3 C and pressure to 3 bar(a). Requests off. Sensor valid, state NORMAL, no alarm.</p><p id="criteria-summary" class="fine-print"></p></div>
          <div class="run-actions"><button id="start" class="primary-button" type="button">Start T01 <span aria-hidden="true">&#8594;</span></button><button id="cancel" class="secondary-button" type="button" disabled>Cancel run</button><button id="retry-save" class="secondary-button" type="button" hidden>Retry evidence save</button></div>
          <p id="persistence" class="fine-print" role="status">No run started. Evidence is stored locally.</p>
          <div id="result" class="result" hidden></div>
          <details class="config-details"><summary>Criteria &amp; integration notes</summary><div id="config-summary"></div></details>
        </div>
        <aside class="panel controls-panel" aria-labelledby="controls-title">
          <div class="panel-heading"><h3 id="controls-title">Virtual controls</h3><span id="quality" class="pill mock">MOCK</span></div>
          <p id="control-note" class="control-note">Training only. Synthetic pressure-temperature reference; not a refrigerant model.</p>
          <fieldset id="mock-controls">
            <legend class="sr-only">Mock input controls</legend>
            <label class="slider-label" for="temperature">Suction temperature <output id="temperature-output" for="temperature">3.0 C</output></label>
            <input id="temperature" type="range" min="-1" max="12" step="0.1" value="3">
            <div class="range-ends"><span>-1 C</span><span>12 C</span></div>
            <label class="slider-label" for="pressure">Evaporating pressure <output id="pressure-output" for="pressure">3.00 bar(a)</output></label>
            <input id="pressure" type="range" min="2" max="4" step="0.01" value="3">
            <div class="range-ends"><span>2 bar(a)</span><span>4 bar(a)</span></div>
            <label class="switch-row"><span>Defrost request<small>Hold through T03 recovery</small></span><input id="defrost" type="checkbox"></label>
            <label class="switch-row"><span>Fault request<small>F01 manual demo, not a guided test</small></span><input id="fault" type="checkbox"></label>
            <details class="simulation-details"><summary>Communication failure demo</summary><label class="check-label"><input id="disconnect" type="checkbox"> Disconnect telemetry</label><label class="check-label"><input id="freeze" type="checkbox"> Freeze sample timestamp</label></details>
            <button id="reset-inputs" class="secondary-button full-width" type="button">Reset mock inputs</button>
          </fieldset>
          <div class="telemetry" aria-labelledby="telemetry-title"><h4 id="telemetry-title">Values used by this workflow</h4><dl id="values"></dl><p id="sample-time" class="fine-print">Waiting for a sample.</p></div>
          <p class="fine-print boundary-note">VALVE_CMD is a command, not measured motion. Use Alsmart Service Tool for full controller monitoring.</p>
        </aside>
      </div>
    </section>
    <section class="section" id="evidence" aria-labelledby="evidence-title">
      <div class="section-heading"><div><span class="eyebrow muted">LEAVE A PAPER TRAIL</span><h2 id="evidence-title">Your run notebook.</h2><p>Passed, failed, interrupted. Every run has a place.</p></div><button id="refresh-history" class="secondary-button" type="button">Refresh notebook</button></div>
      <div id="history" class="history panel"><p>No saved runs yet. Start with a small, steady baseline.</p></div>
    </section>
    <aside class="closing-note">${star}<p>Mock evidence proves the workflow. Live acceptance still needs approved settings and the physical bench.</p></aside>
  </main>
  <footer class="wrap"><span>COOL-BENCH / SDU &amp; Danfoss project</span><span>Operator workflow by Manish &middot; v1.0.0</span><span>Built for a little more certainty.</span></footer>
`;

function element<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing UI element ${id}.`);
  return node as T;
}
function escape(value: unknown): string {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}
function setText(id: string, text: string): void {
  const node = element(id);
  if (node.textContent !== text) node.textContent = text;
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function showError(error: unknown): void {
  element('error').textContent = errorMessage(error);
  element('error').hidden = false;
}
async function api<T>(path: string, value?: unknown): Promise<T> {
  const response = await fetch(path, {
    method: value === undefined ? 'GET' : 'POST',
    ...(value === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) }),
    signal: AbortSignal.timeout(4000),
  });
  const result: unknown = await response.json();
  if (!response.ok) throw new Error(isRecord(result) && typeof result.error === 'string' ? result.error : `Local service error ${response.status}.`);
  return result as T;
}

const simulator = new Simulator();
let selected: Scenario = 'T01';
let mode: Mode = 'MOCK';
let liveConfig: Criteria | null = null;
let config: Criteria = structuredClone(DEMO_CRITERIA);
let workflow: Workflow | null = null;
let sample: Sample | null = null;
let healthy = false;
let saveFailed = false;
let savedTerminalId: string | null = null;
let busy = false;
let lastSaved = 0;
let renderedResultId: string | null = null;
let history: RunSummary[] = [];
type RunSummary = Pick<Run, 'run_id' | 'scenario' | 'mode' | 'operator' | 'started_at' | 'ended_at' | 'status' | 'reason' | 'official_acceptance'>;

function running(): boolean { return workflow?.run.status === 'RUNNING'; }
function blockedByInterrupted(): boolean {
  return history.some(run => run.status === 'RUNNING' && run.run_id !== workflow?.run.run_id);
}
function awaitingFinalSave(): boolean {
  return workflow !== null && workflow.run.status !== 'RUNNING' && savedTerminalId !== workflow.run.run_id;
}

function renderWorkflow(): void {
  const scenario = scenarios.find(s => s.id === selected)!;
  const active = running();
  element('selected-test').textContent = `${selected} / ${scenario.name.toUpperCase()}`;
  setText('run-state', saveFailed ? 'NOT SAVED' : workflow?.run.status ?? 'READY');
  element('run-state').className = `state-badge ${workflow?.run.status.toLowerCase() ?? ''}`;
  const labels = selected === 'T01' ? ['Set inputs', 'Observe', 'Result']
    : selected === 'T02' ? ['Baseline', 'Raise temperature', 'Response', 'Result']
      : ['Baseline', 'Request', 'Defrost', 'Recovery', 'Result'];
  const stage = workflow?.stage;
  let index = 0;
  if (stage === 'COMPLETE') index = labels.length - 1;
  else if (selected === 'T01') index = active ? 1 : 0;
  else if (stage === 'STIMULUS') index = 1;
  else if (stage === 'RESPONSE' || stage === 'DEFROST') index = 2;
  else if (stage === 'RECOVERY') index = 3;
  element('steps').innerHTML = labels.map((label, i) => `<li ${i === index ? 'aria-current="step"' : ''} class="${i < index ? 'done' : ''}"><span>${i < index ? '&#10003;' : i + 1}</span>${label}</li>`).join('');
  setText('step-caption', workflow ? `${workflow.run.status === 'RUNNING' ? 'IN PROGRESS' : 'RUN COMPLETE'} / ${workflow.stage}` : 'BEFORE YOU START');
  const titles = { BASELINE: 'Establish your baseline.', STIMULUS: selected === 'T02' ? 'Turn up the temperature.' : 'Request one defrost cycle.', RESPONSE: 'Watch for the response.', DEFROST: 'Let the timer do its work.', RECOVERY: 'Back to normal. Keep holding.', COMPLETE: workflow?.run.reason ?? '' };
  setText('instruction-title', workflow ? titles[workflow.stage] : titles.BASELINE);
  setText('instruction', workflow?.run.reason ??
    `Set suction temperature to ${config.target_temperature_c} C and pressure to ${config.target_pressure_bar} bar(a). Requests off. Sensor valid, state NORMAL, no alarm.`);
  setText('criteria-summary', `Baseline hold ${config.baseline_hold_ms / 1000} s; temperature tolerance +/- ${config.temperature_tolerance_c} C; pressure +/- ${config.pressure_tolerance_bar} bar; SH reference +/- ${config.sh_tolerance_k} K.`);
  element<HTMLButtonElement>('start').disabled = active || busy || !healthy || saveFailed || awaitingFinalSave() || blockedByInterrupted() || (mode === 'LIVE' && !liveConfig);
  element('start').innerHTML = `Start ${selected} <span aria-hidden="true">&#8594;</span>`;
  element<HTMLButtonElement>('cancel').disabled = !active || busy;
  element<HTMLInputElement>('operator').disabled = active || busy;
  element<HTMLSelectElement>('mode').disabled = active || busy || saveFailed || awaitingFinalSave();
  document.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach(button => {
    button.disabled = active || busy || saveFailed || awaitingFinalSave();
    button.setAttribute('aria-pressed', String(button.dataset.scenario === selected));
    const label = button.querySelector('[data-select-label]');
    if (label) label.textContent = button.dataset.scenario === selected ? 'Selected for your next run' : 'Choose this test';
  });
  element('retry-save').hidden = !saveFailed;
  element<HTMLButtonElement>('retry-save').disabled = busy;
  const result = element('result');
  result.hidden = !workflow || workflow.run.status === 'RUNNING';
  if (workflow && workflow.run.status !== 'RUNNING' && renderedResultId !== workflow.run.run_id) {
    const run = workflow.run;
    result.innerHTML = `<div class="result-heading"><strong class="verdict ${run.status.toLowerCase()}">${escape(run.status)}</strong><span>${run.mode === 'MOCK' ? 'MOCK EVIDENCE / NOT ACCEPTANCE' : 'LIVE RUN / REVIEW REQUIRED'}</span></div>
      <p>${escape(run.reason)}</p><ul class="check-list">${run.checks.map(check => `<li><span class="${check.passed ? 'check-pass' : 'check-fail'}">${check.passed ? '&#10003;' : '&#215;'}</span><div><strong>${escape(check.name)}</strong><small>${escape(check.reason)}</small></div></li>`).join('')}</ul>
      <div class="result-actions"><button class="secondary-button" type="button" id="export-json">Download JSON</button><button class="text-button" type="button" id="export-csv">Download samples CSV</button></div><p class="fine-print mono">Run ${escape(run.run_id)}</p>`;
    element('export-json').onclick = () => downloadRun(run);
    element('export-csv').onclick = () => downloadSamples(run);
    renderedResultId = run.run_id;
  }
}

function renderConfig(): void {
  element('mode-label').textContent = mode === 'MOCK' ? 'MOCK / NOT LIVE ACCEPTANCE' : 'LIVE / APPROVAL REQUIRED';
  element('mode-label').className = `pill ${mode === 'MOCK' ? 'mock' : ''}`;
  element('notice').textContent = mode === 'MOCK'
    ? 'Mock mode is on. All controls and responses are synthetic. No controller is connected or written to.'
    : liveConfig ? 'Live mode: use the physical controls. Only normalized telemetry is read; no hardware commands are sent.'
      : 'Live mode is locked. Approved criteria, reference data and Marks’s demonstrated telemetry adapter are still required.';
  element<HTMLFieldSetElement>('mock-controls').disabled = mode === 'LIVE';
  element('controls-title').textContent = mode === 'MOCK' ? 'Virtual controls' : 'Physical controls';
  element('control-note').textContent = mode === 'MOCK'
    ? 'Training only. Synthetic pressure-temperature reference; not a refrigerant model.'
    : 'Use approved bench controls. This interface never writes inputs to the controller. Keep Alsmart Service Tool open for monitoring.';
  element('config-summary').innerHTML = `
    <p><strong>${escape(config.id)}</strong> / baseline ${escape(config.baseline_id)}</p>
    <p>Reference: ${escape(config.reference_id)}. Pressure: ${escape(config.pressure_unit)}. App: ${escape(config.controller_app_version)}.</p>
    <p>${config.approval ? `Approved by ${escape(config.approval.approved_by)} at ${escape(config.approval.approved_at)}.` : 'All numerical criteria here are demonstration choices, not engineering-approved acceptance limits.'}</p>
    <p>T02: temperature step &ge; ${config.high_temperature_step_c} C, SH rise &ge; ${config.high_sh_increase_k} K, valve rise &ge; ${config.high_valve_increase_pct} percentage points within ${config.response_timeout_ms / 1000} s.</p>
    <p>T03: ${config.defrost_duration_ms / 1000} s +/- ${config.defrost_tolerance_ms / 1000} s at ${config.defrost_valve_pct}% command; ${config.recovery_hold_ms / 1000} s held-request recovery.</p>
    <p>Marks owns raw communication mapping. Matús owns final verification/evidence review. F01 stays a separate manual fault record. Hardware wiring/power approval is outside this tool.</p>`;
}

function renderSample(): void {
  const values: [string, string][] = sample ? [
    ['T_SUCTION', format(sample.T_SUCTION, 'C')], ['P_EVAP', format(sample.P_EVAP, 'bar(a)')],
    ['T_SAT', format(sample.T_SAT, 'C')], ['SH', format(sample.SH, 'K')],
    ['VALVE_CMD', format(sample.VALVE_CMD, '% commanded')], ['STATE', sample.STATE],
    ['SENSOR_VALID', String(sample.SENSOR_VALID)], ['ALARM_ACTIVE', String(sample.ALARM_ACTIVE)],
    ['DEFROST_REQUEST', String(sample.DEFROST_REQUEST)], ['FAULT_REQUEST', String(sample.FAULT_REQUEST)],
  ] : [['TELEMETRY', 'Unavailable']];
  element('values').innerHTML = values.map(([name, value]) => `<div><dt>${name}</dt><dd>${escape(value)}</dd></div>`).join('');
  const stale = sample && Date.now() - Date.parse(sample.sample_received_at) > config.max_sample_age_ms;
  element('quality').textContent = stale ? 'STALE' : sample?.transport_quality ?? 'DISCONNECTED';
  element('sample-time').textContent = sample ? `Received ${new Date(sample.sample_received_at).toLocaleTimeString()} / ${sample.APP_VERSION}` : 'No usable telemetry. Start is blocked without a service connection.';
}

function format(value: number | null, unit: string): string {
  return value === null ? 'Unknown' : `${value.toFixed(2)} ${unit}`;
}

async function refreshHistory(): Promise<void> {
  history = await api<RunSummary[]>('/api/runs');
  element('run-count').textContent = String(history.length);
  element('history').innerHTML = history.length === 0
    ? '<p class="empty-state">No saved runs yet. Start with a small, steady baseline.</p>'
    : `<div class="table-scroll"><table><thead><tr><th>Scenario / run</th><th>Operator</th><th>Started</th><th>Source</th><th>Result</th><th>Evidence</th></tr></thead><tbody>${history.map(run => `<tr>
      <td><strong>${escape(run.scenario)}</strong><small class="mono">${escape(run.run_id.slice(0, 8))}</small></td><td>${escape(run.operator)}</td><td>${escape(new Date(run.started_at).toLocaleString())}</td>
      <td><span class="pill ${run.mode === 'MOCK' ? 'mock' : ''}">${escape(run.mode)}</span></td><td><span class="verdict ${run.status.toLowerCase()}">${escape(run.status)}</span></td>
      <td><button type="button" class="text-button" data-download="${escape(run.run_id)}">JSON &#8595;</button>${run.status === 'RUNNING' && run.run_id !== workflow?.run.run_id ? `<button type="button" class="text-button" data-abort="${escape(run.run_id)}">Close interrupted run</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
  document.querySelectorAll<HTMLButtonElement>('[data-download]').forEach(button => {
    button.onclick = () => { void api<Run>(`/api/runs/${button.dataset.download}`).then(downloadRun).catch(showError); };
  });
  document.querySelectorAll<HTMLButtonElement>('[data-abort]').forEach(button => {
    button.onclick = () => {
      void api(`/api/runs/${button.dataset.abort}/abort`, {}).then(refreshHistory).then(renderWorkflow).catch(showError);
    };
  });
}

function download(name: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function downloadRun(run: Run): void {
  download(`${run.scenario}-${run.mode}-${run.run_id}.json`, JSON.stringify(run, null, 2), 'application/json');
}
function downloadSamples(run: Run): void {
  download(`${run.scenario}-${run.mode}-${run.run_id}-samples.csv`, samplesCsv(run), 'text/csv');
}

async function saveEvidence(): Promise<void> {
  if (!workflow) return;
  const snapshot = structuredClone(workflow.run);
  try {
    await api('/api/runs', snapshot);
    saveFailed = false;
    lastSaved = Date.now();
    if (snapshot.status !== 'RUNNING') savedTerminalId = snapshot.run_id;
    element('persistence').textContent = `${snapshot.status === 'RUNNING' ? 'Checkpoint saved' : 'Final evidence saved'} locally at ${new Date(lastSaved).toLocaleTimeString()}.`;
  } catch (error) {
    saveFailed = true;
    if (running()) workflow.finish('ERROR', `Evidence persistence failed: ${errorMessage(error)}`, Date.now());
    element('persistence').textContent = 'NOT SAVED. Keep this page open, download a backup, and retry the save.';
    showError(error);
  }
}

async function connect(): Promise<void> {
  if (running() || busy) return;
  try {
    await api('/api/health');
    const result = await api<{ live_config: unknown }>('/api/config');
    liveConfig = result.live_config === null ? null : parseCriteria(result.live_config);
    if (liveConfig && !liveConfig.approval) throw new Error('The live configuration has not been approved.');
    healthy = true;
    config = mode === 'LIVE' && liveConfig ? liveConfig : structuredClone(DEMO_CRITERIA);
    await refreshHistory();
    element('error').hidden = true;
    renderConfig();
  } catch (error) {
    healthy = false;
    showError(`Local service is not ready: ${errorMessage(error)} Start it with "python -m server".`);
    element('notice').textContent = 'Evidence service unavailable or configuration invalid. Starting a run is disabled.';
  }
  renderWorkflow();
}

async function start(): Promise<void> {
  if (element<HTMLButtonElement>('start').disabled) return;
  try {
    workflow = new Workflow(selected, mode, element<HTMLInputElement>('operator').value, config, Date.now(), crypto.randomUUID());
    savedTerminalId = null;
    busy = true;
    element('error').hidden = true;
    renderWorkflow();
    await saveEvidence();
    await refreshHistory();
  } catch (error) { showError(error); }
  finally { busy = false; renderWorkflow(); }
}

element('start').onclick = () => { void start(); };
element('cancel').onclick = () => {
  if (workflow && !busy) {
    workflow.cancel(Date.now());
    renderWorkflow();
  }
};
element('retry-save').onclick = () => {
  if (busy) return;
  busy = true;
  renderWorkflow();
  void saveEvidence().then(refreshHistory).then(() => {
    if (!saveFailed) element('error').hidden = true;
  }).catch(showError).finally(() => { busy = false; renderWorkflow(); });
};
element('reconnect').onclick = () => { void connect(); };
element('refresh-history').onclick = () => { void refreshHistory().then(renderWorkflow).catch(showError); };
document.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach(button => {
  button.onclick = () => {
    if (running() || busy || saveFailed || awaitingFinalSave()) return;
    selected = button.dataset.scenario as Scenario;
    workflow = null;
    renderWorkflow();
  };
});
element<HTMLSelectElement>('mode').onchange = event => {
  mode = (event.target as HTMLSelectElement).value === 'LIVE' ? 'LIVE' : 'MOCK';
  config = mode === 'LIVE' && liveConfig ? liveConfig : structuredClone(DEMO_CRITERIA);
  workflow = null;
  sample = null;
  renderConfig();
  renderWorkflow();
};

function syncControls(): void {
  simulator.temperature = Number(element<HTMLInputElement>('temperature').value);
  simulator.pressure = Number(element<HTMLInputElement>('pressure').value);
  simulator.defrost = element<HTMLInputElement>('defrost').checked;
  simulator.fault = element<HTMLInputElement>('fault').checked;
  simulator.connected = !element<HTMLInputElement>('disconnect').checked;
  simulator.freeze = element<HTMLInputElement>('freeze').checked;
  element('temperature-output').textContent = `${simulator.temperature.toFixed(1)} C`;
  element('pressure-output').textContent = `${simulator.pressure.toFixed(2)} bar(a)`;
}
for (const id of ['temperature', 'pressure', 'defrost', 'fault', 'disconnect', 'freeze']) {
  element(id).oninput = syncControls;
}
element('reset-inputs').onclick = () => {
  element<HTMLInputElement>('temperature').value = '3';
  element<HTMLInputElement>('pressure').value = '3';
  for (const id of ['defrost', 'fault', 'disconnect', 'freeze']) element<HTMLInputElement>(id).checked = false;
  syncControls();
};
window.addEventListener('beforeunload', event => {
  if (running() || saveFailed) event.preventDefault();
});

async function poll(): Promise<void> {
  try {
    if (!busy) {
      if (mode === 'MOCK') sample = simulator.sample(Date.now());
      else if (liveConfig) {
        try { sample = parseSample(await api<unknown>('/api/telemetry')); }
        catch (error) {
          sample = null;
          if (running()) workflow?.finish('ERROR', `Live telemetry unavailable: ${errorMessage(error)}`, Date.now());
          element('control-note').textContent = `Live telemetry unavailable: ${errorMessage(error)}`;
        }
      } else sample = null;
      if (running()) {
        if (sample) workflow?.ingest(sample, Date.now());
        workflow?.tick(Date.now());
      }
      if (workflow && !saveFailed && (running() ? Date.now() - lastSaved >= 1000 : savedTerminalId !== workflow.run.run_id)) {
        busy = true;
        await saveEvidence();
        if (workflow.run.status !== 'RUNNING' && !saveFailed) await refreshHistory();
        busy = false;
      }
      renderSample();
      renderWorkflow();
    }
  } catch (error) {
    busy = false;
    showError(error);
  } finally {
    setTimeout(() => { void poll(); }, 250);
  }
}

renderConfig();
renderWorkflow();
void connect();
void poll();
