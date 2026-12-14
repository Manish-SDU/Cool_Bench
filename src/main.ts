import './style.css';
import {
  DEMO_CRITERIA, type Criteria, type Mode, type Run, type Sample, type Scenario,
  isRecord, liveTestCriteria, parseCriteria, parseSample,
} from './contract';
import { Simulator } from './simulator';
import { Workflow } from './workflow';
import { samplesCsv } from './evidence';
import { mascot, type Scene } from './mascot';
import { parseControlValue, recoveryGuide, sliderFill } from './guidance';
import { DemoStore } from './demo-store';
import { mountFanWorkspace } from './fan/workspace';

const hostedDemo = import.meta.env.MODE === 'demo';
const demoStore = hostedDemo ? new DemoStore() : null;

const scenarios: { id: Scenario; name: string; description: string }[] = [
  { id: 'T01', name: 'Normal superheat', description: 'Check a steady baseline.' },
  { id: 'T02', name: 'High superheat', description: 'Check the valve response.' },
  { id: 'T03', name: 'Defrost sequence', description: 'Check state sequence, 0% valve command and recovery.' },
  { id: 'F01', name: 'Fault and manual reset', description: 'Check the fault latch and operator-confirmed reset recovery.' },
];
const app = document.querySelector<HTMLDivElement>('#app');
if (!app) throw new Error('Application root is missing.');
const benchIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M12 2v6M7 4.8l10 5.5"/></svg>`;

const topics: { id: string; question: string; answer: string }[] = [
  { id: 'superheat', question: 'Superheat', answer: 'SH = suction temperature minus saturation temperature. Saturation temperature comes from pressure and the refrigerant reference. The valve regulates this difference.' },
  { id: 'refrigerant', question: 'Refrigerant reference', answer: 'V1.0 uses Markel’s supplied R513A pressure-temperature table, accepted by JP on 14 December. The bar(a) column is interpolated linearly without extrapolation. Mock readings remain synthetic; controller mapping, setup approval and physical tests are still required.' },
  { id: 'verdicts', question: 'Results', answer: 'PASS: all checks met. FAIL: valid data, wrong response. ERROR: the run could not be judged. ABORTED: cancelled. Mock results test this app, not the real controller.' },
  { id: 'valve', question: 'Valve command', answer: 'The requested valve opening, from 0 to 100%. It is not a measured position; the bench has no position sensor.' },
  { id: 'live', question: 'Going live', answer: hostedDemo
    ? 'This public demo cannot connect to a controller. Download the Windows app and choose 4 to start the local app and adapter together. No approval file is needed to run tests. Demo notebooks are not shared with the bench.'
    : 'Choose 4 in COOL-BENCH.cmd to start the app and read-only adapter together. Enter your name and start a test when fresh controller data arrives. Built-in JP V1 rules are used unless a local configuration is supplied. Runs are not physical acceptance.' },
  { id: 'notebook', question: 'Notebook cleanup', answer: 'Delete individual completed mock runs or use Clear mock runs. Download a backup first if needed. Live evidence and running tests cannot be deleted.' },
];

app.innerHTML = `
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="#home" aria-label="COOL-BENCH home"><span class="brand-mark">${benchIcon}</span><span>COOL-BENCH<span class="brand-sub">Alsmart test bench</span></span></a>
      <div class="header-right"><button id="open-help" type="button" class="help-button" aria-haspopup="dialog">Help</button><img class="danfoss-logo" src="${import.meta.env.BASE_URL}danfoss-logo.svg" alt="Danfoss" width="100" height="42"></div>
    </div>
  </header>
  <nav class="topnav" aria-label="Sections">
    <a href="#scenarios"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg><span>Tests</span></a>
    <a href="#workbench">${benchIcon}<span>Workbench</span></a>
    <a href="#evidence"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="5" y="3" width="15" height="18" rx="2"/><path d="M9 8h7M9 12h7M9 16h4M3 7h4M3 12h4M3 17h4"/></svg><span>Notebook</span><span id="run-count" class="nav-count">0</span></a>
    <a href="#workbench" data-fan-back hidden>V1.0 validation</a>
    <a href="#condenser-fan-control" aria-label="Condenser Fan Control"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M12 10C3 3 21 3 14 12M14 12c10-3 1 13-2 2M12 14c-2 10-12-5-2-2"/></svg><span class="fan-nav-title">Condenser Fan Control</span><span class="fan-nav-short" aria-hidden="true">Fan</span></a>
  </nav>
  <main class="wrap dashboard-grid" id="home">
    <div class="dashboard-main">
    <div id="validation-page">
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero-text">
        <h1 id="hero-title">Ready when you are.</h1>
        <p>One test at a time. Every result saved.</p>
      </div>
      <span id="mode-label" class="pill mock">Mock practice</span>
    </section>

    <div id="notice" class="notice" role="status">${hostedDemo ? 'Opening this browser’s practice notebook...' : 'Connecting to the local evidence service...'}</div>
    <button id="reconnect" data-guide-target="connection" class="secondary-button" type="button" hidden>${hostedDemo ? 'Retry browser storage' : 'Reconnect service'}</button>

    <section id="scenarios" class="section" aria-labelledby="tests-title">
      <div class="section-heading"><h2 id="tests-title">Choose a test</h2></div>
      <div class="scenario-grid">${scenarios.map(s => `
        <button type="button" class="scenario-card" data-scenario="${s.id}" aria-pressed="${s.id === 'T01'}">
          <span class="scenario-symbol">${s.id}</span>
          <strong>${s.name}</strong><span class="card-description">${s.description}</span>
          <span class="card-selection" data-select-label="${s.id}" aria-hidden="true">${s.id === 'T01' ? '&#10003;' : ''}</span>
        </button>`).join('')}
      </div>
    </section>

    <section id="workbench" class="section" aria-labelledby="workbench-title">
      <h2 id="workbench-title" class="sr-only">Workbench</h2>
      <div class="workspace">
        <div class="workflow-panel panel">
          <div class="panel-heading"><span id="selected-test" class="eyebrow">T01 / NORMAL SUPERHEAT</span><span id="run-state" class="state-badge">READY</span></div>
          <div class="run-settings">
            <label data-guide-target="operator">Operator name<input id="operator" type="text" placeholder="Your name" autocomplete="name" maxlength="100"></label>
            <label data-guide-target="mode">Data source<select id="mode"><option value="MOCK">Mock practice</option>${hostedDemo ? '' : '<option value="LIVE">Live controller</option>'}</select></label>
          </div>
          <ol id="steps" class="steps" aria-label="Workflow stages"></ol>
          <div id="instruction-box" class="instruction-box"><div id="guide-art">${mascot('ready')}</div><div class="instruction-copy" aria-live="polite" aria-atomic="true"><span id="step-caption" class="eyebrow">BEFORE YOU START</span><h3 id="guide-headline">Ready for T01?</h3><p id="guide-text"></p><div id="guidance-row" class="guidance-row" data-mood="action"><p class="guidance-speech"><strong>Danffy:</strong> <span id="guidance-cue" class="guidance-cue" role="status"></span></p><button id="show-action" class="guide-button" type="button" hidden>Find control <span aria-hidden="true">&#8599;</span></button></div><details id="error" class="error-details" role="alert" hidden><summary>Technical details</summary><p id="error-detail"></p></details></div></div>
          <div class="run-actions"><button id="start" data-guide-target="start" class="primary-button" type="button">Start T01</button><button id="cancel" class="secondary-button" type="button" hidden>Cancel run</button><button id="confirm-reset" class="secondary-button" type="button" hidden>I performed manual reset</button><button id="retry-save" data-guide-target="save" class="secondary-button" type="button" hidden>Retry save</button></div>
          <p id="persistence" class="fine-print" role="status">No run started. Evidence is stored locally.</p>
          <div id="result" data-guide-target="result" class="result" hidden></div>
        </div>
        <div id="resize-workflow-controls" class="workbench-resizer" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Resize instructions and controls panels" aria-valuemin="300" aria-valuemax="600" aria-valuenow="400" title="Drag to resize panels; use arrow keys to adjust"></div>
        <aside class="panel controls-panel" aria-labelledby="controls-title">
          <div class="panel-heading"><h3 id="controls-title">Virtual controls</h3><span id="quality" class="pill mock">MOCK</span></div>
          <p id="control-note" class="control-note">Practice only: sliders change these pretend readings, not real equipment.</p>
          <fieldset id="mock-controls">
            <legend class="sr-only">Mock input controls</legend>
            <div class="control-group" data-guide-target="temperature"><div class="slider-label"><label for="temperature">Suction temperature</label><span class="value-editor" title="Type an exact value"><input id="temperature-value" type="number" min="-15" max="10" step="0.1" value="-4.0" required aria-label="Suction temperature in degrees Celsius" aria-describedby="temperature-error"><span aria-hidden="true">C</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m10 3 3 3-7 7-4 1 1-4ZM9 4l3 3"/></svg></span></div>
            <input id="temperature" type="range" min="-15" max="10" step="0.1" value="-4" aria-describedby="temperature-hint">
            <div class="range-ends"><span>-15 C</span><span>10 C</span></div><p id="temperature-hint" class="action-hint" hidden></p><p id="temperature-error" class="value-error" role="status" hidden></p></div>
            <div class="control-group" data-guide-target="pressure"><div class="slider-label"><label for="pressure">Evaporating pressure</label><span class="value-editor" title="Type an exact value"><input id="pressure-value" type="number" min="1.84" max="2.70" step="0.01" value="2.25" required aria-label="Evaporating pressure in bar absolute" aria-describedby="pressure-error"><span aria-hidden="true">bar(a)</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m10 3 3 3-7 7-4 1 1-4ZM9 4l3 3"/></svg></span></div>
            <input id="pressure" type="range" min="1.84" max="2.70" step="0.01" value="2.25" aria-describedby="pressure-hint">
            <div class="range-ends"><span>1.84 bar(a)</span><span>2.70 bar(a)</span></div><p id="pressure-hint" class="action-hint" hidden></p><p id="pressure-error" class="value-error" role="status" hidden></p></div>
            <label id="defrost-control" class="switch-row" data-guide-target="defrost" hidden><span>Defrost request<small id="defrost-hint">Only for T03. Switch on once when prompted. Expect continuous telemetry, DEFROST with a 0% valve command, then NORMAL.</small></span><input id="defrost" type="checkbox" role="switch" aria-describedby="defrost-hint"></label>
            <label id="fault-test-control" class="switch-row" hidden><span>Sensor fault request<small>F01: switch on when prompted. After FAULT is observed, switch off without resetting.</small></span><input id="fault-test" type="checkbox" role="switch"></label>
            <button id="reset-inputs" data-guide-target="reset" class="secondary-button reset-button" type="button">Reset all practice controls</button>
            <button id="open-simulations" class="simulations-button" type="button" aria-controls="simulation-panel" aria-expanded="false"><span>Optional problem simulations</span><span aria-hidden="true">&#8599;</span></button>
          </fieldset>
        </aside>
        <div id="resize-controls-simulations" class="workbench-resizer" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Resize controls and simulations panels" aria-valuemin="300" aria-valuemax="600" aria-valuenow="400" title="Drag to resize panels; use arrow keys to adjust" hidden></div>
        <aside id="simulation-panel" class="panel simulation-panel" aria-labelledby="simulation-title" hidden>
          <div class="simulation-heading"><div><span class="eyebrow">OPTIONAL / MOCK ONLY</span><h3 id="simulation-title">Problem simulations</h3></div><button id="close-simulations" class="simulation-close" type="button" aria-label="Close problem simulations"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg></button></div>
          <p class="simulation-description">These switches create a practice failure. Turn them off when you are done, or close this card with the X.</p>
          <fieldset id="simulation-controls" class="simulation-list">
            <legend class="sr-only">Choose a problem to simulate</legend>
            <label class="switch-row" data-guide-target="fault"><span>Controller fault<small id="fault-hint">Simulate a fault or alarm; the test ends with FAIL.</small></span><input id="fault" type="checkbox" role="switch" aria-describedby="fault-hint"></label>
            <label class="switch-row"><span>Lost readings<small id="disconnect-hint">Simulate a connection loss; the test ends with ERROR.</small></span><input id="disconnect" type="checkbox" role="switch" aria-describedby="disconnect-hint"></label>
            <label class="switch-row"><span>Stale readings<small id="freeze-hint">Stop timestamp updates; the test ends with ERROR.</small></span><input id="freeze" type="checkbox" role="switch" aria-describedby="freeze-hint"></label>
          </fieldset>
        </aside>
      </div>
      <section class="telemetry panel" data-guide-target="values" aria-labelledby="telemetry-title"><h3 id="telemetry-title">Controller readings</h3><p id="live-preview-status" class="fine-print" role="status" hidden></p><dl id="values"></dl><details><summary>Sample details</summary><dl id="values-details"></dl><p id="sample-time" class="fine-print">Waiting for a sample.</p><p class="fine-print">Valve command and reported SMV position are controller values, not independent physical position measurements.</p></details></section>
    </section>
    <section class="section" id="evidence" data-guide-target="notebook" aria-labelledby="evidence-title">
      <div class="section-heading"><div><h2 id="evidence-title">Notebook <span id="notebook-count" class="count">0</span></h2><p>${hostedDemo ? 'Saved in this browser.' : 'Live evidence is protected.'}</p></div><div class="notebook-actions"><button id="export-notebook" class="secondary-button" type="button">Export</button><button id="clear-mock" class="text-button" type="button">Clear mock runs</button></div></div>
      <div class="notebook-toolbar"><label class="sr-only" for="history-search">Search notebook</label><input id="history-search" type="search" placeholder="Find a test, operator or run"><label class="sr-only" for="history-source">Filter data source</label><select id="history-source"><option value="ALL">All sources</option><option value="MOCK">Mock only</option>${hostedDemo ? '' : '<option value="LIVE">Live only</option>'}</select><button id="refresh-history" class="text-button" type="button">Refresh</button></div>
      <p id="notebook-status" class="fine-print" role="status"></p>
      <div id="history" class="history panel"><p>No runs yet.</p></div>
    </section>
    </div>
    <section id="condenser-fan-control" class="section" aria-labelledby="fan-title" hidden></section>
    <footer class="site-footer">${hostedDemo ? '<a href="https://github.com/Manish-SDU/Cool_Bench/releases/latest" target="_blank" rel="noopener noreferrer">Download Windows app</a>' : 'Read-only controller connection. Test results are not physical acceptance.'}</footer>
    </div>
  </main>
  <dialog id="help-dialog" aria-labelledby="help-title"><div class="dialog-heading"><h2 id="help-title">A little help.</h2><button id="close-help" class="secondary-button" type="button" autofocus>Done</button></div><p class="dialog-intro">Follow the instruction, then the highlighted control. Optional technical limits are below.</p>${topics.map(t => `<details class="help-topic"><summary>${t.question}</summary><p>${t.answer}</p></details>`).join('')}<details class="help-topic"><summary>Technical test limits (optional)</summary><p id="criteria-summary"></p><div id="config-summary"></div></details></dialog>
  <dialog id="delete-dialog" aria-labelledby="delete-title" aria-describedby="delete-description"><h2 id="delete-title">Delete mock runs?</h2><p id="delete-description"></p><p class="fine-print">This cannot be undone. Live and running tests stay safe.</p><p id="delete-error" class="dialog-error" role="alert" hidden></p><div class="dialog-actions"><button id="backup-selection" class="text-button" type="button">Download backup</button><button id="cancel-delete" class="secondary-button" type="button" autofocus>Keep runs</button><button id="confirm-delete" class="primary-button" type="button">Delete mock runs</button></div></dialog>
`;

element('open-help').onclick = () => element<HTMLDialogElement>('help-dialog').showModal();
element('close-help').onclick = () => element<HTMLDialogElement>('help-dialog').close();
mountFanWorkspace(element('condenser-fan-control'), download);
const simulationPanel = element<HTMLElement>('simulation-panel');
const workspace = element<HTMLElement>('workbench').querySelector<HTMLElement>('.workspace')!;
const openSimulations = element<HTMLButtonElement>('open-simulations');
const resizePairs = [
  { id: 'resize-workflow-controls', left: '.workflow-panel', right: '.controls-panel', leftVar: '--workflow-width', rightVar: '--controls-width', minLeft: 300, minRight: 300 },
  { id: 'resize-controls-simulations', left: '.controls-panel', right: '.simulation-panel', leftVar: '--controls-width', rightVar: '--simulation-width', minLeft: 300, minRight: 240 },
];
function resizeMode(): 'wide' | 'compact' | 'stacked' {
  if (window.matchMedia('(min-width: 1001px)').matches) return 'wide';
  return window.matchMedia('(min-width: 761px)').matches ? 'compact' : 'stacked';
}
let currentResizeMode = resizeMode();
window.addEventListener('resize', () => {
  const nextMode = resizeMode();
  if (nextMode !== currentResizeMode) {
    currentResizeMode = nextMode;
    for (const property of ['--workflow-width', '--controls-width', '--simulation-width']) {
      workspace.style.removeProperty(property);
    }
  }
  if (nextMode !== 'stacked') updateResizeValues(0);
  if (nextMode === 'wide' && !simulationPanel.hidden) updateResizeValues(1);
});
function resizePanels(pairIndex: number, delta: number): void {
  const pair = resizePairs[pairIndex]!;
  const left = workspace.querySelector<HTMLElement>(pair.left)!;
  const right = workspace.querySelector<HTMLElement>(pair.right)!;
  const total = left.getBoundingClientRect().width + right.getBoundingClientRect().width;
  const min = pair.minLeft;
  const max = Math.max(min, total - pair.minRight);
  const nextLeft = Math.min(max, Math.max(min, left.getBoundingClientRect().width + delta));
  const nextRight = total - nextLeft;
  workspace.style.setProperty(pair.leftVar, `${nextLeft}px`);
  workspace.style.setProperty(pair.rightVar, `${nextRight}px`);
  updateResizeValues(pairIndex);
}
function updateResizeValues(pairIndex: number): void {
  const pair = resizePairs[pairIndex]!;
  const left = workspace.querySelector<HTMLElement>(pair.left)!;
  const right = workspace.querySelector<HTMLElement>(pair.right)!;
  const handle = element<HTMLElement>(pair.id);
  const leftWidth = left.getBoundingClientRect().width;
  const total = leftWidth + right.getBoundingClientRect().width;
  handle.setAttribute('aria-valuemin', String(pair.minLeft));
  handle.setAttribute('aria-valuemax', String(Math.round(total - pair.minRight)));
  handle.setAttribute('aria-valuenow', String(Math.round(leftWidth)));
}
resizePairs.forEach((pair, pairIndex) => {
  const handle = element<HTMLElement>(pair.id);
  let lastX = 0;
  handle.onpointerdown = event => {
    if (event.button !== 0) return;
    event.preventDefault();
    lastX = event.clientX;
    workspace.dataset.resizing = 'true';
    handle.setPointerCapture(event.pointerId);
  };
  handle.onpointermove = event => {
    if (!handle.hasPointerCapture(event.pointerId)) return;
    resizePanels(pairIndex, event.clientX - lastX);
    lastX = event.clientX;
  };
  const finishResize = () => { delete workspace.dataset.resizing; };
  handle.onpointerup = finishResize;
  handle.onpointercancel = finishResize;
  handle.onkeydown = event => {
    const step = event.shiftKey ? 48 : 16;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      resizePanels(pairIndex, event.key === 'ArrowRight' ? step : -step);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const left = workspace.querySelector<HTMLElement>(pair.left)!;
      const right = workspace.querySelector<HTMLElement>(pair.right)!;
      const current = left.getBoundingClientRect().width;
      const max = current + right.getBoundingClientRect().width - pair.minRight;
      resizePanels(pairIndex, (event.key === 'Home' ? pair.minLeft : max) - current);
    }
  };
});
if (resizeMode() !== 'stacked') updateResizeValues(0);
function setSimulationPanelOpen(open: boolean, restoreFocus = false): void {
  const workflowPanel = workspace.querySelector<HTMLElement>('.workflow-panel')!;
  const controlsPanel = workspace.querySelector<HTMLElement>('.controls-panel')!;
  const workflowWidth = workflowPanel.getBoundingClientRect().width;
  const controlsWidth = controlsPanel.getBoundingClientRect().width;
  simulationPanel.hidden = !open;
  element('resize-controls-simulations').hidden = !open;
  openSimulations.setAttribute('aria-expanded', String(open));
  workspace.dataset.simulationsOpen = String(open);
  if (window.matchMedia('(min-width: 1001px)').matches) {
    const dividerWidth = 12;
    if (open) {
      const panelSpace = workspace.clientWidth - dividerWidth * 2;
      const simulationWidth = Math.min(360, Math.max(240, panelSpace * 0.28));
      const pairSpace = panelSpace - simulationWidth;
      const workflowShare = workflowWidth / (workflowWidth + controlsWidth);
      workspace.style.setProperty('--workflow-width', `${pairSpace * workflowShare}px`);
      workspace.style.setProperty('--controls-width', `${pairSpace * (1 - workflowShare)}px`);
      workspace.style.setProperty('--simulation-width', `${simulationWidth}px`);
    } else {
      const panelSpace = workspace.clientWidth - dividerWidth;
      const workflowShare = workflowWidth / (workflowWidth + controlsWidth);
      workspace.style.setProperty('--workflow-width', `${panelSpace * workflowShare}px`);
      workspace.style.setProperty('--controls-width', `${panelSpace * (1 - workflowShare)}px`);
      workspace.style.removeProperty('--simulation-width');
    }
  }
  if (resizeMode() !== 'stacked') updateResizeValues(0);
  if (resizeMode() === 'wide' && open) updateResizeValues(1);
  if (!open && restoreFocus) openSimulations.focus();
}
openSimulations.onclick = () => setSimulationPanelOpen(true);
element('close-simulations').onclick = () => setSimulationPanelOpen(false, true);
function markNavigation(): void {
  const fanPage = location.hash === '#condenser-fan-control' || location.hash === '#fan-project';
  element('validation-page').hidden = fanPage;
  element('condenser-fan-control').hidden = !fanPage;
  document.title = fanPage ? 'COOL-BENCH | Condenser Fan Control' : 'COOL-BENCH | Guided validation';
  document.querySelectorAll<HTMLAnchorElement>('.topnav a').forEach(link => {
    link.hidden = link.hasAttribute('data-fan-back') ? !fanPage : fanPage && link.hash !== '#condenser-fan-control';
    if (link.hash === (fanPage ? '#condenser-fan-control' : location.hash || '#scenarios')) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  });
}
window.addEventListener('hashchange', markNavigation);
markNavigation();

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
function setHtml(id: string, html: string): void {
  const node = element(id);
  // Cache the input, since browsers normalize entities when reading innerHTML.
  if (node.dataset.content !== html) {
    node.innerHTML = html;
    node.dataset.content = html;
  }
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function showError(error: unknown): void {
  const detail = errorMessage(error);
  setText('error-detail', detail);
  element('error').hidden = false;
}
function clearError(): void {
  const details = element<HTMLDetailsElement>('error');
  details.hidden = true;
  details.open = false;
}
async function api<T>(path: string, value?: unknown): Promise<T> {
  if (demoStore) return demoStore.request(path, value) as T;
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
let mode: Mode = !hostedDemo && new URLSearchParams(location.search).get('mode') === 'LIVE' ? 'LIVE' : 'MOCK';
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
let notebookBusy = false;
let pendingDeletion: string[] = [];
type RunSummary = Pick<Run, 'run_id' | 'scenario' | 'mode' | 'operator' | 'started_at' | 'ended_at' | 'status' | 'reason' | 'official_acceptance'>;

function running(): boolean { return workflow?.run.status === 'RUNNING'; }
function waitingForLiveData(): boolean {
  if (mode !== 'LIVE') return false;
  if (!sample || sample.transport_quality !== 'LIVE_VALID') return true;
  const age = Date.now() - Date.parse(sample.sample_received_at);
  return age < -500 || age > config.max_sample_age_ms;
}
function blockedByInterrupted(): boolean {
  return history.some(run => run.status === 'RUNNING' && run.run_id !== workflow?.run.run_id);
}
function awaitingFinalSave(): boolean {
  return workflow !== null && workflow.run.status !== 'RUNNING' && savedTerminalId !== workflow.run.run_id;
}

function invalidControl(): HTMLInputElement | null {
  return mode === 'MOCK' ? document.querySelector<HTMLInputElement>('.value-editor input[aria-invalid="true"]') : null;
}

function renderWorkflow(): void {
  element('fan-v1-running').hidden = !running();
  const scenario = scenarios.find(s => s.id === selected)!;
  const active = running();
  element('defrost-control').hidden = selected !== 'T03' || mode !== 'MOCK';
  element('fault-test-control').hidden = selected !== 'F01' || mode !== 'MOCK';
  element('confirm-reset').hidden = !active || selected !== 'F01' || workflow?.stage !== 'RESET';
  element<HTMLButtonElement>('confirm-reset').disabled = busy;
  element('steps').dataset.status = workflow?.run.status.toLowerCase() ?? 'ready';
  element('selected-test').textContent = `${selected} / ${scenario.name.toUpperCase()}`;
  setText('run-state', saveFailed ? 'NOT SAVED' : workflow?.run.status ?? 'READY');
  element('run-state').className = `state-badge ${workflow?.run.status.toLowerCase() ?? ''}`;
  const labels = selected === 'T01' ? ['Set inputs', 'Observe', 'Result']
    : selected === 'T02' ? ['Baseline', 'Raise temperature', 'Response', 'Result']
      : selected === 'F01' ? ['Baseline', 'Fault', 'Remove fault', 'Manual reset', 'Recovery', 'Result']
        : ['Baseline', 'Request', 'Defrost', 'Recovery', 'Result'];
  const stage = workflow?.stage;
  let index = 0;
  if (stage === 'COMPLETE') index = labels.length - 1;
  else if (selected === 'T01') index = active ? 1 : 0;
  else if (stage === 'STIMULUS') index = 1;
  else if (stage === 'RESPONSE' || stage === 'DEFROST') index = 2;
  else if (stage === 'FAULT') index = 2;
  else if (stage === 'RESET') index = 3;
  else if (stage === 'RECOVERY') index = selected === 'F01' ? 4 : 3;
  const steps = labels.map((label, i) => `<li ${i === index ? 'aria-current="step"' : ''} class="${i < index ? 'done' : ''}"><span>${i < index ? '&#10003;' : i + 1}</span>${label}</li>`).join('');
  setHtml('steps', steps);
  const caption = workflow?.stage === 'COMPLETE' ? 'YOUR RESULT' : workflow?.stage ?? 'BEFORE YOU START';
  setHtml('step-caption', workflow?.stage === 'COMPLETE'
    ? caption
    : `<span class="danffy-name">DANFFY</span> / ${escape(caption)}`);
  setText('criteria-summary', `Baseline hold ${config.baseline_hold_ms / 1000} s; temperature tolerance +/- ${config.temperature_tolerance_c} C; pressure +/- ${config.pressure_tolerance_bar} bar; SH reference +/- ${config.sh_tolerance_k} K.`);
  element<HTMLButtonElement>('start').disabled = active || busy || !healthy || saveFailed || awaitingFinalSave() || blockedByInterrupted() || invalidControl() !== null || !element<HTMLInputElement>('operator').value.trim() || waitingForLiveData();
  setText('start', workflow && !active ? `Run ${selected} again` : `Start ${selected}`);
  element('start').hidden = active;
  element<HTMLButtonElement>('cancel').disabled = !active || busy;
  element('cancel').hidden = !active;
  element<HTMLInputElement>('operator').disabled = active || busy;
  element<HTMLSelectElement>('mode').disabled = hostedDemo || active || busy || saveFailed || awaitingFinalSave();
  document.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach(button => {
    button.disabled = active || busy || saveFailed || awaitingFinalSave();
    button.setAttribute('aria-pressed', String(button.dataset.scenario === selected));
    const label = button.querySelector('[data-select-label]');
    if (label) label.textContent = button.dataset.scenario === selected ? '\u2713' : '';
  });
  element('retry-save').hidden = !saveFailed;
  element<HTMLButtonElement>('retry-save').disabled = busy;
  const result = element('result');
  result.hidden = !workflow || workflow.run.status === 'RUNNING';
  if (workflow && workflow.run.status !== 'RUNNING' && renderedResultId !== workflow.run.run_id) {
    const run = workflow.run;
    result.dataset.verdict = run.status.toLowerCase();
    result.innerHTML = `<div class="result-heading"><strong class="verdict ${run.status.toLowerCase()}">${escape(run.status)}</strong><span>${run.mode === 'MOCK' ? 'PRACTICE RESULT' : run.samples.some(reading => reading.SIMULATION_MODE === true) ? 'CONTROLLER SIMULATOR / NOT PHYSICAL ACCEPTANCE' : 'CONTROLLER TEST / REVIEW REQUIRED'}</span></div>
      ${run.status === 'ERROR' ? `<details class="result-reason"><summary>Why this run stopped</summary><p>${escape(run.reason)}</p></details>` : `<p>${escape(run.reason)}</p>`}${run.checks.length ? `<details class="result-checks" ${run.status === 'FAIL' ? 'open' : ''}><summary>${run.checks.filter(check => check.passed).length} of ${run.checks.length} checks passed</summary><ul class="check-list">${run.checks.map(check => `<li><span class="${check.passed ? 'check-pass' : 'check-fail'}">${check.passed ? '&#10003;' : '&#215;'}</span><div><strong>${escape(check.name)}</strong><small>${escape(check.reason)}</small></div></li>`).join('')}</ul></details>` : ''}
      <div class="result-actions"><button class="secondary-button" type="button" id="export-json">Download JSON</button><button class="text-button" type="button" id="export-csv">Download samples CSV</button></div><p class="fine-print mono">Run ${escape(run.run_id)}</p>`;
    element('export-json').onclick = () => downloadRun(run);
    element('export-csv').onclick = () => downloadSamples(run);
    renderedResultId = run.run_id;
  }
  renderGuide();
  renderHighlights();
  renderNotebookActions();
}

function renderHighlights(): void {
  let targets: string[] = [];
  let cue = '';
  let observing = false;
  let action = 'Find control';
  const hints: Record<string, string> = {};
  if (saveFailed) {
    targets = ['save'];
    cue = 'Save your evidence before continuing';
    action = 'Go to save';
  } else if (!healthy) {
    targets = ['connection'];
    cue = hostedDemo ? 'Allow browser storage, then retry' : 'Reconnect after starting the server';
    action = 'Go to reconnect';
  } else if (blockedByInterrupted()) {
    targets = ['notebook'];
    cue = 'Close the unfinished run in your notebook';
    action = 'Open notebook';
    observing = true;
  } else if (invalidControl()) {
    targets = [invalidControl()!.id.replace('-value', '')];
    cue = 'Check the typed value';
    action = 'Fix value';
  } else {
    if (workflow && !running()) {
      const recovery = recoveryGuide(workflow.run.reason, mode);
      const needsReset = (workflow.run.status === 'ERROR' || workflow.run.status === 'FAIL') && recovery.target === 'reset';
      targets = [needsReset ? 'reset' : 'result'];
      observing = targets[0] === 'result';
      cue = workflow.run.status === 'PASS' ? 'Checks complete. Your result is below.' : 'Review before your next run';
      action = targets[0] === 'reset' ? 'Go to reset' : 'View result';
    } else if (waitingForLiveData()) {
      targets = ['values'];
      cue = 'Waiting for fresh controller data; check the adapter';
      action = 'View readings';
      observing = true;
    } else if (!workflow) {
      const named = element<HTMLInputElement>('operator').value.trim().length > 0;
      targets = [named ? 'start' : 'operator'];
      cue = named ? 'All set. Start when ready.' : 'First, add your name';
    } else if (mode === 'LIVE') {
      targets = ['values'];
      cue = 'Use the physical bench controls';
      observing = true;
      action = 'View readings';
    } else if (selected === 'F01' && ['STIMULUS', 'RESPONSE', 'FAULT', 'RESET', 'RECOVERY'].includes(workflow.stage)) {
      targets = ['values'];
      cue = workflow.run.reason;
      observing = true;
      action = 'View readings';
    } else if (workflow.stage === 'STIMULUS') {
      targets = [selected === 'T02' ? 'temperature' : 'defrost'];
      cue = 'Your turn';
      action = selected === 'T02' ? 'Find slider' : 'Find switch';
      hints.temperature = config.v1 ? 'YOUR TURN / Set +1 C +/- 0.5 C. Keep pressure steady.'
        : `YOUR TURN / Raise by at least ${config.high_temperature_step_c} C. Keep pressure steady.`;
    } else if (workflow.stage === 'RESPONSE' && selected === 'T03') {
      targets = ['values'];
      cue = 'Waiting for the controller to enter DEFROST';
      observing = true;
      action = 'View readings';
    } else if (workflow.stage === 'DEFROST') {
      targets = ['values'];
      cue = 'Observing DEFROST with the valve command at 0%';
      observing = true;
      action = 'View readings';
    } else if (workflow.stage === 'RECOVERY' && selected === 'T03') {
      targets = ['values'];
      cue = 'Fresh NORMAL telemetry returned. Keep observing.';
      observing = true;
      action = 'View readings';
    } else if (workflow.stage === 'BASELINE') {
      if (Math.abs(simulator.temperature - config.target_temperature_c) > config.temperature_tolerance_c) targets.push('temperature');
      if (Math.abs(simulator.pressure - config.target_pressure_bar) > config.pressure_tolerance_bar) targets.push('pressure');
      if (simulator.defrost) targets.push('defrost');
      if (simulator.fault) targets.push('fault');
      cue = targets.length ? 'Match the baseline inputs' : 'Inputs set. Checking stability...';
      hints.temperature = `SET BASELINE / Bring to ${config.target_temperature_c} C.`;
      hints.pressure = `SET BASELINE / Bring to ${config.target_pressure_bar} bar(a).`;
      if (!targets.length) { targets = ['values']; observing = true; }
      action = observing ? 'View readings' : 'Find input';
    } else {
      targets = ['values'];
      cue = 'Inputs set. Keep them steady.';
      observing = true;
      action = 'View readings';
    }
  }
  document.querySelectorAll<HTMLElement>('[data-guide-target]').forEach(node => {
    const targeted = targets.includes(node.dataset.guideTarget ?? '');
    node.classList.toggle('guided-focus', targeted && !observing);
    node.classList.toggle('guide-observe', targeted && observing);
    node.dataset.guideActive = String(targeted);
  });
  for (const id of ['temperature', 'pressure']) {
    const visible = targets.includes(id) && Boolean(hints[id]);
    element(`${id}-hint`).hidden = !visible;
    if (visible) setText(`${id}-hint`, hints[id]!);
  }
  setText('defrost-hint', targets.includes('defrost')
    ? workflow?.stage === 'BASELINE'
      ? 'BASELINE / Switch off to continue'
      : 'YOUR TURN / Switch on once; observe DEFROST, 0% valve command, then NORMAL'
    : 'One press starts one T03 cycle');
  setText('guidance-cue', cue);
  element('guidance-row').hidden = targets.includes('operator') && cue === 'First, add your name';
  element('guidance-cue').dataset.state = observing ? 'observing' : 'action';
  const attention = saveFailed || !healthy || blockedByInterrupted() || invalidControl() !== null
    || waitingForLiveData() || workflow?.run.status === 'ERROR' || workflow?.run.status === 'FAIL';
  element('guidance-row').dataset.mood = attention ? 'attention' : workflow?.run.status === 'PASS'
    ? 'success' : observing ? running() ? 'watching' : 'ready' : 'action';
  setHtml('show-action', `${escape(action)} <span aria-hidden="true">&#8599;</span>`);
  const actionIsAlreadyVisible = targets.includes('operator') || targets.includes('start');
  element('show-action').hidden = targets.length === 0 || actionIsAlreadyVisible;
  if (targets.includes('fault')) {
    if (simulationPanel.hidden) setSimulationPanelOpen(true);
  }
}

function guidance(): [Scene, string, string] {
  const c = config;
  if (saveFailed) return ['repair', 'Save before you leave.', 'Download JSON below as a backup, then retry saving.'];
  if (!healthy) return hostedDemo
    ? ['repair', 'Browser storage is unavailable.', 'Allow storage for this site and reconnect. If storage is full, export existing runs before clearing space. Nothing is saved to a shared server.']
    : ['repair', 'The service is offline.', 'Start it with npm start, then reconnect here.'];
  if (blockedByInterrupted()) return ['repair', 'There’s an unfinished run.', 'Close the interrupted run in the notebook before starting another.'];
  if (!workflow && waitingForLiveData()) return ['repair', 'Waiting for controller readings.', 'Start the app and adapter together with menu option 4. Tests become available when fresh live data arrives. No approval file is required.'];
  const invalid = invalidControl();
  if (invalid) return [invalid.id.startsWith('temperature') ? 'temperature' : 'pressure', 'Check the typed value.', 'Use the range shown beside the control. Escape restores the last applied value.'];
  if (!workflow) {
    const intro: Record<Scenario, string> = {
      T01: `Set ${c.target_temperature_c} C and ${c.target_pressure_bar} bar(a), with requests off. I’ll check the steady superheat.`,
      T02: 'Start at the baseline. I’ll tell you when to raise the temperature and watch the valve respond.',
      T03: 'Start with requests off. I’ll tell you when to request defrost once, then check DEFROST, the 0% valve command and NORMAL recovery.',
      F01: 'Start NORMAL with requests off. Apply a sensor fault, remove it without resetting and verify FAULT stays latched. Then perform and confirm manual reset. The app records your confirmation, not a guaranteed reset pulse.',
    };
    return ['ready', `Let’s check ${selected === 'T03' ? 'defrost' : 'superheat'}.`, intro[selected]];
  }
  const run = workflow.run;
  if (run.status === 'PASS') return ['success', 'That’s a pass.', run.mode === 'MOCK' ? 'Practice complete. Review the checks below or try another test.' : 'Review the live evidence below. Formal acceptance still needs three consecutive passes and team review.'];
  if (run.status === 'FAIL' || run.status === 'ERROR') {
    if (savedTerminalId === run.run_id && /evidence persistence failed/i.test(run.reason)) {
      return ['ready', 'Your evidence is saved.', 'The interrupted test could not be judged. Start a new run when ready.'];
    }
    const recovery = recoveryGuide(run.reason, mode);
    return ['repair', recovery.title, recovery.instruction];
  }
  if (run.status === 'ABORTED') return ['ready', 'Stopped, as requested.', 'The partial result is in your notebook. Start again whenever you’re ready.'];
  if (selected === 'F01' && workflow.stage !== 'BASELINE') {
    return ['waiting', workflow.stage === 'RESET' ? 'Perform and confirm manual reset.' : 'Checking fault recovery.', workflow.run.reason];
  }
  const tips: Record<string, [Scene, string, string]> = {
    BASELINE: [Math.abs(simulator.pressure - c.target_pressure_bar) > c.pressure_tolerance_bar && mode === 'MOCK' ? 'pressure' : 'waiting', 'Set it. Then hold steady.', `${c.target_temperature_c} C, ${c.target_pressure_bar} bar(a), requests off. Hold for ${c.baseline_hold_ms / 1000} seconds.`],
    STIMULUS: selected === 'T02'
      ? ['temperature', 'Turn up the temperature.', c.v1 ? 'Set suction temperature to +1 C +/- 0.5 C. Keep pressure fixed.' : `Raise suction temperature by at least ${c.high_temperature_step_c} C. Keep pressure fixed.`]
      : ['defrost', 'Request one defrost cycle.', 'Turn Defrost request on once. Telemetry should remain available throughout defrost.'],
    RESPONSE: selected === 'T02'
      ? ['response', 'Watching the valve respond.', `Hold the inputs steady. The controller has ${c.high_response_timeout_ms / 1000} seconds to respond.`]
      : ['waiting', 'Waiting for DEFROST.', `After the request, the controller should enter DEFROST within ${c.defrost_entry_timeout_ms / 1000} seconds.`],
    DEFROST: ['defrost', 'Watching the defrost sequence.', `The valve command must stay at 0% through active defrost and drip-off, with fresh state, valve, alarm, sensor-validity, suction-temperature and pressure data. T_SAT and SH may be unavailable in DEFROST; their availability is still being confirmed. Expect NORMAL after ${c.defrost_duration_ms / 1000} seconds (+/- ${c.defrost_tolerance_ms / 1000} seconds). SH control is not judged during DEFROST.`],
    RECOVERY: ['waiting', 'Back to normal.', `Fresh NORMAL telemetry returned and normal valve control should resume. I’m watching it for another ${c.recovery_hold_ms / 1000} seconds to check SH and valve recovery.`],
  };
  return tips[workflow.stage] ?? ['repair', 'Check the run.', run.reason];
}

function renderGuide(): void {
  const [scene, defaultHeadline, defaultText] = guidance();
  const needsName = !workflow && !element<HTMLInputElement>('operator').value.trim()
    && healthy && !saveFailed && !blockedByInterrupted() && invalidControl() === null
    && !waitingForLiveData();
  const headline = needsName ? 'First, add your name.' : defaultHeadline;
  const text = needsName ? 'Then choose a test and press Start. I’ll guide you through the steps.' : defaultText;
  element('instruction-box').dataset.tone = saveFailed || !healthy || blockedByInterrupted() || workflow?.run.status === 'ERROR' || workflow?.run.status === 'FAIL'
    ? 'attention' : workflow?.run.status === 'PASS' ? 'success' : running() ? 'active' : 'ready';
  setHtml('guide-art', mascot(scene));
  setText('guide-headline', headline);
  setText('guide-text', text);
  element('reconnect').hidden = healthy;
  if (healthy) element('notice').hidden = true;
}

function renderConfig(): void {
  element('mode-label').textContent = hostedDemo ? 'Mock only' : mode === 'MOCK' ? 'Mock practice' : 'Controller test / read-only';
  element('mode-label').className = `pill ${mode === 'MOCK' ? 'mock' : ''}`;
  element('notice').textContent = mode === 'MOCK'
    ? 'Practice mode. No hardware connected.'
    : 'Controller tests are open. Use the controller or bench controls; this app only reads telemetry.';
  element('notice').hidden = healthy;
  element<HTMLFieldSetElement>('mock-controls').disabled = mode === 'LIVE';
  element<HTMLFieldSetElement>('simulation-controls').disabled = mode === 'LIVE';
  element('controls-title').textContent = mode === 'MOCK' ? 'Virtual controls' : 'Physical controls';
  element('control-note').textContent = mode === 'MOCK'
    ? 'Practice only: sliders change these pretend readings, not real equipment.'
    : 'Use the physical bench controls. No hardware writes.';
  element('config-summary').innerHTML = `
    <p><strong>${escape(config.id)}</strong> / baseline ${escape(config.baseline_id)}</p>
    <p>Reference: ${escape(config.reference_id)}. Pressure: ${escape(config.pressure_unit)}. App: ${escape(config.controller_app_version)}.</p>
    <p>${config.approval ? `Approved by ${escape(config.approval.approved_by)} at ${escape(config.approval.approved_at)}.` : config.v1 ? 'JP V1.0 numerical rules with Markel’s supplied reference. Controller/setup approval and physical acceptance remain outstanding. Mock results are practice only.' : 'Legacy draft numerical criteria.'}</p>
    ${config.v1 ? `<p>Valve command = clamp(${config.v1.valve_gain_pct_per_k} x (SH - ${config.v1.valve_setpoint_k}), 0, 100), tolerance +/- ${config.v1.valve_tolerance_pct} percentage points. DEFROST/FAULT: 0 +/- ${config.v1.closed_valve_tolerance_pct} points. T01 stability: SH peak-to-peak ${config.v1.normal_sh_variation_k} K, valve ${config.v1.normal_valve_variation_pct} points.</p>` : ''}
    <p>T02: ${config.v1 ? '+1 C +/- 0.5 C, pressure variation at most 0.05 bar' : `temperature step &ge; ${config.high_temperature_step_c} C`}, SH rise &ge; ${config.high_sh_increase_k} K, valve rise &ge; ${config.high_valve_increase_pct} percentage points within ${config.high_response_timeout_ms / 1000} s. Expected opening uses actual SH, not a fixed 48-50% band.</p>
    <p>T03: one defrost request; NORMAL → DEFROST within ${config.defrost_entry_timeout_ms / 1000} s → NORMAL after ${config.defrost_duration_ms / 1000} s +/- ${config.defrost_tolerance_ms / 1000} s. Fresh state, command, alarm, sensor validity, suction temperature and pressure remain required. SH/T_SAT may be unavailable only in DEFROST; SH regulation is not judged there. DEFROST command: 0 +/- ${config.v1?.closed_valve_tolerance_pct ?? 0} percentage points. Recovery observes current regulation, not the previous opening. This validates reported state and command, not physical valve movement.</p>
    <p>V1 recovery: 5 continuous seconds of NORMAL, inactive defrost, valid sensors, no fault/alarm and proportional regulation at the current SH. A latched defrost request may remain true.</p>
    <p>F01 guides fault input, removal while FAULT remains latched, operator-confirmed manual reset and 5-second recovery. The confirmation is stored as an operator statement; a short reset pulse need not be sampled. No PLC writes are made.</p>`;
}

function renderSample(): void {
  const values: [string, string][] = sample ? [
    ['Suction', format(sample.T_SUCTION, 'C')], ['Pressure', format(sample.P_EVAP, 'bar(a)')],
    ['Saturation', format(sample.T_SAT, 'C')], ['Superheat', format(sample.SH, 'K')],
    ['Valve command', format(sample.VALVE_CMD, '%')], ['State', sample.STATE],
  ] : [['Telemetry', 'Unavailable']];
  setHtml('values', values.map(([name, value]) => `<div><dt>${name}</dt><dd>${escape(value)}</dd></div>`).join(''));
  const details = sample ? [
    ['Sensor valid', String(sample.SENSOR_VALID)], ['Alarm active', String(sample.ALARM_ACTIVE)],
    ['Defrost request', String(sample.DEFROST_REQUEST)], ['Fault request', String(sample.FAULT_REQUEST)],
    ['Defrost active', readableBoolean(sample.DEFROST_ACTIVE ?? null)], ['Reset request', readableBoolean(sample.RESET_REQUEST ?? null)],
    ['Heartbeat', sample.HEARTBEAT == null ? 'Unavailable' : String(sample.HEARTBEAT)],
    ['Reported SMV position', format(sample.SMV_POS, '%')], ['SMV enabled', readableBoolean(sample.SMV_ENABLED)],
    ['SMV configuration error', readableBoolean(sample.SMV_CONFIG_ERROR)],
    ['Physical sensor valid', readableBoolean(sample.PHYSICAL_SENSOR_VALID)],
    ['Controller simulation mode', readableBoolean(sample.SIMULATION_MODE)],
  ] : [];
  setHtml('values-details', details.map(([name, value]) => `<div><dt>${name}</dt><dd>${escape(value)}</dd></div>`).join(''));
  const stale = sample && (Date.now() - Date.parse(sample.sample_received_at) > config.max_sample_age_ms
    || Date.now() - Date.parse(sample.sample_received_at) < -500);
  element('live-preview-status').hidden = mode !== 'LIVE';
  setText('live-preview-status', sample && !stale && sample.transport_quality === 'LIVE_VALID'
    ? `Live data reached this browser. APP_VERSION: ${sample.APP_VERSION}. Heartbeat: ${sample.HEARTBEAT ?? 'unavailable'}. Source: ${sample.SIMULATION_MODE === true ? 'controller simulator' : sample.SIMULATION_MODE === false ? 'physical controller' : 'simulation mode unreported'}. Tests are available without approval; results are not physical acceptance.`
    : 'No fresh LIVE_VALID telemetry in this browser. Choose menu 4 to start the local app and adapter together, or keep menus 1 and 3 open. Check the adapter for publishing errors.');
  element('quality').textContent = stale ? 'STALE' : sample?.transport_quality ?? 'DISCONNECTED';
  element('sample-time').textContent = sample ? `Received ${new Date(sample.sample_received_at).toLocaleTimeString()} / ${sample.APP_VERSION}` : 'No usable telemetry. Start is blocked without a service connection.';
}

function format(value: number | null, unit: string): string {
  return value === null ? 'Unknown' : `${value.toFixed(2)} ${unit}`;
}

function readableBoolean(value: boolean | null): string {
  return value === null ? 'Unavailable' : String(value);
}

async function refreshHistory(): Promise<void> {
  history = await api<RunSummary[]>('/api/runs');
  element('run-count').textContent = String(history.length);
  renderHistory();
}

function visibleRuns(): RunSummary[] {
  const query = element<HTMLInputElement>('history-search').value.trim().toLowerCase();
  const source = element<HTMLSelectElement>('history-source').value;
  return history.filter(run => (source === 'ALL' || run.mode === source) &&
    `${run.scenario} ${run.operator} ${run.run_id} ${run.status}`.toLowerCase().includes(query));
}

function cleanableRuns(): RunSummary[] {
  return history.filter(run => run.mode === 'MOCK' && run.status !== 'RUNNING');
}

function canCleanNotebook(): boolean {
  return healthy && !running() && !busy && !saveFailed && !awaitingFinalSave() && !notebookBusy;
}

function renderNotebookActions(): void {
  element<HTMLButtonElement>('clear-mock').disabled = !canCleanNotebook() || cleanableRuns().length === 0;
  element<HTMLButtonElement>('export-notebook').disabled = notebookBusy || visibleRuns().length === 0;
  document.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach(button => { button.disabled = !canCleanNotebook(); });
}

function renderHistory(): void {
  const visible = visibleRuns();
  setText('notebook-count', visible.length === history.length ? String(history.length) : `${visible.length} / ${history.length}`);
  element('history').innerHTML = visible.length === 0
    ? `<div class="empty-state"><strong>${history.length ? 'No matching runs.' : 'A fresh notebook.'}</strong><p>${history.length ? 'Try another search or show all sources.' : 'Your first result will appear here.'}</p>${history.length ? '<button id="clear-filters" class="text-button" type="button">Clear filters</button>' : ''}</div>`
    : `<div class="table-scroll"><table><thead><tr><th>Test / run</th><th>Operator</th><th>Started</th><th>Source</th><th>Result</th><th>Actions</th></tr></thead><tbody>${visible.map(run => `<tr>
      <td><strong>${escape(run.scenario)}</strong><small class="mono">${escape(run.run_id.slice(0, 8))}</small></td><td>${escape(run.operator)}</td><td>${escape(new Date(run.started_at).toLocaleString())}</td>
      <td><span class="pill ${run.mode === 'MOCK' ? 'mock' : ''}">${escape(run.mode)}</span></td><td><span class="verdict ${run.status.toLowerCase()}">${escape(run.status)}</span></td>
      <td><div class="row-actions"><button type="button" class="text-button" data-download="${escape(run.run_id)}" aria-label="Download ${escape(run.scenario)} run ${escape(run.run_id.slice(0, 8))}">JSON</button>${run.mode === 'MOCK' && run.status !== 'RUNNING' ? `<button type="button" class="text-button delete-button" data-delete="${escape(run.run_id)}" aria-label="Delete mock ${escape(run.scenario)} run ${escape(run.run_id.slice(0, 8))}">Delete</button>` : run.mode === 'LIVE' ? '<span class="protected-label" title="Live evidence cannot be deleted">Protected</span>' : ''}${run.status === 'RUNNING' && run.run_id !== workflow?.run.run_id ? `<button type="button" class="text-button" data-abort="${escape(run.run_id)}">Close interrupted run</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>`;
  const clearFilters = document.getElementById('clear-filters');
  if (clearFilters) clearFilters.onclick = () => {
    element<HTMLInputElement>('history-search').value = '';
    element<HTMLSelectElement>('history-source').value = 'ALL';
    renderHistory();
    element('history-search').focus();
  };
  document.querySelectorAll<HTMLButtonElement>('[data-download]').forEach(button => {
    button.onclick = () => { void api<Run>(`/api/runs/${button.dataset.download}`).then(downloadRun).catch(showError); };
  });
  document.querySelectorAll<HTMLButtonElement>('[data-abort]').forEach(button => {
    button.onclick = () => {
      void api(`/api/runs/${button.dataset.abort}/abort`, {}).then(refreshHistory).then(renderWorkflow).catch(showError);
    };
  });
  document.querySelectorAll<HTMLButtonElement>('[data-delete]').forEach(button => {
    button.onclick = () => requestDeletion([button.dataset.delete!]);
  });
  renderNotebookActions();
}

function requestDeletion(identifiers: string[]): void {
  if (!canCleanNotebook() || identifiers.length === 0) return;
  pendingDeletion = identifiers;
  setText('backup-selection', 'Download backup');
  setText('delete-description', `${identifiers.length === 1 ? 'This completed mock run' : `These ${identifiers.length} completed mock runs`} will be permanently removed from this computer.`);
  element('delete-error').hidden = true;
  element<HTMLDialogElement>('delete-dialog').showModal();
}

async function exportNotebook(identifiers: string[]): Promise<void> {
  const runs = await Promise.all(identifiers.map(id => api<Run>(`/api/runs/${id}`)));
  download(`COOL-BENCH-notebook-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
    JSON.stringify({ exported_at: new Date().toISOString(), runs }, null, 2), 'application/json');
}

async function deleteMockRuns(): Promise<void> {
  if (!canCleanNotebook() || pendingDeletion.length === 0) return;
  busy = true;
  notebookBusy = true;
  renderWorkflow();
  for (const id of ['confirm-delete', 'cancel-delete', 'backup-selection']) element<HTMLButtonElement>(id).disabled = true;
  setText('confirm-delete', 'Deleting...');
  try {
    const result = await api<{ deleted: string[] }>('/api/runs/delete-mock', { run_ids: pendingDeletion, confirmed: true });
    if (workflow && result.deleted.includes(workflow.run.run_id)) {
      workflow = null;
      savedTerminalId = null;
      renderedResultId = null;
      setText('persistence', 'Ready for a new run.');
    }
    await refreshHistory();
    element<HTMLDialogElement>('delete-dialog').close();
    setText('notebook-status', `Deleted ${result.deleted.length} mock ${result.deleted.length === 1 ? 'run' : 'runs'}.`);
    element('history-search').focus();
  } catch (error) {
    setText('delete-error', errorMessage(error));
    element('delete-error').hidden = false;
    try { await refreshHistory(); } catch (refreshError) { showError(refreshError); }
  } finally {
    busy = false;
    notebookBusy = false;
    for (const id of ['confirm-delete', 'cancel-delete', 'backup-selection']) element<HTMLButtonElement>(id).disabled = false;
    setText('confirm-delete', 'Delete mock runs');
    renderWorkflow();
  }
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
    element('persistence').textContent = `${snapshot.status === 'RUNNING' ? 'Checkpoint saved' : 'Final evidence saved'} ${hostedDemo ? 'in this browser' : 'locally'} at ${new Date(lastSaved).toLocaleTimeString()}.`;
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
    healthy = true;
    config = mode === 'LIVE' && liveConfig ? liveConfig : structuredClone(DEMO_CRITERIA);
    await refreshHistory();
    clearError();
    renderConfig();
  } catch (error) {
    healthy = false;
    showError(hostedDemo ? `Demo notebook is unavailable: ${errorMessage(error)} Allow browser storage or export and free space before retrying.`
      : `Local service is not ready: ${errorMessage(error)} Start it with "python -m server".`);
    element('notice').textContent = hostedDemo ? 'Browser notebook unavailable. Starting a run is disabled; no data was saved to a server.'
      : 'Evidence service unavailable or configuration invalid. Starting a run is disabled.';
    element('notice').hidden = false;
  }
  renderWorkflow();
}

async function start(): Promise<void> {
  if (element<HTMLButtonElement>('start').disabled) return;
  try {
    if (mode === 'LIVE') {
      config = liveTestCriteria(liveConfig, sample, Date.now());
      renderConfig();
    }
    workflow = new Workflow(selected, mode, element<HTMLInputElement>('operator').value, config, Date.now(), crypto.randomUUID());
    savedTerminalId = null;
    busy = true;
    clearError();
    renderWorkflow();
    await saveEvidence();
    await refreshHistory();
  } catch (error) { showError(error); }
  finally { busy = false; renderWorkflow(); }
}

element('start').onclick = () => { void start(); };
element('confirm-reset').onclick = () => {
  try {
    if (mode === 'MOCK') simulator.resetFault();
    workflow?.confirmManualReset(Date.now());
    renderWorkflow();
  } catch (error) { showError(error); }
};
element('operator').oninput = renderWorkflow;
element('show-action').onclick = () => {
  const target = document.querySelector<HTMLElement>('[data-guide-active="true"]');
  if (!target) return;
  target.scrollIntoView({ block: 'center' });
  const invalid = invalidControl();
  const control = invalid && target.contains(invalid) ? invalid
    : target.querySelector<HTMLElement>('input[type="range"], button, select') ?? target.querySelector<HTMLElement>('input') ?? target;
  if (!control.matches('input, button, select')) control.tabIndex = -1;
  control.focus({ preventScroll: true });
  target.classList.remove('guide-located');
  requestAnimationFrame(() => { target.classList.add('guide-located'); });
};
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
    if (!saveFailed) clearError();
  }).catch(showError).finally(() => { busy = false; renderWorkflow(); });
};
element('reconnect').onclick = () => { void connect(); };
element('refresh-history').onclick = () => { void refreshHistory().then(renderWorkflow).catch(showError); };
element('history-search').oninput = renderHistory;
element('history-source').onchange = renderHistory;
element('clear-mock').onclick = () => requestDeletion(cleanableRuns().map(run => run.run_id));
element('cancel-delete').onclick = () => element<HTMLDialogElement>('delete-dialog').close();
element<HTMLDialogElement>('delete-dialog').oncancel = event => { if (notebookBusy) event.preventDefault(); };
element<HTMLDialogElement>('delete-dialog').onclose = () => {
  if (!element<HTMLDialogElement>('delete-dialog').open) pendingDeletion = [];
};
element('confirm-delete').onclick = () => { void deleteMockRuns(); };
async function downloadNotebookSelection(identifiers: string[], fromDialog: boolean): Promise<void> {
  if (notebookBusy || identifiers.length === 0) return;
  notebookBusy = true;
  renderNotebookActions();
  for (const id of ['confirm-delete', 'cancel-delete', 'backup-selection']) element<HTMLButtonElement>(id).disabled = true;
  try {
    await exportNotebook(identifiers);
    if (fromDialog) {
      setText('backup-selection', 'Backup downloaded');
      element('delete-error').hidden = true;
    } else setText('notebook-status', `Exported ${identifiers.length} ${identifiers.length === 1 ? 'run' : 'runs'}.`);
  } catch (error) {
    if (fromDialog) {
      setText('delete-error', errorMessage(error));
      element('delete-error').hidden = false;
    } else showError(error);
  } finally {
    notebookBusy = false;
    for (const id of ['confirm-delete', 'cancel-delete', 'backup-selection']) element<HTMLButtonElement>(id).disabled = false;
    renderNotebookActions();
  }
}
element('export-notebook').onclick = () => { void downloadNotebookSelection(visibleRuns().map(run => run.run_id), false); };
element('backup-selection').onclick = () => { void downloadNotebookSelection([...pendingDeletion], true); };
document.querySelectorAll<HTMLButtonElement>('[data-scenario]').forEach(button => {
  button.onclick = () => {
    if (running() || busy || saveFailed || awaitingFinalSave()) return;
    selected = button.dataset.scenario as Scenario;
    if (selected !== 'T03') {
      element<HTMLInputElement>('defrost').checked = false;
      simulator.resetDefrost();
    }
    workflow = null;
    syncControls();
    renderWorkflow();
  };
});
element<HTMLSelectElement>('mode').onchange = event => {
  mode = !hostedDemo && (event.target as HTMLSelectElement).value === 'LIVE' ? 'LIVE' : 'MOCK';
  if (mode === 'LIVE') {
    setSimulationPanelOpen(false);
    for (const id of ['defrost', 'fault', 'fault-test', 'disconnect', 'freeze']) {
      element<HTMLInputElement>(id).checked = false;
    }
    simulator.resetDefrost();
    syncControls();
  }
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
  simulator.fault = element<HTMLInputElement>('fault').checked || element<HTMLInputElement>('fault-test').checked;
  simulator.connected = !element<HTMLInputElement>('disconnect').checked;
  simulator.freeze = element<HTMLInputElement>('freeze').checked;
  for (const id of ['temperature', 'pressure']) {
    const input = element<HTMLInputElement>(id);
    const numeric = element<HTMLInputElement>(`${id}-value`);
    if (document.activeElement !== numeric && numeric.getAttribute('aria-invalid') !== 'true') {
      numeric.value = Number(input.value).toFixed(id === 'temperature' ? 1 : 2);
    }
    input.style.setProperty('--fill', sliderFill(Number(input.value), Number(input.min), Number(input.max)));
    input.setAttribute('aria-valuetext', id === 'temperature'
      ? `${input.value} degrees Celsius` : `${input.value} bar absolute`);
  }
  renderHighlights();
}
for (const id of ['temperature', 'pressure', 'defrost', 'fault', 'fault-test', 'disconnect', 'freeze']) {
  element(id).oninput = () => {
    if (id === 'temperature' || id === 'pressure') resetNumericDraft(id);
    syncControls();
    renderWorkflow();
  };
}

function resetNumericDraft(id: string): void {
  const numeric = element<HTMLInputElement>(`${id}-value`);
  numeric.value = Number(element<HTMLInputElement>(id).value).toFixed(id === 'temperature' ? 1 : 2);
  numeric.removeAttribute('aria-invalid');
  element(`${id}-error`).hidden = true;
}

function applyNumericDraft(id: string, commit: boolean): void {
  const numeric = element<HTMLInputElement>(`${id}-value`);
  const slider = element<HTMLInputElement>(id);
  const parsed = parseControlValue(numeric.value, Number(slider.min), Number(slider.max), Number(slider.step));
  if ('error' in parsed) {
    numeric.setAttribute('aria-invalid', 'true');
    element(`${id}-error`).dataset.state = 'error';
    setText(`${id}-error`, `${parsed.error} Still using ${Number(slider.value).toFixed(id === 'temperature' ? 1 : 2)} ${id === 'temperature' ? 'C' : 'bar(a)'}.`);
    element(`${id}-error`).hidden = false;
  } else {
    numeric.removeAttribute('aria-invalid');
    const pending = !commit && parsed.value !== Number(slider.value);
    element(`${id}-error`).hidden = !pending;
    if (pending) {
      element(`${id}-error`).dataset.state = 'pending';
      setText(`${id}-error`, 'Press Enter or click away to apply.');
    }
    if (commit) {
      slider.value = String(parsed.value);
      numeric.value = parsed.value.toFixed(id === 'temperature' ? 1 : 2);
      syncControls();
    }
  }
  renderWorkflow();
}

for (const id of ['temperature', 'pressure']) {
  const numeric = element<HTMLInputElement>(`${id}-value`);
  numeric.parentElement!.onclick = event => {
    if (event.target !== numeric) numeric.focus();
  };
  numeric.onfocus = () => numeric.select();
  numeric.oninput = () => applyNumericDraft(id, false);
  numeric.onblur = () => applyNumericDraft(id, true);
  numeric.onkeydown = event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      applyNumericDraft(id, true);
      if (numeric.getAttribute('aria-invalid') !== 'true') numeric.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      resetNumericDraft(id);
      renderWorkflow();
      numeric.blur();
    }
  };
}
element('reset-inputs').onclick = () => {
  element<HTMLInputElement>('temperature').value = String(DEMO_CRITERIA.target_temperature_c);
  element<HTMLInputElement>('pressure').value = String(DEMO_CRITERIA.target_pressure_bar);
  for (const id of ['defrost', 'fault', 'fault-test', 'disconnect', 'freeze']) element<HTMLInputElement>(id).checked = false;
  simulator.resetDefrost();
  for (const id of ['temperature', 'pressure']) resetNumericDraft(id);
  syncControls();
  simulator.resetFault();
  renderWorkflow();
};
window.addEventListener('beforeunload', event => {
  if (running() || saveFailed || awaitingFinalSave() || notebookBusy) event.preventDefault();
});

async function poll(): Promise<void> {
  const started = performance.now();
  try {
    if (!busy) {
      if (mode === 'MOCK') sample = simulator.sample(Date.now());
      else {
        try {
          sample = parseSample(await api<unknown>('/api/telemetry'));
          element('control-note').textContent = 'Use the controller or physical bench controls. No hardware writes. Tests do not require approval; results are not physical acceptance.';
        }
        catch (error) {
          sample = null;
          if (running()) workflow?.finish('ERROR', `Live telemetry unavailable: ${errorMessage(error)}`, Date.now());
          element('control-note').textContent = `Live telemetry unavailable: ${errorMessage(error)}`;
        }
      }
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
    setTimeout(() => { void poll(); }, Math.max(0, 250 - (performance.now() - started)));
  }
}

syncControls();
element<HTMLSelectElement>('mode').value = mode;
renderConfig();
renderWorkflow();
void connect();
void poll();
setInterval(() => {
  if (running()) {
    workflow?.tick(Date.now());
    renderWorkflow();
  }
}, 50);
