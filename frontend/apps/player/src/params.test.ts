import { describe, expect, it } from 'vitest';

import { parsePlayerParams } from './params';

const otp = 'a'.repeat(32);
const info = 'eyJ2aWRlb0lkIjoiYWJjIn0.sig';

describe('parsePlayerParams', () => {
  it('requires a well-formed otp and playbackInfo', () => {
    expect(parsePlayerParams('').ok).toBe(false);
    expect(parsePlayerParams(`?otp=short&playbackInfo=${info}`).ok).toBe(false);
    expect(parsePlayerParams(`?otp=${otp}&playbackInfo=<script>`).ok).toBe(false);
    // The separator must be a literal dot, not any character.
    expect(parsePlayerParams(`?otp=${otp}&playbackInfo=abcXsig`).ok).toBe(false);
  });

  it('parses display options and ignores unsafe values', () => {
    const r = parsePlayerParams(
      `?otp=${otp}&playbackInfo=${info}&primaryColor=0F766E&controls=native&autoplay=1&t=42&speed=9&loop=true`,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.params.primaryColor).toBe('#0F766E');
    expect(r.params.controls).toBe('native');
    expect(r.params.autoplay).toBe(true);
    expect(r.params.loop).toBe(true);
    expect(r.params.startTime).toBe(42);
    expect(r.params.speed).toBeUndefined();
  });

  it('rejects colour injection', () => {
    const r = parsePlayerParams(
      `?otp=${otp}&playbackInfo=${info}&primaryColor=red;background:url(x)`,
    );
    expect(r.ok && r.params.primaryColor).toBeFalsy();
  });
});
