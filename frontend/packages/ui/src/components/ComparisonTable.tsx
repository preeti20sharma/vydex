'use client';

import CheckRounded from '@mui/icons-material/CheckRounded';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import RemoveRounded from '@mui/icons-material/RemoveRounded';
import Tooltip from '@mui/material/Tooltip';
import type { ReactNode } from 'react';

export type CellValue = boolean | string | number | null;

export interface ComparisonColumn {
  key: string;
  label: ReactNode;
  sublabel?: ReactNode;
  highlighted?: boolean;
}

export interface ComparisonRow {
  key: string;
  label: string;
  /** Explanation shown in a tooltip next to the row label. */
  tooltip?: string;
  values: Record<string, CellValue>;
}

export interface ComparisonSection {
  title: string;
  rows: ComparisonRow[];
}

export interface ComparisonTableProps {
  caption: string;
  columns: ComparisonColumn[];
  sections: ComparisonSection[];
  /** Max height before the body scrolls under the sticky header. */
  maxHeight?: number | string;
}

function Cell({ value }: { value: CellValue }) {
  if (value === true)
    return (
      <>
        <CheckRounded fontSize="small" className="text-primary" aria-hidden />
        <span className="sr-only">Included</span>
      </>
    );
  if (value === false || value === null)
    return (
      <>
        <RemoveRounded fontSize="small" className="text-text-muted/60" aria-hidden />
        <span className="sr-only">Not included</span>
      </>
    );
  return <span className="text-sm text-text">{value}</span>;
}

/** Plan or competitor comparison with a sticky header row, a sticky first column, and row tooltips. */
export function ComparisonTable({
  caption,
  columns,
  sections,
  maxHeight = '70vh',
}: ComparisonTableProps) {
  return (
    <div
      className="overflow-auto rounded-[20px] border border-border bg-card"
      style={{ maxHeight }}
    >
      <table className="w-full min-w-[720px] border-separate border-spacing-0 text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky left-0 top-0 z-30 border-b border-border bg-card px-4 py-4 text-sm font-semibold text-text-muted"
            >
              Feature
            </th>
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={`sticky top-0 z-20 border-b border-border px-4 py-4 text-center ${
                  c.highlighted ? 'bg-primary-soft' : 'bg-card'
                }`}
              >
                <span className="block font-heading text-base font-bold text-text">{c.label}</span>
                {c.sublabel ? (
                  <span className="block text-xs font-medium text-text-muted">{c.sublabel}</span>
                ) : null}
              </th>
            ))}
          </tr>
        </thead>
        {sections.map((section) => (
          <tbody key={section.title}>
            <tr>
              <th
                scope="colgroup"
                colSpan={columns.length + 1}
                className="sticky left-0 border-b border-border bg-bg px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-text-muted"
              >
                {section.title}
              </th>
            </tr>
            {section.rows.map((row) => (
              <tr key={row.key} className="hover:bg-primary-soft/50">
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-b border-border bg-card px-4 py-3 text-sm font-medium text-text"
                >
                  <span className="inline-flex items-center gap-1.5">
                    {row.label}
                    {row.tooltip ? (
                      <Tooltip title={row.tooltip}>
                        <button
                          type="button"
                          aria-label={`About ${row.label}`}
                          className="inline-flex text-text-muted hover:text-primary"
                        >
                          <InfoOutlined sx={{ fontSize: 16 }} />
                        </button>
                      </Tooltip>
                    ) : null}
                  </span>
                </th>
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={`border-b border-border px-4 py-3 text-center ${c.highlighted ? 'bg-primary-soft' : ''}`}
                  >
                    <Cell value={row.values[c.key] ?? null} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
