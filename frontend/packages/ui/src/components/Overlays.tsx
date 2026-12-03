'use client';

import CloseRounded from '@mui/icons-material/CloseRounded';
import MuiDialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import MuiDrawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import { useId, type ReactNode } from 'react';

interface OverlayBase {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Buttons, right-aligned on desktop. */
  actions?: ReactNode;
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return (
    <IconButton aria-label="Close" onClick={onClose} size="small" className="-mr-2 shrink-0">
      <CloseRounded fontSize="small" />
    </IconButton>
  );
}

export interface DialogProps extends OverlayBase {
  maxWidth?: 'xs' | 'sm' | 'md' | 'lg';
}

/** Centered modal for confirmations and short forms. */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  actions,
  maxWidth = 'sm',
}: DialogProps) {
  const id = useId();
  return (
    <MuiDialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth={maxWidth}
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-desc` : undefined}
    >
      <div className="flex items-start justify-between gap-4 px-6 pt-5">
        <div>
          <h2 id={`${id}-title`} className="font-heading text-h4 text-text">
            {title}
          </h2>
          {description ? (
            <p id={`${id}-desc`} className="mt-1 text-sm text-text-muted">
              {description}
            </p>
          ) : null}
        </div>
        <CloseButton onClose={onClose} />
      </div>
      {children ? <DialogContent sx={{ px: 3, pt: 2 }}>{children}</DialogContent> : null}
      {actions ? <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>{actions}</DialogActions> : null}
    </MuiDialog>
  );
}

export interface DrawerProps extends OverlayBase {
  /** Panel width on desktop; full width on phones. */
  width?: number;
}

/** Right-side detail panel. Keeps the list behind it in view (video details, stream health). */
export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  actions,
  width = 560,
}: DrawerProps) {
  const id = useId();
  return (
    <MuiDrawer
      anchor="right"
      open={open}
      onClose={onClose}
      slotProps={{
        paper: {
          'aria-labelledby': `${id}-title`,
          sx: { width: { xs: '100%', sm: width }, maxWidth: '100%' },
        } as object,
      }}
    >
      <div className="flex h-full flex-col">
        <header className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
          <div className="min-w-0">
            <h2 id={`${id}-title`} className="truncate font-heading text-h4 text-text">
              {title}
            </h2>
            {description ? <p className="mt-1 text-sm text-text-muted">{description}</p> : null}
          </div>
          <CloseButton onClose={onClose} />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {actions ? (
          <footer className="flex justify-end gap-2 border-t border-border px-6 py-3">
            {actions}
          </footer>
        ) : null}
      </div>
    </MuiDrawer>
  );
}

/** Mobile bottom sheet (navigation menu, filters) with a grab handle and rounded top. */
export function Sheet({ open, onClose, title, children, actions }: OverlayBase) {
  const id = useId();
  return (
    <MuiDrawer
      anchor="bottom"
      open={open}
      onClose={onClose}
      slotProps={{
        paper: {
          'aria-labelledby': `${id}-title`,
          sx: { borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '90dvh' },
        } as object,
      }}
    >
      <div className="flex flex-col">
        <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-border" />
        <header className="flex items-center justify-between px-5 pb-2 pt-3">
          <h2 id={`${id}-title`} className="font-heading text-lg font-bold text-text">
            {title}
          </h2>
          <CloseButton onClose={onClose} />
        </header>
        <div className="overflow-y-auto px-5 pb-6">{children}</div>
        {actions ? (
          <footer className="flex gap-2 border-t border-border px-5 py-3">{actions}</footer>
        ) : null}
      </div>
    </MuiDrawer>
  );
}
