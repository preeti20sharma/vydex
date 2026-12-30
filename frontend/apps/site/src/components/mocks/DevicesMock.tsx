'use client';

import { SegmentedControl } from '@vaultstream/ui';
import { useState } from 'react';

import { MockWindow } from './parts';

const PLATFORMS = [
  { name: 'Chrome, Edge, Firefox', group: 'computer', protection: 'ClearKey', format: 'DASH' },
  { name: 'Safari on macOS', group: 'computer', protection: 'AES-128', format: 'HLS' },
  { name: 'Chrome on Android', group: 'phone', protection: 'ClearKey', format: 'DASH' },
  { name: 'Safari on iPhone and iPad', group: 'phone', protection: 'AES-128', format: 'HLS' },
] as const;

/** How the stream is encrypted in each browser. */
export function DevicesMock() {
  const [group, setGroup] = useState<'all' | 'computer' | 'phone'>('all');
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
            { value: 'computer', label: 'Computers' },
            { value: 'phone', label: 'Phones' },
          ]}
        />
        <table className="mt-4 w-full text-left text-sm">
          <caption className="sr-only">Encryption per browser</caption>
          <thead>
            <tr className="border-b border-border text-xs text-text-muted">
              <th scope="col" className="py-2 font-medium">
                Browser
              </th>
              <th scope="col" className="py-2 font-medium">
                Protection
              </th>
              <th scope="col" className="py-2 font-medium">
                Format
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.name} className="border-b border-border last:border-0">
                <td className="py-2.5 text-text">{p.name}</td>
                <td className="py-2.5">
                  <span className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">
                    {p.protection}
                  </span>
                </td>
                <td className="py-2.5 text-xs text-text-muted">{p.format}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </MockWindow>
  );
}
