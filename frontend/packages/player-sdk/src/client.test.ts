import { afterEach, describe, expect, it, vi } from 'vitest';

import { getInstance } from './client';
import { type PlayerCommand, type PlayerEvent, wrap } from './protocol';

const ORIGIN = 'https://player.example.com';

function setup() {
  const iframe = document.createElement('iframe');
  iframe.src = `${ORIGIN}/v1/?otp=x`;
  document.body.appendChild(iframe);
  const frame = iframe.contentWindow as Window;
  const sent: PlayerCommand[] = [];
  const post = vi.spyOn(frame, 'postMessage').mockImplementation((message: unknown) => {
    sent.push((message as { payload: PlayerCommand }).payload);
  });
  const emit = (event: PlayerEvent, from: { origin?: string; source?: Window | null } = {}) =>
    window.dispatchEvent(
      new MessageEvent('message', {
        data: wrap(event),
        origin: from.origin ?? ORIGIN,
        source: from.source === undefined ? frame : from.source,
      }),
    );
  return { iframe, frame, sent, post, emit };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('player.js getInstance()', () => {
  it('returns one controller per iframe and greets the player', () => {
    const { iframe, sent, post } = setup();
    const player = getInstance(iframe);
    expect(getInstance(iframe)).toBe(player);
    expect(sent).toEqual([{ type: 'hello' }]);
    expect(post).toHaveBeenCalledWith(expect.anything(), ORIGIN);
    player.destroy();
  });

  it('queues commands until the player is ready', () => {
    const { iframe, sent, emit } = setup();
    const player = getInstance(iframe);
    const ready = vi.fn();
    player.on('ready', ready);
    player.play();
    player.seek(30);
    expect(sent).toEqual([{ type: 'hello' }]);
    emit({ type: 'ready', duration: 120, qualities: [360, 720] });
    expect(ready).toHaveBeenCalledWith({ duration: 120, qualities: [360, 720] });
    expect(sent.slice(1)).toEqual([{ type: 'play' }, { type: 'seek', time: 30 }]);
    expect(player.ready).toBe(true);
    player.destroy();
  });

  it('ignores events from other origins or windows', () => {
    const { iframe, emit } = setup();
    const player = getInstance(iframe);
    const onPlay = vi.fn();
    player.on('play', onPlay);
    emit({ type: 'play' }, { origin: 'https://evil.example' });
    emit({ type: 'play' }, { source: window });
    expect(onPlay).not.toHaveBeenCalled();
    emit({ type: 'play' });
    expect(onPlay).toHaveBeenCalledTimes(1);
    player.destroy();
  });

  it('answers getCurrentTime from a fresh state message', async () => {
    const { iframe, sent, emit } = setup();
    const player = getInstance(iframe);
    emit({ type: 'ready', duration: 90, qualities: [] });
    const pending = player.getCurrentTime();
    const ask = sent.at(-1) as Extract<PlayerCommand, { type: 'getState' }>;
    expect(ask.type).toBe('getState');
    emit({
      type: 'state',
      requestId: ask.requestId,
      currentTime: 42,
      duration: 90,
      paused: false,
      ended: false,
      playbackRate: 1,
      quality: 720,
      qualities: [720],
      ready: true,
    });
    await expect(pending).resolves.toBe(42);
    player.destroy();
  });

  it('stops listening after destroy', () => {
    const { iframe, emit } = setup();
    const player = getInstance(iframe);
    const onPause = vi.fn();
    player.on('pause', onPause);
    player.destroy();
    emit({ type: 'pause' });
    expect(onPause).not.toHaveBeenCalled();
    expect(getInstance(iframe)).not.toBe(player);
  });

  it('refuses anything but an iframe', () => {
    expect(() =>
      getInstance(document.createElement('div') as unknown as HTMLIFrameElement),
    ).toThrow(TypeError);
  });
});
