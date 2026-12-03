import { describe, expect, it } from 'vitest';

import { readEnvelope, wrap, type PlayerEvent } from './protocol';

const origin = 'https://player.example.com';

describe('player message protocol', () => {
  it('accepts our messages from the player origin', () => {
    const data = wrap<PlayerEvent>({ type: 'timeupdate', currentTime: 12 });
    expect(readEnvelope<PlayerEvent>({ origin, source: null, data }, { origin })).toEqual({
      type: 'timeupdate',
      currentTime: 12,
    });
  });

  it('rejects other origins, other windows and foreign messages', () => {
    const data = wrap<PlayerEvent>({ type: 'ended' });
    expect(
      readEnvelope({ origin: 'https://evil.example', source: null, data }, { origin }),
    ).toBeNull();
    const frame = {} as MessageEventSource;
    expect(readEnvelope({ origin, source: null, data }, { origin, window: frame })).toBeNull();
    expect(readEnvelope({ origin, source: null, data: { type: 'ended' } }, { origin })).toBeNull();
    expect(readEnvelope({ origin, source: null, data: 'hello' }, { origin })).toBeNull();
  });
});
