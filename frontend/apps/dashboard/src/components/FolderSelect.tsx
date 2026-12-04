/** A folder dropdown, indented by depth (analytics filters, watch-time rules). */
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';

import { useFolders } from '../lib/videos';
import { flattenFolders } from '../pages/videos/library';

export function FolderSelect({
  value,
  onChange,
  label = 'Folder',
  allLabel,
  size = 'small',
  error,
  helperText,
  className,
  required,
}: {
  value: number | undefined;
  onChange: (id: number | undefined) => void;
  label?: string;
  /** Text for "no folder" (all videos); leave out to require a folder. */
  allLabel?: string;
  size?: 'small' | 'medium';
  error?: boolean;
  helperText?: string;
  className?: string;
  required?: boolean;
}) {
  const folders = useFolders();
  const nodes = flattenFolders(folders.data ?? []);
  return (
    <TextField
      select
      size={size}
      label={label}
      className={className}
      required={required}
      // Until the list arrives the id has no option to show; MUI warns about out-of-range values.
      value={value && nodes.some((n) => n.folder.id === value) ? String(value) : ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : undefined)}
      error={error}
      helperText={helperText ?? (folders.isError ? 'Folders could not be loaded.' : undefined)}
      slotProps={{ select: { displayEmpty: !!allLabel }, inputLabel: { shrink: true } }}
    >
      {allLabel ? <MenuItem value="">{allLabel}</MenuItem> : null}
      {!allLabel && !nodes.length ? (
        <MenuItem value="" disabled>
          {folders.isPending ? 'Loading folders…' : 'No folders yet'}
        </MenuItem>
      ) : null}
      {nodes.map(({ folder, depth }) => (
        <MenuItem key={folder.id} value={String(folder.id)} sx={{ pl: 2 + depth * 2 }}>
          {folder.name}
        </MenuItem>
      ))}
    </TextField>
  );
}
