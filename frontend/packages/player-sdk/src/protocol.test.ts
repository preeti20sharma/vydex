import { describe, expect, it } from 'vitest';

import { readCommand, readEnvelope, wrap, type PlayerCommand, type PlayerEvent } from './protocol';

const origin = 'https://player.example.com';

describe('player message protocol', () => {
  it('accepts our messages from the player origin', () => {
    const data = wrap<PlayerEvent>({ type: 'timeupdate', currentTime: 12, duration: 60 });
    expect(readEnvelope<PlayerEvent>({ origin, source: null, data }, { origin })).toEqual({
      type: 'timeupdate',
      currentTime: 12,
      duration: 60,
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
    expect(readEnvelope({ origin, source: null, data: wrap({ nope: 1 }) }, { origin })).toBeNull();
  });

  it('takes commands only from the embedding window', () => {
    const parent = {} as MessageEventSource;
    const data = wrap<PlayerCommand>({ type: 'play' });
    const page = 'https://school.example';
    expect(readCommand({ origin: page, source: parent, data }, { parent })).toEqual({
      type: 'play',
    });
    expect(
      readCommand({ origin: page, source: {} as MessageEventSource, data }, { parent }),
    ).toBeNull();
    expect(
      readCommand(
        { origin: 'https://evil.example', source: parent, data },
        { parent, parentOrigin: page },
      ),
    ).toBeNull();
  });
});
