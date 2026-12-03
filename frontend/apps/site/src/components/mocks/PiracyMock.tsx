'use client';

import { Badge, Button } from '@vaultstream/ui';
import { useState } from 'react';

import { MockWindow } from './parts';

type Priority = 'High' | 'Medium' | 'Low';
const ROWS: { user: string; blocked: number; reason: string; score: number; priority: Priority }[] =
  [
    {
      user: 'learner-1042',
      blocked: 14,
      reason: 'Sessions from 4 countries in an hour',
      score: 92,
      priority: 'High',
    },
    { user: 'learner-0381', blocked: 6, reason: 'Headless browser', score: 71, priority: 'High' },
    {
      user: 'learner-2210',
      blocked: 3,
      reason: 'Embed on a non-whitelisted domain',
      score: 44,
      priority: 'Medium',
    },
    { user: 'learner-0917', blocked: 1, reason: 'Expired OTP reused', score: 17, priority: 'Low' },
  ];
const tone = { High: 'danger', Medium: 'warning', Low: 'neutral' } as const;

/** Piracy tracker: KPI tiles and a table of users with priority badges; "Block" works. */
export function PiracyMock() {
  const [blocked, setBlocked] = useState<string[]>([]);
  const kpis = [
    { label: 'Piracy attempts', value: '128' },
    { label: 'Blocked sessions', value: String(24 + blocked.length) },
    { label: 'Confirmed piracy', value: '3' },
  ];
  return (
    <MockWindow title="Piracy tracker · Last 30 days">
      <div className="grid grid-cols-3 gap-3 p-4">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-xl border border-border p-3">
            <p className="text-[11px] text-text-muted sm:text-xs">{k.label}</p>
            <p className="font-heading text-xl font-bold tabular-nums text-text">{k.value}</p>
          </div>
        ))}
      </div>
      <div className="overflow-x-auto px-4 pb-4">
        <table className="w-full min-w-[520px] text-left text-sm">
          <caption className="sr-only">Users with blocked sessions</caption>
          <thead>
            <tr className="border-b border-border text-xs text-text-muted">
              <th scope="col" className="py-2 font-medium">
                User ID
              </th>
              <th scope="col" className="py-2 font-medium">
                Reason
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Score
              </th>
              <th scope="col" className="py-2 font-medium">
                Priority
              </th>
              <th scope="col" className="py-2">
                <span className="sr-only">Action</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => {
              const isBlocked = blocked.includes(r.user);
              return (
                <tr key={r.user} className="border-b border-border last:border-0">
                  <td className="py-2.5 font-mono text-xs">{r.user}</td>
                  <td className="py-2.5 text-xs text-text-muted">{r.reason}</td>
                  <td className="py-2.5 text-right tabular-nums">{r.score}</td>
                  <td className="py-2.5">
                    <Badge tone={tone[r.priority]} label={r.priority} />
                  </td>
                  <td className="py-2.5 text-right">
                    <Button
                      size="sm"
                      variant={isBlocked ? 'ghost' : 'outline'}
                      disabled={isBlocked}
                      onClick={() => setBlocked((b) => [...b, r.user])}
                      aria-label={isBlocked ? `${r.user} blocked` : `Block ${r.user}`}
                    >
                      {isBlocked ? 'Blocked' : 'Block'}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </MockWindow>
  );
}
