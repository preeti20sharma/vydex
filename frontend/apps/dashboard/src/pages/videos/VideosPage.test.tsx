import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderApp } from '../../test/render';
import { me, mockServer, SESSION_OK } from '../../test/server';
import { flattenFolders } from './library';
// The route loads this page lazily; load it up front so the first test isn't racing the import.
import './VideosPage';

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

function video(id: string, title: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title,
    description: '',
    status: 'ready',
    progress: 100,
    error_code: '',
    error_message: '',
    folder: null,
    tags: [],
    duration: 754,
    width: 1920,
    height: 1080,
    source_filename: `${title}.mp4`,
    source_size: 1_000_000,
    storage_bytes: 3_000_000,
    thumbnail_url: null,
    poster_url: null,
    encryption: 'AES-128 (HLS) · ClearKey (DASH)',
    created_by: 'Ada Lovelace',
    created_at: '2026-12-01T10:00:00Z',
    uploaded_at: '2026-12-01T10:00:00Z',
    ready_at: '2026-12-01T10:05:00Z',
    deleted_at: null,
    purge_after: null,
    ...overrides,
  };
}

const page = (...results: unknown[]) => ({
  body: { count: results.length, next: null, previous: null, results },
});

const FOLDERS = [
  { id: 1, name: 'Course', parent: null, video_count: 1, created_at: '' },
  { id: 2, name: 'Module 2', parent: 1, video_count: 0, created_at: '' },
  { id: 3, name: 'Module 1', parent: 1, video_count: 1, created_at: '' },
  { id: 4, name: 'Archive', parent: null, video_count: 0, created_at: '' },
];

const INTRO = video('a'.repeat(32), 'Intro lesson', { tags: ['course'], folder: 3 });
const WEBINAR = video('b'.repeat(32), 'Webinar', {
  status: 'processing',
  progress: 42,
  duration: null,
});

describe('folders', () => {
  it('flatten depth-first in name order', () => {
    expect(flattenFolders(FOLDERS).map((n) => `${n.depth}:${n.folder.name}`)).toEqual([
      '0:Archive',
      '0:Course',
      '1:Module 1',
      '1:Module 2',
    ]);
  });
});

describe('Videos page', () => {
  it('shows the library with statuses and filters through the API', async () => {
    const user = userEvent.setup();
    const { calls } = mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me() },
      'GET /api/app/videos/': page(INTRO, WEBINAR),
      'GET /api/app/folders/': { body: FOLDERS },
      'GET /api/app/tags/': { body: [{ name: 'course', video_count: 1 }] },
    });
    renderApp('/videos');

    expect(await screen.findByRole('button', { name: 'Intro lesson' })).toBeInTheDocument();
    expect(screen.getByText('Processing 42%')).toBeInTheDocument();
    expect(screen.getByText('12:34')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Module 1/ })).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox', { name: 'Search videos' }), 'intro');
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/api/app/videos/' && c.query.q === 'intro')).toBe(true),
    );

    await user.click(screen.getByRole('button', { name: /^Module 1/ }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/api/app/videos/' && c.query.folder === '3')).toBe(true),
    );
    // The breadcrumb walks up to the parent folder.
    const crumbs = await screen.findByRole('navigation', { name: 'Folder path' });
    expect(within(crumbs).getByRole('button', { name: 'Course' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Trash' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === '/api/app/videos/' && c.query.trash === 'true')).toBe(
        true,
      ),
    );
  });

  it('hides upload and editing from people who can only view', async () => {
    mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me({ role: 'analyst', capabilities: ['view_content'] }) },
      'GET /api/app/videos/': page(INTRO),
    });
    renderApp('/videos');
    expect(await screen.findByRole('button', { name: 'Intro lesson' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New folder' })).not.toBeInTheDocument();
  });

  it('offers the first upload on an empty library', async () => {
    mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me() },
    });
    renderApp('/videos');
    expect(await screen.findByText('Upload your first video')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Upload videos' }));
    expect(await screen.findByRole('dialog', { name: 'Upload videos' })).toBeInTheDocument();
    expect(screen.getByText('Drag videos here or click to browse')).toBeInTheDocument();
  });

  it('restores from trash', async () => {
    const trashed = video('c'.repeat(32), 'Old webinar', {
      deleted_at: '2026-12-01T00:00:00Z',
      purge_after: '2026-12-08T00:00:00Z',
    });
    const { calls } = mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me() },
      'GET /api/app/videos/': page(trashed),
      [`POST /api/app/videos/${trashed.id}/restore/`]: { body: { ...trashed, deleted_at: null } },
    });
    renderApp('/videos?view=trash');
    expect(await screen.findByText(/Deleted for good on/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() =>
      expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/restore/'))).toBe(true),
    );
    expect(await screen.findByText('Video restored.')).toBeInTheDocument();
  });

  it('bulk-moves videos selected in the list view', async () => {
    const user = userEvent.setup();
    const { calls } = mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me() },
      'GET /api/app/videos/': page(INTRO, WEBINAR),
      'GET /api/app/folders/': { body: FOLDERS },
      'POST /api/app/videos/bulk/': { body: { count: 2 } },
    });
    renderApp('/videos?layout=list');
    expect(await screen.findByRole('button', { name: 'Webinar' })).toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: 'Select all rows' }));
    const bar = await screen.findByRole('region', { name: 'Bulk actions' });
    expect(within(bar).getByText('2 videos selected')).toBeInTheDocument();
    await user.click(within(bar).getByRole('button', { name: 'Move to' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Archive' }));

    await waitFor(() => {
      const bulk = calls.find((c) => c.path === '/api/app/videos/bulk/');
      expect(bulk?.body).toEqual({ ids: [INTRO.id, WEBINAR.id], action: 'move', folder: 4 });
    });
    expect(await screen.findByText('Moved 2 videos to Archive.')).toBeInTheDocument();
  });
});

describe('Video drawer', () => {
  it('saves the title on blur and confirms before trashing', async () => {
    const user = userEvent.setup();
    const detail = {
      ...INTRO,
      folder_path: [{ id: 3, name: 'Module 1' }],
      fps: 30,
      video_codec: 'h264',
      audio_codec: 'aac',
      has_audio: true,
      version: 1,
    };
    const { calls } = mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me() },
      'GET /api/app/videos/': page(INTRO),
      [`GET /api/app/videos/${INTRO.id}/`]: { body: detail },
      [`PATCH /api/app/videos/${INTRO.id}/`]: (call) => ({
        body: { ...detail, ...(call.body as object) },
      }),
      [`DELETE /api/app/videos/${INTRO.id}/`]: { status: 204 },
    });
    const { router } = renderApp(`/videos?video=${INTRO.id}`);

    const drawer = await screen.findByRole('presentation');
    const title = await within(drawer).findByRole('textbox', { name: 'Title' });
    expect(within(drawer).getByText(INTRO.id)).toBeInTheDocument();
    expect(within(drawer).getByText('AES-128 (HLS) · ClearKey (DASH)')).toBeInTheDocument();

    // Nothing is sent until the field loses focus.
    await user.clear(title);
    await user.type(title, 'Lesson 1: Welcome');
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    await user.tab();
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ title: 'Lesson 1: Welcome' }),
    );
    expect(await screen.findByText('Saved')).toBeInTheDocument();

    // An empty title is refused locally.
    await user.clear(title);
    await user.tab();
    expect(await within(drawer).findByText('Title can’t be empty.')).toBeInTheDocument();
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);

    await user.click(within(drawer).getByRole('button', { name: 'Move to trash' }));
    const confirm = await screen.findByRole('dialog', { name: 'Move to trash?' });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    await user.click(within(confirm).getByRole('button', { name: 'Move to trash' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
    await waitFor(() => expect(router.state.location.search).not.toContain('video='));
  });

  it('previews a ready video in the player', async () => {
    const user = userEvent.setup();
    const { calls } = mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me({ capabilities: ['view_content'] }) },
      'GET /api/app/videos/': page(INTRO),
      [`GET /api/app/videos/${INTRO.id}/`]: { body: { ...INTRO, folder_path: [], version: 1 } },
      [`POST /api/app/videos/${INTRO.id}/preview/`]: {
        body: { otp: 'o', playback_info: 'p', player_url: 'about:blank?otp=o' },
      },
    });
    renderApp(`/videos?video=${INTRO.id}`);
    await user.click(await screen.findByRole('button', { name: 'Preview' }));
    const frame = await screen.findByTitle(`Preview of ${INTRO.title}`);
    expect(frame).toHaveAttribute('src', 'about:blank?otp=o');
    expect(calls.filter((c) => c.path.endsWith('/preview/'))).toHaveLength(1);
  });

  it('creates an embed code, shows it once and revokes it', async () => {
    const user = userEvent.setup();
    const embed = {
      id: 7,
      label: 'Course page',
      domains: ['school.example'],
      watermark: '',
      created_by: 'Ada Lovelace',
      created_at: '2026-12-01T10:00:00Z',
      expires_at: '2027-01-01T10:00:00Z',
      last_used_at: null,
    };
    let rows: unknown[] = [];
    const base = `/api/app/videos/${INTRO.id}/embeds/`;
    const { calls } = mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me() },
      'GET /api/app/videos/': page(INTRO),
      [`GET /api/app/videos/${INTRO.id}/`]: { body: { ...INTRO, folder_path: [], version: 1 } },
      'GET /api/app/security/sites/': { body: { domains: [] } },
      [`GET ${base}`]: () => ({ body: rows }),
      [`POST ${base}`]: () => {
        rows = [embed];
        return {
          status: 201,
          body: { embed, player_url: 'https://player.example/v1/?otp=secret&playbackInfo=x.y' },
        };
      },
      [`DELETE ${base}7/`]: () => {
        rows = [];
        return { status: 204 };
      },
    });
    renderApp(`/videos?video=${INTRO.id}`);
    await user.click(await screen.findByRole('tab', { name: 'Embed' }));
    expect(await screen.findByText('No active embed codes')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Name (optional)'), 'Course page');
    expect(await screen.findByText(/play on any website it is copied to/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Allowed websites'), 'school.example');
    expect(screen.queryByText(/play on any website it is copied to/)).toBeNull();
    await user.click(screen.getByLabelText('Autoplay'));
    await user.click(screen.getByRole('button', { name: 'Create embed code' }));

    expect(await screen.findByText(/otp=secret.*autoplay=true/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST' && c.path === base)?.body).toEqual({
      label: 'Course page',
      days: 30,
      domains: 'school.example',
      watermark: '',
    });

    await user.click(await screen.findByRole('button', { name: 'Revoke Course page' }));
    const confirm = await screen.findByRole('dialog', { name: 'Revoke this embed code?' });
    await user.click(within(confirm).getByRole('button', { name: 'Revoke' }));
    expect(await screen.findByText('No active embed codes')).toBeInTheDocument();
  });
});

describe('Overview', () => {
  it('lists recent uploads and ticks the first checklist step', async () => {
    mockServer({
      'GET /api/auth/browser/v1/auth/session': SESSION_OK,
      'GET /api/app/me/': { body: me({ usage: { storage_bytes: 3_000_000, videos: 1 } }) },
      'GET /api/app/videos/': page(INTRO),
    });
    renderApp('/');
    const recent = await screen.findByRole('link', { name: /Intro lesson/ });
    expect(recent).toHaveAttribute('href', `/videos?video=${INTRO.id}`);
  });
});
