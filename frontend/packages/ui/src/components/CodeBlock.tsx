'use client';

import CheckRounded from '@mui/icons-material/CheckRounded';
import ContentCopyRounded from '@mui/icons-material/ContentCopyRounded';
import { useEffect, useId, useState } from 'react';

export interface CodeSample {
  /** Tab label, e.g. "cURL", "Python". */
  label: string;
  language: string;
  code: string;
}

export interface CodeBlockProps {
  samples: CodeSample[];
  /** Optional file name or caption shown in the header. */
  title?: string;
  /** Persist the chosen language across blocks on the page. */
  storageKey?: string;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Dark code panel with language tabs and a copy button. */
export function CodeBlock({ samples, title, storageKey }: CodeBlockProps) {
  const id = useId();
  const [index, setIndex] = useState(() => {
    if (!storageKey || typeof localStorage === 'undefined') return 0;
    const saved = localStorage.getItem(storageKey);
    const i = samples.findIndex((s) => s.label === saved);
    return i >= 0 ? i : 0;
  });
  const [copied, setCopied] = useState(false);
  const current = samples[index] ?? samples[0];

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  if (!current) return null;

  const select = (i: number) => {
    setIndex(i);
    const label = samples[i]?.label;
    if (storageKey && label) localStorage.setItem(storageKey, label);
  };

  return (
    <div className="overflow-hidden rounded-[20px] border border-white/10 bg-ink text-white">
      <div className="flex items-center gap-2 border-b border-white/10 px-3">
        {title ? (
          <span className="px-1 py-2.5 font-mono text-xs text-white/60">{title}</span>
        ) : null}
        {samples.length > 1 ? (
          <div role="tablist" aria-label="Language" className="flex overflow-x-auto">
            {samples.map((s, i) => (
              <button
                key={s.label}
                type="button"
                role="tab"
                id={`${id}-tab-${i}`}
                aria-selected={i === index}
                aria-controls={`${id}-panel`}
                onClick={() => select(i)}
                className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors ${
                  i === index
                    ? 'border-primary-hover text-white'
                    : 'border-transparent text-white/60 hover:text-white'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        ) : null}
        <button
          type="button"
          onClick={async () => setCopied(await copyText(current.code))}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white/80 transition-colors hover:bg-white/10 hover:text-white"
          aria-label={copied ? 'Copied' : `Copy ${current.label} code`}
        >
          {copied ? <CheckRounded fontSize="inherit" /> : <ContentCopyRounded fontSize="inherit" />}
          <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre
        id={`${id}-panel`}
        role={samples.length > 1 ? 'tabpanel' : undefined}
        aria-labelledby={samples.length > 1 ? `${id}-tab-${index}` : undefined}
        tabIndex={0}
        className="m-0 overflow-x-auto p-4 font-mono text-[13px] leading-relaxed"
      >
        <code data-language={current.language}>{current.code}</code>
      </pre>
    </div>
  );
}
