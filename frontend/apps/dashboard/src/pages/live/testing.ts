/** API fixtures for the Live page tests (imported by tests only). */
import type {
  CreatedStream,
  LiveAccess,
  LiveSession,
  LiveStream,
  Poll,
  StreamHealth,
} from '../../lib/live';

export const STREAM_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
export const STREAM_KEY = `${STREAM_ID}?key=lsk_SecretKey1234567890abcd`;

export function liveAccess(overrides: Partial<LiveAccess> = {}): LiveAccess {
  return {
    allowed: true,
    plan_id: 'live-growth',
    plan_name: 'Live Growth',
    trial: false,
    expires_at: '2027-01-01T00:00:00Z',
    features: { latency: true, dvr: true, recording: true, chat: true, polls: true },
    concurrent_viewers: 500,
    required_plan: null,
    ...overrides,
  };
}

const INGEST = {
  rtmp: {
    server: 'rtmp://localhost:1935/live',
    stream_key: `${STREAM_ID}?key=lsk_****abcd`,
    url: `rtmp://localhost:1935/live/${STREAM_ID}?key=lsk_****abcd`,
  },
  srt: { url: `srt://localhost:8890?streamid=publish:live/${STREAM_ID}:****abcd` },
};

export function liveStream(overrides: Partial<LiveStream> = {}): LiveStream {
  return {
    id: STREAM_ID,
    title: 'Town hall',
    description: '',
    status: 'idle',
    scheduled_at: null,
    chat_mode: 'anonymous',
    slow_mode_seconds: 0,
    dvr_enabled: true,
    dvr_window: 1800,
    record: true,
    latency_mode: 'normal',
    player: null,
    domains: [],
    ip_geo: {},
    watermark: [],
    watermark_template: null,
    is_sample: false,
    started_at: null,
    ended_at: null,
    end_reason: '',
    key_rotated_at: null,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    stream_key_masked: 'lsk_****abcd',
    ingest: INGEST,
    viewers: 0,
    current_session: null,
    last_session: null,
    ...overrides,
  };
}

export function created(stream = liveStream()): CreatedStream {
  return {
    stream,
    stream_key: STREAM_KEY,
    ingest: {
      rtmp: {
        server: INGEST.rtmp.server,
        stream_key: STREAM_KEY,
        url: `${INGEST.rtmp.server}/${STREAM_KEY}`,
      },
      srt: { url: `srt://localhost:8890?streamid=publish:live/${STREAM_ID}:lsk_SecretKey` },
    },
  };
}

export function health(overrides: Partial<StreamHealth> = {}): StreamHealth {
  return {
    status: 'live',
    viewers: 12,
    peak_viewers: 30,
    session: null,
    samples: [0, 1, 2].map((i) => ({
      at: `2026-12-04T10:0${i}:00Z`,
      bitrate_kbps: 4500 + i * 100,
      fps: 30,
      keyframe_interval: 2,
      readers: 2,
      viewers: 10 + i,
      speed: 1,
      status: 'good' as const,
      issues: [],
    })),
    ...overrides,
  };
}

export function poll(id: number, overrides: Partial<Poll> = {}): Poll {
  return {
    id,
    kind: 'poll',
    question: 'Which topic next?',
    options: ['Encoders', 'Chat'],
    correct_option: null,
    status: 'draft',
    revealed: false,
    opened_at: null,
    closed_at: null,
    created_at: '2026-12-04T10:00:00Z',
    results: { counts: [0, 0], total: 0 },
    ...overrides,
  };
}

export function broadcast(id: number, overrides: Partial<LiveSession> = {}): LiveSession {
  return {
    id,
    status: 'ended',
    started_at: '2026-12-03T10:00:00Z',
    ended_at: '2026-12-03T11:00:00Z',
    end_reason: 'stopped',
    duration: 3600,
    peak_viewers: 42,
    segment_seconds: 4,
    record: true,
    recording_status: 'ready',
    recording_error: '',
    video: { id: 'v'.repeat(32), title: 'Town hall (recording)', status: 'ready' },
    last_health: null,
    ...overrides,
  };
}
