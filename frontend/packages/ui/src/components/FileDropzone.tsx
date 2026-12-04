'use client';

import CloudUploadRounded from '@mui/icons-material/CloudUploadRounded';
import { useId, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';

export interface RejectedFile {
  file: File;
  reason: string;
}

export interface FileDropzoneProps {
  onFiles: (accepted: File[], rejected: RejectedFile[]) => void;
  /** MIME types or extensions, e.g. `['video/*']` or `['.srt', '.vtt']`. */
  accept?: string[];
  multiple?: boolean;
  /** Bytes. */
  maxSize?: number;
  title?: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}

export function matchesAccept(file: File, accept: string[] | undefined): boolean {
  if (!accept || accept.length === 0) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return accept.some((rule) => {
    const r = rule.trim().toLowerCase();
    if (r.startsWith('.')) return name.endsWith(r);
    if (r.endsWith('/*')) return type.startsWith(r.slice(0, -1));
    return type === r;
  });
}

/**
 * Sizes in decimal (SI) units, 1 GB = 1000 MB = 10^9 bytes: the unit billing meters bandwidth and
 * storage in, so meters, charts and invoices agree.
 */
export function formatBytes(bytes: number): string {
  if (Math.abs(bytes) < 1000) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB', 'TB', 'PB'];
  let v = bytes / 1000;
  let i = 0;
  while (Math.abs(v) >= 999.5 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${v.toFixed(Math.abs(v) >= 10 ? 0 : 1)} ${units[i]}`;
}

/** Drag-and-drop area that is also a keyboard-operable button opening the file picker. */
export function FileDropzone({
  onFiles,
  accept,
  multiple = true,
  maxSize,
  title = 'Drag files here or click to browse',
  hint,
  disabled,
}: FileDropzoneProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const handle = (list: FileList | null) => {
    if (!list) return;
    const files = Array.from(list).slice(0, multiple ? undefined : 1);
    const accepted: File[] = [];
    const rejected: RejectedFile[] = [];
    for (const file of files) {
      if (!matchesAccept(file, accept)) rejected.push({ file, reason: 'File type not supported' });
      else if (maxSize !== undefined && file.size > maxSize)
        rejected.push({ file, reason: `Larger than ${formatBytes(maxSize)}` });
      else accepted.push(file);
    }
    onFiles(accepted, rejected);
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!disabled) handle(e.dataTransfer.files);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      input.current?.click();
    }
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-disabled={disabled || undefined}
      aria-describedby={hint ? `${id}-hint` : undefined}
      onClick={() => !disabled && input.current?.click()}
      onKeyDown={onKeyDown}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      data-dragging={dragging || undefined}
      className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[20px] border-2 border-dashed px-6 py-10 text-center transition-colors ${
        dragging ? 'border-primary bg-primary-soft' : 'border-border bg-card hover:border-primary'
      } ${disabled ? 'pointer-events-none opacity-50' : ''}`}
    >
      <CloudUploadRounded aria-hidden className="text-primary" fontSize="large" />
      <span className="font-semibold text-text">{title}</span>
      {hint ? (
        <span id={`${id}-hint`} className="text-xs text-text-muted">
          {hint}
        </span>
      ) : null}
      <input
        ref={input}
        type="file"
        hidden
        multiple={multiple}
        accept={accept?.join(',')}
        data-testid="file-input"
        onChange={(e) => {
          handle(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
}
