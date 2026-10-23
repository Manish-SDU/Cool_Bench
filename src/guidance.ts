import type { Mode } from './contract';

export interface Recovery {
  title: string;
  instruction: string;
  target: 'reset' | 'connection' | 'checks';
}

export function recoveryGuide(reason: string, mode: Mode): Recovery {
  if (/persist|not saved|save|disk|storage/i.test(reason)) {
    return { title: 'Your result needs saving.', instruction: 'Download JSON below, then retry saving. Keep this page open.', target: 'checks' };
  }
  if (/telemetry (?:missing|unavailable|gap)|stale|timestamp|sensor validity|quality|freshness|application version|reference/i.test(reason)) {
    return mode === 'MOCK'
      ? { title: 'The sample is not usable.', instruction: 'Reset the virtual inputs, then start a new run.', target: 'reset' }
      : { title: 'Check the controller connection.', instruction: 'Ask Marks to check the adapter, sensors and sample timestamps before retrying.', target: 'connection' };
  }
  if (/setup timeout|operator inputs/i.test(reason)) {
    return { title: 'The input step timed out.', instruction: 'Start again and follow the marked input before the time limit.', target: 'checks' };
  }
  if (/fault|alarm/i.test(reason)) {
    return mode === 'MOCK'
      ? { title: 'A fault stopped this test.', instruction: 'Reset inputs to clear the fault, then run the test again.', target: 'reset' }
      : { title: 'A controller fault stopped the test.', instruction: 'Check the bench alarm with the hardware team before retrying.', target: 'connection' };
  }
  return { title: 'A check needs attention.', instruction: 'Review the failed checks below before starting again.', target: 'checks' };
}

export function sliderFill(value: number, min: number, max: number): string {
  return `${Math.max(0, Math.min(100, (value - min) / (max - min) * 100))}%`;
}

export function parseControlValue(raw: string, min: number, max: number, step: number): { value: number } | { error: string } {
  if (!raw.trim() || !Number.isFinite(Number(raw))) return { error: 'Enter a number.' };
  const value = Number(raw);
  if (value < min || value > max) return { error: `Use ${min} to ${max}.` };
  const steps = (value - min) / step;
  if (Math.abs(steps - Math.round(steps)) > 1e-7) return { error: `Use steps of ${step}.` };
  return { value };
}
