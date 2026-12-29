import { useEffect, type RefObject } from 'react';

import type { Bridge, VideoCommand } from './bridge';

/** Plays, muted if the browser blocks sound because the viewer has not clicked on the page yet. */
export function start(video: HTMLVideoElement): void {
  video
    .play()
    .catch((error: unknown) => {
      // Anything else, such as a pause() straight after, is not a reason to mute.
      if (!(error instanceof DOMException) || error.name !== 'NotAllowedError') return undefined;
      video.muted = true;
      return video.play();
    })
    .catch(() => undefined);
}

/** Lets the page around the iframe drive the video through player.js, once it has loaded. */
export function usePageControl({
  bridge,
  video: videoRef,
  loaded,
  heights,
  fallbackDuration,
  setQuality,
}: {
  bridge: Bridge;
  video: RefObject<HTMLVideoElement | null>;
  loaded: boolean;
  heights: number[];
  fallbackDuration: number;
  setQuality: (height: number | null) => void;
}): void {
  useEffect(() => {
    const video = videoRef.current;
    if (!loaded || !video) return;
    const duration = () => (Number.isFinite(video.duration) ? video.duration : fallbackDuration);

    const run = (command: VideoCommand) => {
      switch (command.type) {
        case 'play':
          return start(video);
        case 'pause':
          return video.pause();
        case 'seek':
          if (Number.isFinite(command.time))
            video.currentTime = Math.min(duration() || Infinity, Math.max(0, command.time));
          return;
        case 'setSpeed':
          // The same limits as the `speed` option in the player's address.
          if (command.rate >= 0.25 && command.rate <= 4) video.playbackRate = command.rate;
          return;
        case 'setQuality':
          if (command.height === 'auto') setQuality(null);
          else if (heights.includes(command.height)) setQuality(command.height);
      }
    };
    const detach = bridge.attach({
      run,
      state: () => ({
        currentTime: video.currentTime,
        duration: duration(),
        paused: video.paused,
        ended: video.ended,
        playbackRate: video.playbackRate,
        quality: video.videoHeight,
        qualities: [...heights].sort((a, b) => a - b),
        ready: true,
      }),
    });

    const events: Record<string, () => void> = {
      play: () => bridge.send({ type: 'play' }),
      pause: () => bridge.send({ type: 'pause' }),
      ended: () => bridge.send({ type: 'ended' }),
      timeupdate: () =>
        bridge.send({ type: 'timeupdate', currentTime: video.currentTime, duration: duration() }),
      // The picture changes size exactly when another quality starts showing.
      resize: () => {
        if (video.videoHeight) bridge.send({ type: 'qualitychange', height: video.videoHeight });
      },
    };
    for (const [name, listener] of Object.entries(events)) video.addEventListener(name, listener);
    return () => {
      detach();
      for (const [name, listener] of Object.entries(events))
        video.removeEventListener(name, listener);
    };
  }, [bridge, videoRef, loaded, heights, fallbackDuration, setQuality]);
}
