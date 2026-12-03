import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

import type { MockName } from '@/content/schema';

/**
 * Renders a product mock by name. Each mock is its own chunk, so a page only downloads the mocks
 * it shows; they still render into the static HTML.
 */
const MOCKS: Record<MockName, ComponentType> = {
  player: dynamic(() => import('./PlayerMock').then((m) => m.PlayerMock)),
  watermark: dynamic(() => import('./WatermarkMock').then((m) => m.WatermarkMock)),
  piracy: dynamic(() => import('./PiracyMock').then((m) => m.PiracyMock)),
  chapters: dynamic(() => import('./ChaptersMock').then((m) => m.ChaptersMock)),
  captions: dynamic(() => import('./CaptionsMock').then((m) => m.CaptionsMock)),
  'cdn-map': dynamic(() => import('./CdnMapMock').then((m) => m.CdnMapMock)),
  upload: dynamic(() => import('./UploadMock').then((m) => m.UploadMock)),
  devices: dynamic(() => import('./DevicesMock').then((m) => m.DevicesMock)),
  'app-integrity': dynamic(() => import('./AppIntegrityMock').then((m) => m.AppIntegrityMock)),
  code: dynamic(() => import('./CodeMock').then((m) => m.CodeMock)),
  live: dynamic(() => import('./LiveMock').then((m) => m.LiveMock)),
  analytics: dynamic(() => import('./AnalyticsMock').then((m) => m.AnalyticsMock)),
};

export function Mock({ name }: { name: MockName }) {
  const Component = MOCKS[name];
  return <Component />;
}
