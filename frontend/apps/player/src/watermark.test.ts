import type { WatermarkLayer } from '@vaultstream/player-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { layout, Watermark } from './watermark';

const measure = (text: string, size: number) => text.length * size * 0.5;
const moving: WatermarkLayer = {
  type: 'moving',
  text: 'ana@example.com',
  color: '#FFFFFF',
  opacity: 0.5,
  size: 18,
  interval: 4000,
  skip: 1000,
};

describe('watermark layout', () => {
  it('keeps a moving layer still within an interval and inside the frame', () => {
    const a = layout([moving], 1280, 720, 100, 42, measure);
    const b = layout([moving], 1280, 720, 3900, 42, measure);
    expect(a).toEqual(b);
    const [cmd] = a;
    expect(cmd!.x).toBeGreaterThanOrEqual(0);
    expect(cmd!.x + measure(moving.text, cmd!.size)).toBeLessThanOrEqual(1280);
    expect(cmd!.y).toBeLessThanOrEqual(720);
  });

  it('hides during skip and moves on the next interval', () => {
    expect(layout([moving], 1280, 720, 4500, 42, measure)).toEqual([]);
    const first = layout([moving], 1280, 720, 100, 42, measure)[0];
    const next = layout([moving], 1280, 720, 5100, 42, measure)[0];
    expect(next).toBeDefined();
    expect([next!.x, next!.y]).not.toEqual([first!.x, first!.y]);
  });

  it('scales with the player height and places static layers', () => {
    const fixed: WatermarkLayer = { ...moving, type: 'static', x: 0.5, y: 0.5 };
    const [big] = layout([fixed], 1280, 720, 0, 1, measure);
    const [small] = layout([fixed], 640, 360, 0, 1, measure);
    expect(big!.size).toBe(18);
    expect(small!.size).toBe(9);
    expect(big!.x).toBe(640);
  });
});

describe('Watermark overlay', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('comes back when removed, and reports repeated tampering', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const onTamper = vi.fn();
    const mark = new Watermark(container, [moving], onTamper);
    for (let i = 0; i < 3; i++) {
      container.lastElementChild?.remove();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(container.children).toHaveLength(1);
    }
    expect(onTamper).toHaveBeenCalled();
    mark.destroy();
    expect(container.children).toHaveLength(0);
  });

  it('undoes style changes on the overlay', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const mark = new Watermark(container, [moving]);
    const host = container.lastElementChild as HTMLElement;
    host.style.display = 'none';
    await new Promise((resolve) => setTimeout(resolve, 0));
    const now = container.lastElementChild as HTMLElement;
    expect(now.getAttribute('style')).toContain('display:block');
    mark.destroy();
  });
});
