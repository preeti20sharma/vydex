import type { ReactNode } from 'react';

import { CheckIcon, ChevronIcon } from './icons';

export interface MenuItem {
  key: string;
  label: ReactNode;
  /** Shown on the right of a row that opens a sub-menu. */
  value?: ReactNode;
  selected?: boolean;
  onSelect: () => void;
}

/** A popover list above the control bar. Rows are buttons; arrow keys are handled by the browser's tab order. */
export function Menu({
  title,
  items,
  onBack,
  footer,
  label,
}: {
  title?: string;
  items: MenuItem[];
  onBack?: () => void;
  footer?: ReactNode;
  label: string;
}) {
  return (
    <div
      role="menu"
      aria-label={label}
      className="absolute bottom-14 right-2 z-40 max-h-[70%] w-56 overflow-y-auto rounded-lg bg-black/85 py-1 text-sm text-white shadow-xl ring-1 ring-white/10 backdrop-blur"
      onClick={(event) => event.stopPropagation()}
    >
      {title && (
        <button
          type="button"
          className="flex w-full items-center gap-2 border-b border-white/10 px-3 py-2 text-left font-semibold hover:bg-white/10"
          onClick={onBack}
          disabled={!onBack}
        >
          {onBack && <ChevronIcon back className="text-base" />}
          {title}
        </button>
      )}
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role={item.value === undefined ? 'menuitemradio' : 'menuitem'}
          aria-checked={item.value === undefined ? !!item.selected : undefined}
          className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-white/10 focus-visible:bg-white/15 focus-visible:outline-none"
          onClick={item.onSelect}
        >
          <span className="w-4 shrink-0 text-[var(--vs-primary)]">
            {item.selected && <CheckIcon />}
          </span>
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          {item.value !== undefined && (
            <span className="flex items-center gap-1 text-white/60">
              {item.value}
              <ChevronIcon />
            </span>
          )}
        </button>
      ))}
      {footer && (
        <div className="border-t border-white/10 px-3 py-2 text-xs text-white/50">{footer}</div>
      )}
    </div>
  );
}
