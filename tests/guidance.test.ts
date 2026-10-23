import { describe, expect, it } from 'vitest';
import { parseControlValue, recoveryGuide, sliderFill } from '../src/guidance';

describe('actionable recovery guidance', () => {
  it.each(['Telemetry missing or stale.', 'Sensor validity is invalid.', 'Out-of-order telemetry timestamp.'])('offers mock recovery for %s', reason => {
    expect(recoveryGuide(reason, 'MOCK').target).toBe('reset');
    expect(recoveryGuide(reason, 'LIVE').target).toBe('connection');
  });
  it('keeps unsaved evidence ahead of telemetry recovery', () => {
    expect(recoveryGuide('Evidence persistence failed: telemetry unavailable', 'MOCK').instruction).toContain('Keep this page open');
  });
  it('explains setup timeouts without suggesting a controller failure', () => {
    expect(recoveryGuide('Required operator inputs were not established before the setup timeout.', 'MOCK').title).toContain('timed out');
  });
  it('does not suggest virtual resets for live alarms', () => {
    expect(recoveryGuide('Unexpected controller fault/alarm.', 'LIVE').target).toBe('connection');
    expect(recoveryGuide('Unexpected controller fault/alarm.', 'MOCK').target).toBe('reset');
  });
  it('falls back to reviewing the actual checks, not a fabricated diagnosis', () => {
    expect(recoveryGuide('Response deadline exceeded with valid data.', 'MOCK').target).toBe('checks');
  });
  it('does not confuse valid telemetry with a connection problem', () => {
    expect(recoveryGuide('Response deadline exceeded with valid telemetry.', 'MOCK').target).toBe('checks');
    expect(recoveryGuide('Response deadline exceeded with valid telemetry.', 'LIVE').target).toBe('checks');
  });
});

describe('slider fill', () => {
  it('reflects the actual range and clamps the visual fill', () => {
    expect(sliderFill(3, 2, 4)).toBe('50%');
    expect(sliderFill(-1, -1, 12)).toBe('0%');
    expect(sliderFill(12, -1, 12)).toBe('100%');
    expect(sliderFill(20, -1, 12)).toBe('100%');
  });

  describe('exact control values', () => {
    it.each([-1, 0, 3.1, 6.7, 12])('accepts temperature %s without rounding', value => {
      expect(parseControlValue(String(value), -1, 12, 0.1)).toEqual({ value });
    });
    it.each([2, 2.01, 3.27, 4])('accepts pressure %s without floating-point rejection', value => {
      expect(parseControlValue(String(value), 2, 4, 0.01)).toEqual({ value });
    });
    it.each(['', ' ', '-', 'NaN', 'Infinity', 'text'])('rejects an incomplete or non-finite value: %s', value => {
      expect(parseControlValue(value, -1, 12, 0.1)).toEqual({ error: 'Enter a number.' });
    });
    it('rejects out-of-range values instead of clamping them', () => {
      expect(parseControlValue('13', -1, 12, 0.1)).toEqual({ error: 'Use -1 to 12.' });
      expect(parseControlValue('1.99', 2, 4, 0.01)).toEqual({ error: 'Use 2 to 4.' });
    });
    it('rejects unsupported precision instead of rounding it', () => {
      expect(parseControlValue('6.05', -1, 12, 0.1)).toEqual({ error: 'Use steps of 0.1.' });
      expect(parseControlValue('3.001', 2, 4, 0.01)).toEqual({ error: 'Use steps of 0.01.' });
    });
  });
});
