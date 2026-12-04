import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

import { CheckIcon, ChevronIcon } from './icons';

export interface MenuItem {
  key: string;
  label: ReactNode;
  /** Shown on the right of a row that opens a sub-menu. */
  value?: ReactNode;
  selected?: boolean;
  onSelect: () => void;
}

const ITEM = '[role^="menuitem"]:not([disabled])';

/**
 * A popover menu above the control bar, keyboard-operable the WAI-ARIA way: it takes focus when it
 * opens (the checked row, else the first), Up/Down/Home/End move between rows, Escape closes it,
 * and focus goes back to the button that opened it when it closes.
 */
export function Menu({
  title,
  items,
  onBack,
  onClose,
  footer,
  label,
}: {
  title?: string;
  items: MenuItem[];
  onBack?: () => void;
  onClose?: () => void;
  footer?: ReactNode;
  label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  // Layout effects: the cleanup runs while the menu is still in the document, so it can tell
  // whether focus was inside it.
  useLayoutEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const menu = ref.current;
    const rows = Array.from(menu?.querySelectorAll<HTMLElement>(ITEM) ?? []);
    (rows.find((row) => row.getAttribute('aria-checked') === 'true') ?? rows[0])?.focus({
      preventScroll: true,
    });
    return () => {
      const active = document.activeElement;
      const focusInside = !!menu && !!active && menu.contains(active);
      if ((focusInside || active === document.body) && opener?.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const rows = Array.from(ref.current?.querySelectorAll<HTMLElement>(ITEM) ?? []);
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const move = (index: number) => rows[(index + rows.length) % rows.length]?.focus();
    const keys: Record<string, () => void> = {
      ArrowDown: () => move(at + 1),
      ArrowUp: () => move(at < 0 ? rows.length - 1 : at - 1),
      Home: () => move(0),
      End: () => move(rows.length - 1),
      ArrowLeft: () => onBack?.(),
      Escape: () => onClose?.(),
    };
    const action = keys[event.key];
    if (!action) return;
    // The player's own shortcuts (seek, volume) must not fire while the menu has focus.
    event.preventDefault();
    event.stopPropagation();
    action();
  };

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      className="absolute bottom-14 right-2 z-40 max-h-[70%] w-56 overflow-y-auto rounded-lg bg-black/85 py-1 text-sm text-white shadow-xl ring-1 ring-white/10 backdrop-blur"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={onKeyDown}
    >
      {title && (
        <button
          type="button"
          role="menuitem"
          tabIndex={-1}
          aria-label={onBack ? `Back to settings from ${title}` : title}
          className="flex w-full items-center gap-2 border-b border-white/10 px-3 py-2 text-left font-semibold hover:bg-white/10 focus-visible:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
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
          tabIndex={-1}
          className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-white/10 focus-visible:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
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
