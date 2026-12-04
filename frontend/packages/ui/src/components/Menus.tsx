'use client';

import KeyboardArrowDownRounded from '@mui/icons-material/KeyboardArrowDownRounded';
import ButtonBase from '@mui/material/ButtonBase';
import Divider from '@mui/material/Divider';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Popover from '@mui/material/Popover';
import {
  useId,
  useState,
  type ElementType,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';

export interface DropdownItem {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  onSelect?: () => void;
  href?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Draw a divider above this item. */
  separated?: boolean;
}

export interface DropdownMenuProps {
  /** Renders the trigger; spread `props` onto a button. */
  trigger: (props: {
    onClick: (e: MouseEvent<HTMLElement>) => void;
    'aria-haspopup': 'menu';
    'aria-expanded': boolean;
    'aria-controls': string | undefined;
    id: string;
  }) => ReactElement;
  items: DropdownItem[];
  /** Optional header (account name + plan badge in the profile menu). */
  header?: ReactNode;
  align?: 'left' | 'right';
}

/**
 * Non-interactive text at the top of a menu. `muiSkipListHighlight` tells MUI's MenuList to skip
 * it, so opening the menu focuses the first real item (WAI-ARIA menu pattern), not the list.
 */
function MenuHeader({ children }: { children: ReactNode }) {
  return (
    <li className="px-4 pb-2 pt-1" role="presentation">
      {children}
    </li>
  );
}
MenuHeader.muiSkipListHighlight = true;

export function DropdownMenu({ trigger, items, header, align = 'right' }: DropdownMenuProps) {
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = Boolean(anchor);
  const close = () => setAnchor(null);

  return (
    <>
      {trigger({
        onClick: (e) => setAnchor(e.currentTarget),
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': open ? `${id}-menu` : undefined,
        id: `${id}-trigger`,
      })}
      <Menu
        id={`${id}-menu`}
        anchorEl={anchor}
        open={open}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: align }}
        transformOrigin={{ vertical: 'top', horizontal: align }}
        slotProps={{
          list: { 'aria-labelledby': `${id}-trigger`, dense: true } as object,
          paper: { sx: { minWidth: 220, mt: 1 } },
        }}
      >
        {header ? <MenuHeader>{header}</MenuHeader> : null}
        {header ? <Divider component="li" /> : null}
        {items.flatMap((item) => {
          const row = (
            <MenuItem
              key={item.key}
              disabled={item.disabled}
              onClick={() => {
                close();
                item.onSelect?.();
              }}
              {...(item.href ? { component: 'a', href: item.href } : {})}
              sx={item.danger ? { color: 'error.main' } : undefined}
            >
              {item.icon ? (
                <ListItemIcon sx={item.danger ? { color: 'error.main' } : undefined}>
                  {item.icon}
                </ListItemIcon>
              ) : null}
              <ListItemText>{item.label}</ListItemText>
            </MenuItem>
          );
          return item.separated ? [<Divider key={`${item.key}-sep`} component="li" />, row] : [row];
        })}
      </Menu>
    </>
  );
}

export interface MegaMenuLink {
  title: string;
  description: string;
  href: string;
  icon?: ReactNode;
}

export interface MegaMenuSection {
  heading: string;
  links: MegaMenuLink[];
}

export interface MegaMenuProps {
  label: string;
  sections: MegaMenuSection[];
  /** Optional promo/feature card on the right. */
  aside?: ReactNode;
  /** Link component (e.g. Next.js `Link`); defaults to `<a>`. */
  linkComponent?: ElementType;
}

/** Header mega-menu: columns of icon + title + one-line description. Click or Enter to open. */
export function MegaMenu({
  label,
  sections,
  aside,
  linkComponent: LinkComponent = 'a',
}: MegaMenuProps) {
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const open = Boolean(anchor);

  return (
    <>
      <ButtonBase
        id={`${id}-trigger`}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? `${id}-panel` : undefined}
        onClick={(e) => setAnchor(open ? null : e.currentTarget)}
        className="gap-1 rounded-lg px-3 py-2 text-sm font-medium text-text transition-colors hover:text-primary"
      >
        {label}
        <KeyboardArrowDownRounded
          fontSize="small"
          className={`transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden
        />
      </ButtonBase>
      <Popover
        id={`${id}-panel`}
        open={open}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        slotProps={{ paper: { sx: { mt: 1.5, maxWidth: 'min(960px, calc(100vw - 32px))' } } }}
      >
        <nav aria-labelledby={`${id}-trigger`} className="flex gap-6 p-6">
          <div
            className="grid flex-1 gap-6"
            style={{
              gridTemplateColumns: `repeat(${Math.min(sections.length, 3)}, minmax(220px, 1fr))`,
            }}
          >
            {sections.map((section) => (
              <div key={section.heading}>
                <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-text-muted">
                  {section.heading}
                </p>
                <ul className="flex flex-col gap-1">
                  {section.links.map((link) => (
                    <li key={link.href}>
                      <LinkComponent
                        href={link.href}
                        onClick={() => setAnchor(null)}
                        className="flex gap-3 rounded-xl p-2.5 no-underline transition-colors hover:bg-primary-soft"
                      >
                        {link.icon ? (
                          <span
                            aria-hidden
                            className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary"
                          >
                            {link.icon}
                          </span>
                        ) : null}
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-text">
                            {link.title}
                          </span>
                          <span className="block text-xs leading-snug text-text-muted">
                            {link.description}
                          </span>
                        </span>
                      </LinkComponent>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {aside ? <aside className="hidden w-64 shrink-0 lg:block">{aside}</aside> : null}
        </nav>
      </Popover>
    </>
  );
}
