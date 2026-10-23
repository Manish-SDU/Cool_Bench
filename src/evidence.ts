import { type Run, type Sample } from './contract';

export function samplesCsv(run: Run): string {
  const keys: (keyof Sample)[] = [
    'sample_received_at', 'transport_quality', 'T_SUCTION', 'P_EVAP', 'T_SAT', 'SH',
    'VALVE_CMD', 'STATE', 'DEFROST_REQUEST', 'FAULT_REQUEST', 'SENSOR_VALID',
    'ALARM_ACTIVE', 'APP_VERSION',
  ];
  const cell = (value: unknown): string => {
    let text = value === null ? '' : String(value);
    if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return [keys.join(','), ...run.samples.map(sample => keys.map(key => cell(sample[key])).join(','))].join('\r\n');
}
