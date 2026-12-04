/** A yes/no dialog for actions that change who can watch or what is allowed. */
import Alert from '@mui/material/Alert';
import { Button, Dialog, type ButtonVariant } from '@vaultstream/ui';
import type { ReactNode } from 'react';

export function ConfirmDialog({
  open,
  title,
  description,
  children,
  confirmLabel,
  variant = 'primary',
  loading,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  confirmLabel: string;
  variant?: ButtonVariant;
  loading?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="xs"
      title={title}
      description={description}
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={variant} loading={loading} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {error || children ? (
        <div className="grid gap-3">
          {error ? <Alert severity="error">{error}</Alert> : null}
          {children}
        </div>
      ) : null}
    </Dialog>
  );
}
