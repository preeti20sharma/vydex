'use client';

import { SegmentedControl } from '@vaultstream/ui';
import { useState } from 'react';

import { MockWindow } from './parts';

const PLATFORMS = [
  { name: 'Chrome, Edge, Firefox', group: 'web', drm: 'Widevine', fallback: 'AES-128' },
  { name: 'Edge on Windows', group: 'web', drm: 'PlayReady', fallback: 'Widevine' },
  { name: 'Safari on macOS', group: 'web', drm: 'FairPlay', fallback: 'AES-128' },
  { name: 'Safari on iPhone and iPad', group: 'web', drm: 'FairPlay', fallback: 'AES-128' },
  { name: 'Android app', group: 'apps', drm: 'Widevine', fallback: 'Offline licence' },
  { name: 'iOS app', group: 'apps', drm: 'FairPlay', fallback: 'Offline licence' },
  {
    name: 'React Native and Flutter',
    group: 'apps',
    drm: 'Widevine / FairPlay',
    fallback: 'Native SDK',
  },
  { name: 'Android TV and Fire TV', group: 'tv', drm: 'Widevine', fallback: 'AES-128' },
] as const;

/** Which DRM system protects playback on each platform. */
export function DevicesMock() {
  const [group, setGroup] = useState<'all' | 'web' | 'apps' | 'tv'>('all');
  const rows = PLATFORMS.filter((p) => group === 'all' || p.group === group);
  return (
    <MockWindow title="Device compatibility">
      <div className="p-5">
        <SegmentedControl
          aria-label="Platform type"
          size="sm"
          value={group}
          onChange={setGroup}
          options={[
            { value: 'all', label: 'All' },
            { value: 'web', label: 'Browsers' },
            { value: 'apps', label: 'Apps' },
            { value: 'tv', label: 'TV' },
          ]}
        />
        <table className="mt-4 w-full text-left text-sm">
          <caption className="sr-only">DRM system per platform</caption>
          <thead>
            <tr className="border-b border-border text-xs text-text-muted">
              <th scope="col" className="py-2 font-medium">
                Platform
              </th>
              <th scope="col" className="py-2 font-medium">
                Protection
              </th>
              <th scope="col" className="py-2 font-medium">
                Fallback
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.name} className="border-b border-border last:border-0">
                <td className="py-2.5 text-text">{p.name}</td>
                <td className="py-2.5">
                  <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">
                    {p.drm}
                  </span>
                </td>
                <td className="py-2.5 text-xs text-text-muted">{p.fallback}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </MockWindow>
  );
}
