import { afterEach, describe, expect, it, vi } from 'vitest';

import type { VideoDetail, VideoPage } from './api';
import { queryClient } from './queries';
import { handleMessage } from './realtime';
import { useUploads } from './uploads';
import { videoKeys } from './videos';

const video = (id: string, status: VideoDetail['status'], progress = 0) =>
  ({ id, title: id, status, progress }) as VideoDetail;

afterEach(() => {
  queryClient.clear();
  useUploads.setState({ items: [] });
  vi.useRealTimers();
});

describe('video.progress events', () => {
  it('patch cached lists, the open video and the upload panel', () => {
    vi.useFakeTimers();
    const filters = { sort: 'newest' as const };
    queryClient.setQueryData<VideoPage>(videoKeys.list(filters), {
      count: 2,
      next: null,
      previous: null,
      results: [video('a', 'processing', 10), video('b', 'ready', 100)],
    });
    queryClient.setQueryData(videoKeys.detail('a'), video('a', 'processing', 10));
    useUploads.getState().upsert('file-a', { videoId: 'a', phase: 'processing' });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    handleMessage(
      JSON.stringify({ type: 'video.progress', videoId: 'a', status: 'processing', progress: 55 }),
    );
    const page = queryClient.getQueryData<VideoPage>(videoKeys.list(filters))!;
    expect(page.results[0]).toMatchObject({ status: 'processing', progress: 55 });
    expect(page.results[1]).toMatchObject({ status: 'ready', progress: 100 });
    expect(queryClient.getQueryData<VideoDetail>(videoKeys.detail('a'))!.progress).toBe(55);
    expect(useUploads.getState().items[0]!.processing).toBe(55);
    vi.advanceTimersByTime(1000);
    expect(invalidate).not.toHaveBeenCalled(); // same status: no refetch

    handleMessage(
      JSON.stringify({ type: 'video.progress', videoId: 'a', status: 'ready', progress: 100 }),
    );
    expect(useUploads.getState().items[0]!.phase).toBe('ready');
    vi.advanceTimersByTime(1000);
    expect(invalidate).toHaveBeenCalled(); // status changed: lists and usage refresh
  });

  it('ignores junk and unknown messages', () => {
    expect(() => handleMessage('not json')).not.toThrow();
    expect(() => handleMessage(JSON.stringify({ type: 'pong' }))).not.toThrow();
  });
});
