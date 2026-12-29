import { describe, expect, it } from 'vitest';

import { iframeCode, withOptions } from './embed';

const URL_ = 'https://player.example/v1/?otp=abc&playbackInfo=x.y';

describe('embed code', () => {
  it('adds only the options that were chosen', () => {
    expect(withOptions(URL_, { autoplay: false, loop: false, startTime: 0 })).toBe(URL_);
    expect(withOptions(URL_, { autoplay: true, loop: true, startTime: 12 })).toBe(
      `${URL_}&autoplay=true&loop=true&t=12`,
    );
  });

  it('escapes the title and URL', () => {
    const code = iframeCode(URL_, '"><script>alert(1)</script>');
    expect(code).not.toContain('<script>');
    const doc = new DOMParser().parseFromString(code, 'text/html');
    expect(doc.querySelector('iframe')?.getAttribute('src')).toBe(URL_);
    expect(doc.querySelector('iframe')?.title).toBe('"><script>alert(1)</script>');
  });
});
