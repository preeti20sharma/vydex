import { useEffect, useState } from 'react';

import type { MediaLike } from './media';

export interface MediaSnapshot {
  currentTime: number;
  duration: number;
  paused: boolean;
  ended: boolean;
  volume: number;
  muted: boolean;
  rate: number;
  bufferedEnd: number;
  waiting: boolean;
}

const EVENTS = [
  'timeupdate', 'durationchange', 'loadedmetadata', 'play', 'playing', 'pause', 'ended',
  'volumechange', 'ratechange', 'progress', 'waiting', 'seeking', 'seeked', 'canplay',
] as const; // prettier-ignore

const EMPTY: MediaSnapshot = {
  currentTime: 0,
  duration: 0,
  paused: true,
  ended: false,
  volume: 1,
  muted: false,
  rate: 1,
  bufferedEnd: 0,
  waiting: false,
};

function read(media: MediaLike, waiting: boolean): MediaSnapshot {
  const ranges = media.buffered;
  let bufferedEnd = 0;
  for (let i = 0; i < ranges.length; i++) {
    if (ranges.start(i) <= media.currentTime + 0.5)
      bufferedEnd = Math.max(bufferedEnd, ranges.end(i));
  }
  return {
    currentTime: media.currentTime,
    duration: Number.isFinite(media.duration) ? media.duration : 0,
    paused: media.paused,
    ended: media.ended,
    volume: media.volume,
    muted: media.muted,
    rate: media.playbackRate,
    bufferedEnd,
    waiting,
  };
}

export function useMediaState(media: MediaLike | null): MediaSnapshot {
  const [state, setState] = useState<MediaSnapshot>(EMPTY);
  useEffect(() => {
    if (!media) return;
    let waiting = false;
    const update = (event?: Event) => {
      if (event?.type === 'waiting' || event?.type === 'seeking') waiting = true;
      if (event?.type === 'playing' || event?.type === 'seeked' || event?.type === 'canplay')
        waiting = false;
      setState(read(media, waiting));
    };
    EVENTS.forEach((name) => media.addEventListener(name, update));
    update();
    return () => EVENTS.forEach((name) => media.removeEventListener(name, update));
  }, [media]);
  return state;
}
