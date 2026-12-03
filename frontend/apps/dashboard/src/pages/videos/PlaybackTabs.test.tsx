import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { VIDEO_ID, videoDetail } from '../../test/fixtures';
import { renderWithProviders } from '../../test/render';
import { mockServer } from '../../test/server';
import { ChaptersTab } from './ChaptersTab';
import { SubtitlesTab } from './SubtitlesTab';

afterEach(() => vi.unstubAllGlobals());

describe('Chapters tab', () => {
  it('saves chapters in time order', async () => {
    const user = userEvent.setup();
    const { calls } = mockServer({
      [`GET /api/app/videos/${VIDEO_ID}/chapters/`]: {
        body: { chapters: [{ start: 0, title: 'Welcome' }] },
      },
      [`PUT /api/app/videos/${VIDEO_ID}/chapters/`]: (call) => ({ body: call.body }),
    });
    renderWithProviders(<ChaptersTab video={videoDetail()} canEdit />);

    expect(await screen.findByLabelText('Chapter 1 start')).toHaveValue('0:00');
    const save = screen.getByRole('button', { name: 'Save chapters' });
    expect(save).toBeDisabled();

    // Added out of order: 2:00 before 1:05.5.
    await user.click(screen.getByRole('button', { name: 'Add chapter' }));
    await user.type(screen.getByLabelText('Chapter 2 start'), '2:00');
    await user.type(screen.getByLabelText('Chapter 2 title'), 'Wrap-up');
    await user.click(screen.getByRole('button', { name: 'Add chapter' }));
    await user.type(screen.getByLabelText('Chapter 3 start'), '1:05.5');
    await user.type(screen.getByLabelText('Chapter 3 title'), 'The demo');
    await user.click(save);

    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
      chapters: [
        { start: 0, title: 'Welcome' },
        { start: 65.5, title: 'The demo' },
        { start: 120, title: 'Wrap-up' },
      ],
    });
    // The editor shows the saved order.
    await waitFor(() => expect(screen.getByLabelText('Chapter 2 title')).toHaveValue('The demo'));
    expect(screen.getByLabelText('Chapter 3 start')).toHaveValue('2:00');
  });

  it('explains a time it cannot read instead of saving', async () => {
    const user = userEvent.setup();
    const { calls } = mockServer({
      [`GET /api/app/videos/${VIDEO_ID}/chapters/`]: { body: { chapters: [] } },
    });
    renderWithProviders(<ChaptersTab video={videoDetail()} canEdit />);
    await user.click(await screen.findByRole('button', { name: 'Add chapter' }));
    await user.clear(screen.getByLabelText('Chapter 1 start'));
    await user.type(screen.getByLabelText('Chapter 1 start'), 'soon');
    await user.type(screen.getByLabelText('Chapter 1 title'), 'Intro');
    await user.click(screen.getByRole('button', { name: 'Save chapters' }));
    expect(await screen.findByText(/write the time as 1:30/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });
});

describe('Subtitles tab', () => {
  it('uploads a caption file as multipart form data', async () => {
    const user = userEvent.setup();
    const track = {
      id: 3,
      language: 'en',
      label: 'English',
      source: 'upload',
      status: 'ready',
      error_message: '',
      original_filename: 'intro.en.vtt',
      is_default: true,
      enabled: true,
      cue_count: 12,
      created_at: '2026-12-02T10:00:00Z',
      updated_at: '2026-12-02T10:00:00Z',
    };
    let tracks: (typeof track)[] = [];
    const { calls, fetchMock } = mockServer({
      [`GET /api/app/videos/${VIDEO_ID}/subtitles/`]: () => ({ body: tracks }),
      [`POST /api/app/videos/${VIDEO_ID}/subtitles/`]: () => {
        tracks = [track];
        return { status: 201, body: { ...track, cues: [] } };
      },
    });
    renderWithProviders(<SubtitlesTab video={videoDetail()} canEdit />);

    const upload = await screen.findByRole('button', { name: 'Upload' });
    expect(upload).toBeDisabled();
    await user.type(screen.getByLabelText('Language code'), 'en');
    await user.type(screen.getByLabelText('Name shown to viewers'), 'English');
    const file = new File(['WEBVTT\n\n00:00.000 --> 00:02.000\nHello\n'], 'intro.en.vtt', {
      type: 'text/vtt',
    });
    await user.upload(screen.getByLabelText('Caption file'), file);
    await user.click(upload);

    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const [, init] = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')!;
    const form = init!.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('language')).toBe('en');
    expect(form.get('label')).toBe('English');
    expect((form.get('file') as File).name).toBe('intro.en.vtt');
    // No JSON content type: the browser sets the multipart boundary itself.
    expect(new Headers(init!.headers).get('Content-Type')).toBeNull();
    expect(new Headers(init!.headers).get('X-CSRFToken')).toBe('test-token');

    expect(await screen.findByText('12 captions added.')).toBeInTheDocument();
    expect(await screen.findByLabelText('Show English to viewers')).toBeChecked();
  });
});
