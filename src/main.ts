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
const DANFFY = {
  sign: '/danffy/danffy-sign.png',
  wave: '/danffy/danffy-wave.png',
  wrench: '/danffy/danffy-wrench.png',
  result: '/danffy/danffy-result.png',
} as const;
type Pose = keyof typeof DANFFY;

const topics: { id: string; question: string; answer: string }[] = [
  { id: 'superheat', question: 'What is superheat?', answer: 'Superheat (SH) is how many kelvin the suction gas is above its boiling point: SH = T_SUCTION − T_SAT. T_SAT comes from the evaporating pressure via a refrigerant table. Too low SH risks liquid reaching the compressor; too high wastes evaporator capacity. The controller opens or closes the valve to keep SH in range.' },
  { id: 'verdicts', question: 'PASS, FAIL, ERROR or ABORTED?', answer: 'PASS: every check met with valid data. FAIL: data was valid but the controller reacted wrongly. ERROR: I could not judge — data was missing, stale, or the setup was not held. ABORTED: the run was cancelled. All four are saved, so nothing disappears.' },
  { id: 'valve', question: 'What is VALVE_CMD?', answer: 'VALVE_CMD is the valve opening the controller asks for, 0–100 %. On the bench a stepper pointer shows it. It is a command, not a measured position — no position sensor is fitted.' },
  { id: 'mock', question: 'Why doesn’t a mock PASS count?', answer: 'In Mock mode both the inputs and the controller are simulated by this page, so a PASS only proves the workflow works. Official evidence needs the real Alsmart controller, Marks’s live adapter and approved limits.' },
  { id: 'live', question: 'What is needed for Live mode?', answer: '1) Marks’s adapter sending real controller values. 2) config/acceptance.local.json with the approved refrigerant table and limits (Gustavo, JP, Mechatronics). 3) Hardware approved for power-up. Until then Live stays locked on purpose.' },
];

app.innerHTML = `
  <header class="topbar">
    <div class="wrap topbar-inner">
      <a class="brand" href="#home" aria-label="COOL-BENCH home"><span class="brand-mark" aria-hidden="true">D</span><span>COOL-BENCH<span class="brand-sub">Alsmart guided validation</span></span></a>
      <nav class="topnav" aria-label="Sections">
        <a href="#scenarios">Tests</a><a href="#workbench">Workbench</a>
        <a href="#evidence">Run notebook <span id="run-count">0</span></a>
      </nav>
    </div>
  </header>
  <main class="wrap" id="home">
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero-text">
        <span class="eyebrow">SDU × DANFOSS · GROUP 23</span>
        <h1 id="hero-title">Hello, <span class="red">operator!</span></h1>
        <p>Three guided tests for your Alsmart refrigeration controller. Set the inputs, follow the response and keep the evidence.</p>
        <div class="hero-actions"><a class="primary-button" href="#scenarios">Choose your test <span aria-hidden="true">&#8595;</span></a><span class="hero-footnote">Operator workflow by Manish · Interface baseline v0.2</span></div>
      </div>
      <div class="hero-mascot">
        <div class="bubble bubble-left">Hi, I’m <strong>Danffy</strong>! I’ll guide you through T01, T02 and T03 and tell you what each result means.</div>
        <img src="${DANFFY.sign}" alt="Danffy, the Danfoss mascot, holding a Danfoss sign" width="250" height="250">
      </div>
    </section>

    <div id="notice" class="notice" role="status">Connecting to the local evidence service...</div>
    <div id="error" class="error-banner" role="alert" hidden></div>
    <div class="utility-row"><button id="reconnect" class="text-button" type="button">Reconnect service</button><span>Read-only controller boundary · No hardware writes</span></div>

    <section id="scenarios" class="section" aria-labelledby="tests-title">
      <div class="section-heading"><div><span class="eyebrow">STEP 1</span><h2 id="tests-title">Choose a test</h2></div><span class="pill">3 guided tests</span></div>
      <div class="scenario-grid">${scenarios.map(s => `
        <button type="button" class="scenario-card" data-scenario="${s.id}" aria-pressed="${s.id === 'T01'}">
          <span class="scenario-symbol">${s.id}</span>
          <strong>${s.name}</strong><span class="card-description">${s.description}</span>
          <span class="card-bottom"><span data-select-label="${s.id}">${s.id === 'T01' ? 'Selected for your next run' : 'Choose this test'}</span><span aria-hidden="true">&#8594;</span></span>
        </button>`).join('')}
      </div>
    </section>

    <section id="workbench" class="section" aria-labelledby="workbench-title">
      <div class="section-heading"><div><span class="eyebrow">STEP 2</span><h2 id="workbench-title">Run it on the workbench</h2></div><span id="mode-label" class="pill mock">MOCK / NOT LIVE ACCEPTANCE</span></div>
      <div class="guide panel" aria-labelledby="guide-title">
        <img id="guide-pose" src="${DANFFY.wave}" alt="Danffy" width="150" height="141">
        <div class="guide-body">
          <h3 id="guide-title" class="sr-only">Danffy’s guidance</h3>
          <div class="bubble" aria-live="polite"><strong id="guide-headline">Let’s get started.</strong><p id="guide-text"></p></div>
          <div class="ask" role="group" aria-label="Ask Danffy">
            <span class="ask-label">Ask Danffy:</span>
            ${topics.map(t => `<button type="button" class="chip" data-topic="${t.id}" aria-expanded="false">${t.question}</button>`).join('')}
          </div>
          <p id="topic-answer" class="topic-answer" aria-live="polite" hidden></p>
        </div>
      </div>
      <div class="workspace">
        <div class="workflow-panel panel">
          <div class="panel-heading"><span id="selected-test" class="eyebrow">T01 / NORMAL SUPERHEAT</span><span id="run-state" class="state-badge">READY</span></div>
          <div class="run-settings">
            <label>Operator name<input id="operator" type="text" placeholder="e.g. Manish" autocomplete="name" maxlength="100"></label>
            <label>Data source<select id="mode"><option value="MOCK">Mock demonstrator</option><option value="LIVE">Live / approved adapter</option></select></label>
          </div>
          <ol id="steps" class="steps" aria-label="Workflow stages"></ol>
          <div class="instruction-box" aria-live="polite" aria-atomic="true"><span id="step-caption" class="eyebrow">BEFORE YOU START</span><h3 id="instruction-title">Establish your baseline.</h3><p id="instruction">Set suction temperature to 3 C and pressure to 3 bar(a). Requests off. Sensor valid, state NORMAL, no alarm.</p><p id="criteria-summary" class="fine-print"></p></div>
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
          <div class="telemetry" aria-labelledby="telemetry-title"><h4 id="telemetry-title">Live values</h4><dl id="values"></dl><p id="sample-time" class="fine-print">Waiting for a sample.</p></div>
          <p class="fine-print boundary-note">VALVE_CMD is a command, not measured motion. Use Alsmart Service Tool for full controller monitoring.</p>
        </aside>
      </div>
    </section>
    <section class="section" id="evidence" aria-labelledby="evidence-title">
      <div class="section-heading"><div><span class="eyebrow">STEP 3</span><h2 id="evidence-title">Run notebook</h2><p>Every run is saved — passed, failed, errored or cancelled.</p></div><button id="refresh-history" class="secondary-button" type="button">Refresh notebook</button></div>
      <div id="history" class="history panel"><p>No saved runs yet. Start with a small, steady baseline.</p></div>
    </section>
  </main>
  <footer class="site-footer"><div class="wrap footer-inner"><span>COOL-BENCH · SDU &amp; Danfoss project, Group 23</span><span>Operator workflow by Manish · v1.0.0</span><span>Mock evidence proves the workflow, not the controller.</span></div></footer>
`;

let openTopic: string | null = null;
document.querySelectorAll<HTMLButtonElement>('[data-topic]').forEach(button => {
  button.onclick = () => {
    openTopic = openTopic === button.dataset.topic ? null : button.dataset.topic ?? null;
    const topic = topics.find(t => t.id === openTopic);
    const answer = document.getElementById('topic-answer')!;
    answer.hidden = !topic;
    answer.textContent = topic?.answer ?? '';
    document.querySelectorAll<HTMLButtonElement>('[data-topic]').forEach(b => b.setAttribute('aria-expanded', String(b.dataset.topic === openTopic)));
  };
});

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
  renderGuide();
}

function guidance(): [Pose, string, string] {
  const c = config;
  if (saveFailed) return ['wrench', 'Your evidence is not saved yet.', 'Keep this page open, download the JSON as a backup, make sure the local service is running, then press Retry evidence save.'];
  if (!healthy) return ['wrench', 'I can’t reach the local service.', 'Start it with "npm start" (or "python -m server") in the project folder, then press Reconnect service.'];
  if (mode === 'LIVE' && !liveConfig) return ['wave', 'Live mode is locked — on purpose.', 'It needs Marks’s adapter sending real controller values and an approved config/acceptance.local.json. Switch the data source back to Mock to practise.'];
  if (!workflow) {
    const intro: Record<Scenario, string> = {
      T01: `T01 checks the controller at a steady point. Keep ${c.target_temperature_c} °C and ${c.target_pressure_bar} bar(a) for ${c.baseline_hold_ms / 1000} s and I’ll compare its superheat with an independent reference.`,
      T02: `T02 checks that the valve opens when superheat rises. After the baseline, raise suction temperature by at least ${c.high_temperature_step_c} °C while pressure stays fixed.`,
      T03: 'T03 runs one defrost cycle: NORMAL → DEFROST → NORMAL. After the baseline, switch Defrost request on and keep it on until the end.',
    };
    return ['wave', `Ready for ${selected}? Enter your name and press Start.`, intro[selected]];
  }
  const run = workflow.run;
  if (run.status === 'PASS') return ['result', 'PASS — every check was met!', run.mode === 'MOCK'
    ? 'This mock PASS proves the workflow works, not the controller. Download the JSON if you want to keep it.'
    : 'Saved as live evidence. Formal acceptance still needs three consecutive passes and team review.'];
  if (run.status === 'FAIL') return ['wrench', 'FAIL — the controller reacted wrongly.', 'The data was valid, so this is a real finding. Open the checks below to see which one failed and why.'];
  if (run.status === 'ERROR') return ['wave', 'ERROR — I couldn’t judge this run.', `${run.reason} Fix the inputs or connection and start again. ERROR is never counted as a pass.`];
  if (run.status === 'ABORTED') return ['wave', 'Run cancelled.', 'It is still saved in the run notebook as ABORTED, so nothing disappears.'];
  const tips: Record<string, string> = {
    BASELINE: `Hold the inputs steady at ${c.target_temperature_c} °C and ${c.target_pressure_bar} bar(a). I need ${c.baseline_hold_ms / 1000} s of stable NORMAL readings before I judge anything.`,
    STIMULUS: selected === 'T02'
      ? `Now raise suction temperature by at least ${c.high_temperature_step_c} °C. Don’t touch the pressure — moving it makes the run ERROR.`
      : 'Switch Defrost request on now, and keep it on through recovery so I can check it doesn’t retrigger.',
    RESPONSE: selected === 'T02'
      ? `Watching: SH must rise ≥ ${c.high_sh_increase_k} K and VALVE_CMD open ≥ ${c.high_valve_increase_pct} points within ${c.response_timeout_ms / 1000} s.`
      : 'Request seen. Waiting for STATE to switch to DEFROST.',
    DEFROST: `Defrost is running. The valve should sit at ${c.defrost_valve_pct} % for about ${c.defrost_duration_ms / 1000} s. Keep the request held.`,
    RECOVERY: `Back to NORMAL. Keep holding for ${c.recovery_hold_ms / 1000} s while I confirm normal control comes back without a second defrost.`,
  };
  return ['wrench', `Running ${selected} — ${workflow.stage.toLowerCase()}.`, tips[workflow.stage] ?? run.reason];
}

function renderGuide(): void {
  const [pose, headline, text] = guidance();
  const image = element<HTMLImageElement>('guide-pose');
  if (image.getAttribute('src') !== DANFFY[pose]) image.setAttribute('src', DANFFY[pose]);
  setText('guide-headline', headline);
  setText('guide-text', text);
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
