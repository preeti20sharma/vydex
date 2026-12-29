import { wrap, type PlayerCommand, type PlayerEvent } from '@vaultstream/player-sdk';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBridge } from './bridge';
import { start, usePageControl } from './usePageControl';

const PAGE = 'https://school.example';
const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((f) => f()));

function setup() {
  const events: PlayerEvent[] = [];
  const targets = new Set<unknown>();
  const parent = {
    postMessage: (message: { payload: PlayerEvent }, target: string) => {
      events.push(message.payload);
      targets.add(target);
    },
  } as unknown as Window;
  const bridge = createBridge(parent, PAGE);
  cleanups.push(bridge.connect());
  const command = (payload: PlayerCommand, origin = PAGE, source: unknown = parent) => {
    // jsdom refuses a plain object as `source`.
    const event = new MessageEvent('message', { data: wrap(payload), origin });
    Object.defineProperty(event, 'source', { value: source });
    window.dispatchEvent(event);
  };
  return { bridge, command, events, targets };
}

function withVideo() {
  const page = setup();
  const video = document.createElement('video');
  Object.defineProperty(video, 'duration', { value: 60 });
  vi.spyOn(video, 'play').mockResolvedValue(undefined);
  vi.spyOn(video, 'pause').mockReturnValue(undefined);
  const setQuality = vi.fn();
  const heights = [720, 360];
  const props = { video: { current: video }, heights, fallbackDuration: 0, setQuality };
  const { unmount } = renderHook(() =>
    usePageControl({ bridge: page.bridge, loaded: true, ...props }),
  );
  cleanups.push(unmount);
  return { ...page, video, setQuality };
}

describe('player.js bridge', () => {
  it('tells the page when the video is ready, and again when asked', () => {
    const { command, events, targets } = withVideo();
    const ready = { type: 'ready', duration: 60, qualities: [360, 720] };
    expect(events).toEqual([{ type: 'loading' }, ready]);
    command({ type: 'hello' });
    expect(events.at(-1)).toEqual(ready);
    expect([...targets]).toEqual([PAGE]);
  });

  it('carries out commands within the video’s limits', () => {
    const { command, video, setQuality } = withVideo();
    command({ type: 'play' });
    expect(video.play).toHaveBeenCalled();
    command({ type: 'pause' });
    expect(video.pause).toHaveBeenCalled();
    command({ type: 'seek', time: 500 });
    expect(video.currentTime).toBe(60);
    command({ type: 'seek', time: 'x' as unknown as number });
    expect(video.currentTime).toBe(60);
    command({ type: 'setSpeed', rate: 2 });
    command({ type: 'setSpeed', rate: 99 });
    expect(video.playbackRate).toBe(2);
    command({ type: 'setQuality', height: 360 });
    command({ type: 'setQuality', height: 999 });
    command({ type: 'setQuality', height: 'auto' });
    expect(setQuality.mock.calls).toEqual([[360], [null]]);
  });

  it('ignores other windows and other sites', () => {
    const { command, video } = withVideo();
    command({ type: 'play' }, 'https://evil.example');
    command({ type: 'play' }, PAGE, window);
    expect(video.play).not.toHaveBeenCalled();
  });

  it('passes on what the video does', () => {
    const { command, events, video } = withVideo();
    events.length = 0;
    video.currentTime = 12;
    for (const name of ['play', 'timeupdate', 'pause', 'ended'])
      video.dispatchEvent(new Event(name));
    expect(events).toEqual([
      { type: 'play' },
      { type: 'timeupdate', currentTime: 12, duration: 60 },
      { type: 'pause' },
      { type: 'ended' },
    ]);
    command({ type: 'getState', requestId: 'r1' });
    expect(events.at(-1)).toMatchObject({ requestId: 'r1', currentTime: 12, ready: true });
  });

  it('says it is loading only once when connected again', () => {
    const { bridge, events } = setup();
    cleanups.push(bridge.connect());
    expect(events).toEqual([{ type: 'loading' }]);
  });

  it('reports a refused video, also to a page that asks later', () => {
    const { bridge, command, events } = setup();
    bridge.fail('otp_expired', 'Expired.');
    const error = { type: 'error', code: 'otp_expired', message: 'Expired.' };
    expect(events.at(-1)).toEqual(error);
    events.length = 0;
    command({ type: 'hello' });
    expect(events).toEqual([error]);
    command({ type: 'getState', requestId: 'r2' });
    expect(events.at(-1)).toMatchObject({ requestId: 'r2', ready: false });
  });

  it('starts muted only when the browser blocks sound', async () => {
    const video = document.createElement('video');
    const play = vi.spyOn(video, 'play');
    play.mockRejectedValueOnce(new DOMException('', 'AbortError'));
    start(video);
    await new Promise((r) => setTimeout(r));
    expect([video.muted, play.mock.calls.length]).toEqual([false, 1]);
    play.mockRejectedValueOnce(new DOMException('', 'NotAllowedError')).mockResolvedValue();
    start(video);
    await new Promise((r) => setTimeout(r));
    expect([video.muted, play.mock.calls.length]).toEqual([true, 3]);
  });
});
