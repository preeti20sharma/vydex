/**
 * The Upload split button and its dialogs: local files (multipart, straight to object storage)
 * and import from a public URL. Cloud-drive imports need their OAuth apps configured first, so
 * they show as "needs setup" until then.
 */
import ArrowDropDownRounded from '@mui/icons-material/ArrowDropDownRounded';
import CloudQueueRounded from '@mui/icons-material/CloudQueueRounded';
import CloudUploadRounded from '@mui/icons-material/CloudUploadRounded';
import LinkRounded from '@mui/icons-material/LinkRounded';
import StorageRounded from '@mui/icons-material/StorageRounded';
import MuiButton from '@mui/material/Button';
import ButtonGroup from '@mui/material/ButtonGroup';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import {
  Button,
  Dialog,
  DropdownMenu,
  FileDropzone,
  formatBytes,
  useToast,
  type RejectedFile,
} from '@vaultstream/ui';
import { useState } from 'react';

import { FormAlert } from '../../components/FormAlert';
import { ApiError, type Folder } from '../../lib/api';
import { startUploads } from '../../lib/uploads';
import { useFolders, useImportUrl } from '../../lib/videos';
import { flattenFolders } from './library';
import { MAX_UPLOAD_BYTES, VIDEO_ACCEPT } from './library';

function FolderSelect({
  value,
  onChange,
  folders,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  folders: Folder[] | undefined;
}) {
  return (
    <TextField
      select
      size="small"
      label="Save to"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
    >
      <MenuItem value="">Not in a folder</MenuItem>
      {flattenFolders(folders ?? []).map(({ folder, depth }) => (
        <MenuItem key={folder.id} value={folder.id} sx={{ pl: 2 + depth * 1.5 }}>
          {folder.name}
        </MenuItem>
      ))}
    </TextField>
  );
}

export function UploadDialog({
  open,
  onClose,
  defaultFolder,
}: {
  open: boolean;
  onClose: () => void;
  defaultFolder: number | null;
}) {
  const toast = useToast();
  const { data: folders } = useFolders();
  const [folder, setFolder] = useState<number | null>(defaultFolder);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setFolder(defaultFolder);
  }

  const onFiles = (accepted: File[], rejected: RejectedFile[]) => {
    for (const r of rejected) toast.error(`${r.file.name}: ${r.reason}.`);
    if (accepted.length) {
      void startUploads(accepted, folder);
      onClose();
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Upload videos"
      description="Files go straight to encrypted storage. You can keep working while they upload; closing the tab stops them."
    >
      <div className="grid gap-4">
        <FolderSelect value={folder} onChange={setFolder} folders={folders} />
        <FileDropzone
          accept={VIDEO_ACCEPT}
          maxSize={MAX_UPLOAD_BYTES}
          onFiles={onFiles}
          title="Drag videos here or click to browse"
          hint={`MP4, MOV, MKV, WebM and most other formats, up to ${formatBytes(MAX_UPLOAD_BYTES)} each.`}
        />
      </div>
    </Dialog>
  );
}

export function ImportUrlDialog({
  open,
  onClose,
  defaultFolder,
}: {
  open: boolean;
  onClose: () => void;
  defaultFolder: number | null;
}) {
  const toast = useToast();
  const { data: folders } = useFolders();
  const importUrl = useImportUrl();
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [folder, setFolder] = useState<number | null>(defaultFolder);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setUrl('');
      setTitle('');
      setFolder(defaultFolder);
      importUrl.reset();
    }
  }

  const fields = importUrl.error instanceof ApiError ? importUrl.error.fieldErrors() : {};
  const general =
    importUrl.error && !Object.keys(fields).length ? [importUrl.error.message] : ([] as string[]);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Import from a URL"
      description="We download the file from a public link, then encrypt and process it like an upload."
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="import-url-form" loading={importUrl.isPending}>
            Import
          </Button>
        </>
      }
    >
      <form
        id="import-url-form"
        noValidate
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          importUrl.mutate(
            { url: url.trim(), title: title.trim() || undefined, folder },
            {
              onSuccess: (video) => {
                toast.success(`Importing “${video.title}”. It appears in the library right away.`);
                onClose();
              },
            },
          );
        }}
      >
        <FormAlert messages={general} />
        <TextField
          label="Video URL"
          type="url"
          autoFocus
          required
          placeholder="https://example.com/lecture-01.mp4"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          error={!!fields.url}
          helperText={fields.url ?? 'A direct link to the file (http or https).'}
        />
        <TextField
          label="Title (optional)"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          error={!!fields.title}
          helperText={fields.title ?? 'Defaults to the file name.'}
        />
        <FolderSelect value={folder} onChange={setFolder} folders={folders} />
      </form>
    </Dialog>
  );
}

const NEEDS_SETUP = [
  { key: 'dropbox', label: 'Dropbox' },
  { key: 'drive', label: 'Google Drive' },
  { key: 'vimeo', label: 'Vimeo' },
  { key: 's3', label: 'S3 bucket' },
];

export function UploadButton({
  onUpload,
  onImportUrl,
}: {
  onUpload: () => void;
  onImportUrl: () => void;
}) {
  return (
    <ButtonGroup variant="contained" disableElevation aria-label="Upload">
      <MuiButton startIcon={<CloudUploadRounded />} onClick={onUpload}>
        Upload
      </MuiButton>
      <DropdownMenu
        trigger={(props) => (
          <MuiButton {...props} size="small" aria-label="More ways to add videos" sx={{ px: 0.5 }}>
            <ArrowDropDownRounded />
          </MuiButton>
        )}
        header={<span className="text-xs font-semibold text-text-muted">Import</span>}
        items={[
          {
            key: 'files',
            label: 'Upload files',
            icon: <CloudUploadRounded fontSize="small" />,
            onSelect: onUpload,
          },
          {
            key: 'url',
            label: 'From a URL',
            icon: <LinkRounded fontSize="small" />,
            onSelect: onImportUrl,
          },
          ...NEEDS_SETUP.map((s, i) => ({
            key: s.key,
            label: (
              <span className="flex w-full items-center justify-between gap-4">
                {s.label}
                <span className="text-[11px] text-text-muted">needs setup</span>
              </span>
            ),
            icon:
              s.key === 's3' ? (
                <StorageRounded fontSize="small" />
              ) : (
                <CloudQueueRounded fontSize="small" />
              ),
            disabled: true,
            separated: i === 0,
          })),
        ]}
      />
    </ButtonGroup>
  );
}
