// @vitest-environment jsdom
/**
 * Render smoke tests for the free tools. The heavy media libraries are mocked so a test fails if
 * rendering a page ever imports one: they must load only on demand, from the tool's own page.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { tools } from '@/content';
import { sampleStreams } from '@/content/tools';
import { site } from '@/content/site';
import type { CreateEngine } from '@/components/tools/player/engine';

import CaptionGeneratorPage from './caption-generator/page';
import DashPlayerTestPage from './dash-player-test/page';
import HlsPlayerTestPage from './hls-player-test/page';
import LiveBandwidthCalculatorPage from './live-bandwidth-calculator/page';
import ToolsPage from './page';
import VideoCompressorPage from './video-compressor/page';
import VodBandwidthCalculatorPage from './vod-bandwidth-calculator/page';

const heavy = vi.hoisted(() => ({ loaded: new Set<string>() }));
const fakeEngine = vi.hoisted(() => ({ create: vi.fn() }));

vi.mock('mediabunny', () => {
  heavy.loaded.add('mediabunny');
  return {};
});
vi.mock('@huggingface/transformers', () => {
  heavy.loaded.add('@huggingface/transformers');
  return {};
});
vi.mock('hls.js', () => {
  heavy.loaded.add('hls.js');
  return {};
});
vi.mock('dashjs', () => {
  heavy.loaded.add('dashjs');
  return {};
});
// The shared-link test loads a stream through a fake engine instead of hls.js.
vi.mock('@/components/tools/player/hls-engine', () => ({
  createEngine: ((...args) => fakeEngine.create(...args)) as CreateEngine,
}));

/** Test hrefs come from Next's Link outside a Next build, which drops trailing slashes. */
const path = (href: string | null) => (href ?? '').replace(/(.)\/$/, '$1');

const PAGES: [string, ComponentType][] = [
  ['vod-bandwidth-calculator', VodBandwidthCalculatorPage],
  ['live-bandwidth-calculator', LiveBandwidthCalculatorPage],
  ['video-compressor', VideoCompressorPage],
  ['caption-generator', CaptionGeneratorPage],
  ['hls-player-test', HlsPlayerTestPage],
  ['dash-player-test', DashPlayerTestPage],
];

beforeEach(() => {
  window.history.replaceState(null, '', '/tools/');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('tools index', () => {
  it('links to all six tools', () => {
    render(<ToolsPage />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveProperty(
      'textContent',
      'Free tools for video teams',
    );
    for (const tool of tools) {
      expect(path(screen.getByRole('link', { name: tool.name }).getAttribute('href'))).toBe(
        `/tools/${tool.slug}`,
      );
    }
  });
});

describe.each(PAGES)('%s page', (slug, Page) => {
  const tool = tools.find((t) => t.slug === slug)!;

  it('renders the tool, the sales card and the other tools', () => {
    render(<Page />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(tool.hero.title);

    const rail = screen.getByRole('complementary', { name: 'Free trial and more tools' });
    const trial = within(rail).getByRole('link', { name: 'Start free trial' });
    expect(trial.getAttribute('href')).toBe(site.signupUrl);

    const more = within(rail).getByRole('navigation', { name: 'More tools' });
    const hrefs = within(more)
      .getAllByRole('link')
      .map((a) => path(a.getAttribute('href')));
    expect(hrefs).toHaveLength(tools.length);
    expect(hrefs).not.toContain(`/tools/${slug}`);
    expect(hrefs).toContain('/tools');

    expect(screen.getByRole('heading', { name: 'How it works' })).toBeTruthy();
    expect(heavy.loaded).toEqual(new Set());
  });
});

describe('calculators', () => {
  it('computes the VOD estimate and follows the resolution presets', () => {
    render(<VodBandwidthCalculatorPage />);
    // Defaults: 5,000 kbps (1080p), 1,000 viewers, 30 minutes → 1,125 MB each, 1.13 TB in all.
    expect(screen.getByText('1.13 GB')).toBeTruthy();
    expect(screen.getByText('1.13 TB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '720p' }));
    // 2,800 kbps × 30 min → 630 MB each, 630 GB in all.
    expect(screen.getByText('630 MB')).toBeTruthy();
    expect(screen.getByText('630 GB')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Compare plans' })).toBeTruthy();
  });

  it('shows the peak delivery rate for live streams', () => {
    render(<LiveBandwidthCalculatorPage />);
    // Defaults: 5,000 kbps × 500 concurrent viewers = 2.5 Gbps.
    expect(screen.getByText('2.5 Gbps')).toBeTruthy();
  });
});

describe('media tools before a file is chosen', () => {
  it('keeps compression disabled and says files stay local', () => {
    render(<VideoCompressorPage />);
    expect(
      (screen.getByRole('button', { name: 'Compress video' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getAllByText(/never uploaded/i).length).toBeGreaterThan(0);
  });

  it('explains a missing WebCodecs instead of failing', () => {
    // jsdom has no WebCodecs, like an older browser.
    render(<VideoCompressorPage />);
    expect(screen.getByText('This browser cannot compress video')).toBeTruthy();
  });

  it('offers the three model sizes and an empty cue list', () => {
    render(<CaptionGeneratorPage />);
    for (const name of ['Fast', 'Balanced', 'Accurate'])
      expect(screen.getByRole('button', { name })).toBeTruthy();
    expect(screen.getByText('No captions yet')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Download SRT' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe('player tests', () => {
  it('suggests a sample stream without loading it', () => {
    render(<HlsPlayerTestPage />);
    const input = screen.getByLabelText('HLS stream URL') as HTMLInputElement;
    expect(input.value).toBe('');
    expect(input.placeholder).toBe(sampleStreams.hls[0].url);
    expect(screen.getByText('No stream loaded')).toBeTruthy();
    expect(fakeEngine.create).not.toHaveBeenCalled();
  });

  it('loads the stream from a shared link, without autoplay', async () => {
    const stream = 'https://streams.example.test/event/master.m3u8';
    window.history.replaceState(
      null,
      '',
      `/tools/hls-player-test/?src=${encodeURIComponent(stream)}`,
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('#EXTM3U\n#EXT-X-VERSION:3\n', { status: 200 })),
    );
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play');
    fakeEngine.create.mockResolvedValue({
      label: 'fake 1.0',
      stats: () => ({
        live: false,
        rendition: { index: 0, width: 1280, height: 720, bitrate: 2_800_000, codecs: 'avc1' },
        segmentSeconds: 6,
        bandwidth: 12_000_000,
        auto: true,
      }),
      renditions: () => [
        { index: 0, width: 1280, height: 720, bitrate: 2_800_000, codecs: 'avc1' },
      ],
      setRendition: () => {},
      destroy: () => {},
    });

    render(<HlsPlayerTestPage />);
    await waitFor(() => expect(screen.getByText('fake 1.0')).toBeTruthy());
    expect(fakeEngine.create.mock.calls[0]?.[1]).toBe(stream);
    expect((screen.getByLabelText('HLS stream URL') as HTMLInputElement).value).toBe(stream);
    expect(screen.getByText('On demand (VOD)')).toBeTruthy();
    expect(screen.getByText('6.00 s')).toBeTruthy();
    expect(screen.getByText('12 Mbps')).toBeTruthy();
    expect((screen.getByLabelText('Share link') as HTMLInputElement).value).toBe(
      `${window.location.origin}/tools/hls-player-test/?src=${encodeURIComponent(stream)}`,
    );
    await act(async () => {});
    expect(play).not.toHaveBeenCalled();
    expect(heavy.loaded).toEqual(new Set());
  });
});
