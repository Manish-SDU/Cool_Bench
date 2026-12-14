import { beforeEach, describe, expect, it } from 'vitest';
import { DemoStore } from '../src/demo-store';
import { DEMO_CRITERIA, type Run } from '../src/contract';
import { Simulator } from '../src/simulator';
import { Workflow } from '../src/workflow';

class MemoryStorage {
  readonly values = new Map<string, string>();
  failWrites = false;
  get length(): number { return this.values.size; }
  key(index: number): string | null { return [...this.values.keys()][index] ?? null; }
  getItem(key: string): string | null { return this.values.get(key) ?? null; }
  setItem(key: string, value: string): void {
    if (this.failWrites) throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    this.values.set(key, value);
  }
  removeItem(key: string): void { this.values.delete(key); }
}

const id = 'a0889a49-a146-49bc-b490-c61615a8bb76';
const secondId = 'c777b110-f137-4db4-b11e-de3738669994';
const now = Date.parse('2026-12-14T12:00:00Z');
function run(runId = id): Run {
  return new Workflow('T01', 'MOCK', 'Demo tester', DEMO_CRITERIA, now, runId).run;
}
function completed(runId = id): Run {
  const workflow = new Workflow('T01', 'MOCK', 'Demo tester', DEMO_CRITERIA, now, runId);
  workflow.finish('ABORTED', 'Practice cancelled.', now + 1000);
  return workflow.run;
}

describe('isolated hosted mock notebook', () => {
  let storage: MemoryStorage;
  let store: DemoStore;
  beforeEach(() => {
    storage = new MemoryStorage();
    store = new DemoStore(() => storage);
  });

  it('persists real workflow snapshots across instances without losing another tab’s runs', () => {
    const anotherTab = new DemoStore(() => storage);
    store.request('/api/runs', run());
    anotherTab.request('/api/runs', run(secondId));
    store.request('/api/runs', completed());
    const reloaded = new DemoStore(() => storage);
    expect(reloaded.request('/api/runs')).toHaveLength(2);
    expect(reloaded.request(`/api/runs/${id}`)).toEqual(completed());
    expect(reloaded.request(`/api/runs/${secondId}`)).toEqual(run(secondId));
  });

  it('accepts simulator evidence and returns detached copies', () => {
    const value = run();
    const simulator = new Simulator();
    value.samples.push(simulator.sample(now));
    store.request('/api/runs', value);
    value.operator = 'Changed outside storage';
    const loaded = store.request(`/api/runs/${id}`) as Run;
    expect(loaded.operator).toBe('Demo tester');
    loaded.samples.length = 0;
    expect((store.request(`/api/runs/${id}`) as Run).samples).toHaveLength(1);
  });

  it('never connects to hardware or accepts live/official evidence', () => {
    expect(store.request('/api/config')).toEqual({ live_config: null });
    expect(() => store.request('/api/telemetry')).toThrow('no controller');
    expect(() => store.request('/api/runs', { ...run(), mode: 'LIVE' })).toThrow('mock practice only');
    expect(() => store.request('/api/runs', { ...run(), official_acceptance: true })).toThrow('mock practice only');
    const value = run();
    value.samples.push({ ...new Simulator().sample(now), transport_quality: 'LIVE_VALID' });
    expect(() => store.request('/api/runs', value)).toThrow('Live telemetry');
  });

  it('protects run identity/configuration and completed evidence', () => {
    store.request('/api/runs', run());
    expect(() => store.request('/api/runs', { ...run(), operator: 'Someone else' })).toThrow('immutable');
    expect(() => store.request('/api/runs', { ...run(), config: { ...DEMO_CRITERIA, id: 'different' } })).toThrow('immutable');
    store.request('/api/runs', completed());
    expect(() => store.request('/api/runs', run())).toThrow('cannot be overwritten');
    expect(() => store.request('/api/runs', completed())).not.toThrow();
  });

  it('closes interrupted runs and validates the whole cleanup selection before deleting', () => {
    store.request('/api/runs', completed());
    store.request('/api/runs', run(secondId));
    expect(() => store.request('/api/runs/delete-mock', { confirmed: true, run_ids: [id, secondId] })).toThrow('Running');
    expect(store.request('/api/runs')).toHaveLength(2);
    const closed = store.request(`/api/runs/${secondId}/abort`, {}) as Run;
    expect(closed.status).toBe('ABORTED');
    expect(closed.events.at(-1)?.message).toContain('interrupted');
    expect(() => store.request('/api/runs/delete-mock', { run_ids: [id] })).toThrow('Confirm');
    expect(store.request('/api/runs/delete-mock', { confirmed: true, run_ids: [id, secondId] })).toEqual({ deleted: [id, secondId] });
    expect(store.request('/api/runs')).toEqual([]);
  });

  it('surfaces blocked storage/quota rather than pretending to save', () => {
    store.request('/api/runs', run());
    storage.failWrites = true;
    expect(() => store.request('/api/health')).toThrow('quota');
    expect(() => store.request('/api/runs', completed())).toThrow('quota');
    expect((store.request(`/api/runs/${id}`) as Run).status).toBe('RUNNING');
    expect(() => new DemoStore(() => { throw new Error('Storage disabled'); }).request('/api/health')).toThrow('Storage disabled');
  });

  it('does not silently discard or overwrite corrupt or unknown-version notebooks', () => {
    store.request('/api/runs', run());
    const key = storage.key(0)!;
    storage.setItem(key, '{"version":2}');
    expect(() => store.request('/api/runs')).toThrow('Unsupported');
    expect(() => store.request('/api/runs', run())).toThrow('Unsupported');
    storage.setItem(key, JSON.stringify({ version: 1, run: { ...run(), samples: [{}] } }));
    expect(() => store.request('/api/runs')).toThrow();
    storage.setItem(key, JSON.stringify({ version: 1, run: run(secondId) }));
    expect(() => store.request(`/api/runs/${id}`)).toThrow('does not match');
  });
});
