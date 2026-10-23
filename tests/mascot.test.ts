import { describe, expect, it } from 'vitest';
import { mascot, type Scene } from '../src/mascot';

describe('contextual Danffy illustrations', () => {
  it.each<[Scene, string]>([
    ['ready', 'welcoming'],
    ['temperature', 'thermometer'],
    ['pressure', 'pressure gauge'],
    ['waiting', 'stopwatch'],
    ['defrost', 'defrost diagram'],
    ['response', 'controller response'],
    ['success', 'completed checklist'],
    ['repair', 'wrench'],
  ])('gives %s a descriptive, non-interactive illustration', (scene, description) => {
    const html = mascot(scene);
    expect(html).toContain(`data-scene="${scene}"`);
    expect(html).toContain('role="img"');
    expect(html).toContain(description);
    expect(html).not.toMatch(/<button|onclick|animation|tabindex/);
    expect(html).toContain(scene === 'ready' ? 'danffy-wave.png' : scene === 'repair' ? 'danffy-wrench.png' : 'danffy-result.png');
    if (scene !== 'ready' && scene !== 'repair') {
      expect(html).toContain('<svg');
      expect(html).toContain('class="danffy-instrument"');
      expect(html).not.toContain('#fff2d5');
    }
  });

  it.each<Scene>(['temperature', 'pressure', 'waiting', 'defrost', 'response', 'success'])(
    'preserves the original arm and glove when showing the %s instrument',
    scene => {
      const html = mascot(scene);
      expect(html).toContain('<image href="/danffy/danffy-result.png" width="500" height="425"/>');
      expect(html).not.toMatch(/clip-path|<clipPath|danffy-hand|danffy-glove/);
      expect(html.indexOf('class="danffy-screen"')).toBeGreaterThan(html.indexOf('<image'));
      const screen = html.match(/class="danffy-screen" x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/);
      expect(screen).not.toBeNull();
      if (!screen) throw new Error('Missing instrument screen geometry.');
      const x = Number(screen[1]);
      const y = Number(screen[2]);
      const width = Number(screen[3]);
      const height = Number(screen[4]);
      expect(x).toBeGreaterThanOrEqual(355);
      expect(x + width).toBeLessThanOrEqual(484);
      expect(y).toBeGreaterThanOrEqual(75);
      expect(y + height).toBeLessThan(188);
    },
  );

  it('animates only the pressure needle and the success ticks, not the held prop', () => {
    expect(mascot('pressure')).toContain('class="danffy-needle"');
    expect(mascot('success').match(/class="danffy-check" pathLength="1"/g)).toHaveLength(2);
    expect(mascot('waiting')).not.toContain('class="danffy-needle"');
  });
});
