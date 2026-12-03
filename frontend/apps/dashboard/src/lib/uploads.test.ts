import { beforeEach, describe, expect, it } from 'vitest';

import { partSize, useUploads } from './uploads';

const MIB = 1024 * 1024;

describe('partSize', () => {
  it('uses 8 MiB parts for ordinary files', () => {
    expect(partSize(1)).toBe(8 * MIB);
    expect(partSize(5 * 1024 * MIB)).toBe(8 * MIB);
  });

  it('grows in whole MiB so huge files stay under 10,000 parts', () => {
    const size = 100 * 1024 ** 3; // 100 GB
    const part = partSize(size);
    expect(part % MIB).toBe(0);
    expect(Math.ceil(size / part)).toBeLessThan(10_000);
  });
});

describe('upload store', () => {
  beforeEach(() => useUploads.setState({ items: [], panelOpen: false }));

  it('tracks a file from bytes sent to processing to ready', () => {
    const { upsert } = useUploads.getState();
    upsert('f1', { name: 'intro.mp4', size: 100 });
    upsert('f1', { videoId: 'v1', uploaded: 0.5 });
    expect(useUploads.getState().items[0]).toMatchObject({ phase: 'uploading', uploaded: 0.5 });

    // Progress for a file still uploading is ignored: the bytes are what matter there.
    useUploads.getState().onVideoProgress('v1', 'processing', 10);
    expect(useUploads.getState().items[0]!.processing).toBe(0);

    upsert('f1', { phase: 'processing', uploaded: 1 });
    useUploads.getState().onVideoProgress('v1', 'processing', 40);
    useUploads.getState().onVideoProgress('v1', 'processing', 30); // late event, never goes back
    expect(useUploads.getState().items[0]).toMatchObject({ phase: 'processing', processing: 40 });

    useUploads.getState().onVideoProgress('v1', 'ready', 100);
    expect(useUploads.getState().items[0]!.phase).toBe('ready');
  });

  it('clears finished rows and keeps the active ones', () => {
    const { upsert } = useUploads.getState();
    upsert('a', { phase: 'uploading' });
    upsert('b', { phase: 'ready' });
    upsert('c', { phase: 'error', error: 'Storage limit reached' });
    upsert('d', { phase: 'processing' });
    useUploads.getState().clearFinished();
    expect(useUploads.getState().items.map((i) => i.fileId)).toEqual(['a', 'd']);
  });
});
