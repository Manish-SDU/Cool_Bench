import { isRecord, parseCriteria, parseSample, type Run } from './contract';

const PREFIX = 'cool-bench-demo:v1:run:';
type BrowserStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;

function identifier(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)) {
    throw new Error('Invalid demo run identifier.');
  }
  return value;
}

function timestamp(value: unknown): number {
  if (typeof value !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new Error('Invalid demo evidence timestamp.');
  }
  return Date.parse(value);
}

function assertRun(value: unknown): asserts value is Run {
  if (!isRecord(value) || value.mode !== 'MOCK' || value.official_acceptance !== false) {
    throw new Error('The hosted demo stores mock practice only, never live or official evidence.');
  }
  identifier(value.run_id);
  if (typeof value.scenario !== 'string' || !['T01', 'T02', 'T03', 'F01'].includes(value.scenario) ||
      typeof value.status !== 'string' || !['RUNNING', 'PASS', 'FAIL', 'ERROR', 'ABORTED'].includes(value.status)) {
    throw new Error('Invalid demo scenario or result.');
  }
  for (const key of ['operator', 'workflow_version', 'reason']) {
    if (typeof value[key] !== 'string' || !value[key].trim()) throw new Error(`Missing demo field: ${key}.`);
  }
  const start = timestamp(value.started_at);
  if (value.status === 'RUNNING' ? value.ended_at !== null : timestamp(value.ended_at) < start) {
    throw new Error('Invalid demo run end time.');
  }
  parseCriteria(value.config);
  if (!Array.isArray(value.samples) || !Array.isArray(value.checks) || !Array.isArray(value.events)) {
    throw new Error('Demo evidence requires samples, checks and events.');
  }
  for (const sample of value.samples) {
    const parsed = parseSample(sample);
    if (parsed.transport_quality === 'LIVE_VALID') throw new Error('Live telemetry cannot be saved in the hosted demo.');
  }
  for (const check of value.checks) {
    if (!isRecord(check) || typeof check.name !== 'string' || typeof check.reason !== 'string' || typeof check.passed !== 'boolean') {
      throw new Error('Invalid demo validation check.');
    }
  }
  for (const event of value.events) {
    if (!isRecord(event) || typeof event.stage !== 'string' || typeof event.message !== 'string') throw new Error('Invalid demo event.');
    timestamp(event.at);
  }
}

function parseRun(value: unknown): Run {
  assertRun(value);
  return structuredClone(value);
}

export class DemoStore {
  constructor(private readonly storage: () => BrowserStorage = () => localStorage) {}

  private get(id: string): Run {
    const text = this.storage().getItem(PREFIX + identifier(id));
    if (text === null) throw new Error('Demo run not found in this browser.');
    const stored: unknown = JSON.parse(text);
    if (!isRecord(stored) || stored.version !== 1) throw new Error('Unsupported or damaged demo notebook. Export or restore your browser data before continuing.');
    const run = parseRun(stored.run);
    if (run.run_id !== id) throw new Error('Demo evidence identifier does not match its stored key.');
    return run;
  }

  private save(value: unknown): Run {
    const run = parseRun(value);
    const key = PREFIX + run.run_id;
    if (this.storage().getItem(key) !== null) {
      const old = this.get(run.run_id);
      for (const field of ['scenario', 'mode', 'operator', 'started_at', 'workflow_version', 'config'] as const) {
        if (JSON.stringify(old[field]) !== JSON.stringify(run[field])) throw new Error(`Demo run configuration is immutable: ${field}.`);
      }
      if (old.status !== 'RUNNING' && JSON.stringify(old) !== JSON.stringify(run)) {
        throw new Error('Completed demo evidence cannot be overwritten.');
      }
    }
    // A single atomic write per run; quota/privacy failures propagate to the UI.
    this.storage().setItem(key, JSON.stringify({ version: 1, run }));
    return run;
  }

  request(path: string, value?: unknown): unknown {
    if (path === '/api/health' && value === undefined) {
      const storage = this.storage();
      const probe = 'cool-bench-demo:storage-check';
      storage.setItem(probe, 'ok');
      storage.removeItem(probe);
      return { status: 'ok', hardware_writes: false };
    }
    if (path === '/api/config' && value === undefined) return { live_config: null };
    if (path === '/api/runs' && value !== undefined) return this.save(value);
    if (path === '/api/runs' && value === undefined) {
      const storage = this.storage();
      const ids: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key?.startsWith(PREFIX)) ids.push(key.slice(PREFIX.length));
      }
      return ids.map(id => this.get(id)).sort((a, b) => b.started_at.localeCompare(a.started_at)).map(run => ({
        run_id: run.run_id, scenario: run.scenario, mode: run.mode, operator: run.operator,
        started_at: run.started_at, ended_at: run.ended_at, status: run.status, reason: run.reason,
        official_acceptance: false,
      }));
    }
    if (path === '/api/runs/delete-mock' && value !== undefined) {
      if (!isRecord(value) || value.confirmed !== true || !Array.isArray(value.run_ids) || !value.run_ids.length) {
        throw new Error('Confirm which completed demo runs to delete.');
      }
      const ids = [...new Set(value.run_ids.map(identifier))];
      for (const id of ids) {
        if (this.get(id).status === 'RUNNING') throw new Error('Running demo evidence cannot be deleted. Close the interrupted run first.');
      }
      for (const id of ids) this.storage().removeItem(PREFIX + id);
      return { deleted: ids };
    }
    const match = /^\/api\/runs\/([^/]+)(\/abort)?$/.exec(path);
    if (match) {
      const run = this.get(identifier(match[1]));
      if (!match[2] && value === undefined) return run;
      if (match[2] && value !== undefined) {
        if (run.status !== 'RUNNING') return run;
        const at = new Date(Math.max(Date.now(), timestamp(run.started_at))).toISOString();
        run.status = 'ABORTED';
        run.ended_at = at;
        run.reason = 'Operator closed an interrupted browser demo run.';
        run.events.push({ at, stage: 'COMPLETE', message: run.reason });
        return this.save(run);
      }
    }
    throw new Error('This hosted demo has no controller connection or live telemetry API.');
  }
}
