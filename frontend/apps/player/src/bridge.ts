/**
 * The player's side of player.js: takes commands from the page around the iframe and tells it what
 * happens. Messages carry playback state only, never the OTP or session token.
 */
import {
  readCommand,
  wrap,
  type PlayerCommand,
  type PlayerEvent,
  type PlayerState,
} from '@vaultstream/player-sdk';

/** Commands the video itself carries out. */
export type VideoCommand = Exclude<PlayerCommand, { type: 'hello' | 'getState' }>;

export interface Controls {
  state(): PlayerState;
  run(command: VideoCommand): void;
}

export interface Bridge {
  /** Starts listening to the page. Returns a function that stops. */
  connect(): () => void;
  /** Hands over a loaded video and tells the page it is ready. Returns a function that takes it back. */
  attach(controls: Controls): () => void;
  send(event: PlayerEvent): void;
  /** Playback can't start or go on. */
  fail(code: string, message: string): void;
}

const IDLE: PlayerState = {
  currentTime: 0,
  duration: 0,
  paused: true,
  ended: false,
  playbackRate: 1,
  quality: 0,
  qualities: [],
  ready: false,
};

/** The embedding page's origin, when the browser says and it is one messages can be sent to. */
export function parentOrigin(): string | null {
  const address = window.location.ancestorOrigins?.[0] ?? document.referrer;
  try {
    const { protocol, origin } = new URL(address);
    return protocol === 'https:' || protocol === 'http:' ? origin : null;
  } catch {
    return null;
  }
}

export function createBridge(parent: Window | null, origin: string | null): Bridge {
  let opened = false;
  let controls: Controls | null = null;
  let failure: Extract<PlayerEvent, { type: 'error' }> | null = null;

  const send = (event: PlayerEvent) => parent?.postMessage(wrap(event), origin ?? '*');
  const announce = () => {
    if (failure) send(failure);
    else if (controls) {
      const { duration, qualities } = controls.state();
      send({ type: 'ready', duration, qualities });
    }
  };
  const onMessage = (event: MessageEvent) => {
    const command = readCommand(event, { parent, parentOrigin: origin });
    if (!command) return;
    if (command.type === 'hello') announce();
    else if (command.type === 'getState')
      send({ type: 'state', requestId: command.requestId, ...(controls?.state() ?? IDLE) });
    else controls?.run(command);
  };

  return {
    connect() {
      window.addEventListener('message', onMessage);
      // Once per page load: React's development mode connects twice.
      if (!opened) send({ type: 'loading' });
      opened = true;
      return () => window.removeEventListener('message', onMessage);
    },
    attach(next) {
      controls = next;
      announce();
      return () => {
        if (controls === next) controls = null;
      };
    },
    send,
    fail(code, message) {
      failure = { type: 'error', code, message };
      announce();
    },
  };
}
