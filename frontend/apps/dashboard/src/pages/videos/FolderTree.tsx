/** Left rail of the Videos page: All videos, Unfiled, the folder tree, and Trash. */
import CreateNewFolderRounded from '@mui/icons-material/CreateNewFolderRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import DriveFileRenameOutlineRounded from '@mui/icons-material/DriveFileRenameOutlineRounded';
import FolderOpenRounded from '@mui/icons-material/FolderOpenRounded';
import FolderRounded from '@mui/icons-material/FolderRounded';
import InboxRounded from '@mui/icons-material/InboxRounded';
import MoreHorizRounded from '@mui/icons-material/MoreHorizRounded';
import VideoLibraryRounded from '@mui/icons-material/VideoLibraryRounded';
import IconButton from '@mui/material/IconButton';
import TextField from '@mui/material/TextField';
import { Button, Dialog, DropdownMenu, Skeleton, useToast } from '@vaultstream/ui';
import { useState, type ReactNode } from 'react';

import { FormAlert } from '../../components/FormAlert';
import { ApiError, type Folder } from '../../lib/api';
import { useFolderMutations, useFolders } from '../../lib/videos';
import { flattenFolders } from './library';

const MAX_DEPTH = 8;

function RailItem({
  active,
  icon,
  label,
  count,
  depth = 0,
  onClick,
  menu,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  count?: number;
  depth?: number;
  onClick: () => void;
  menu?: ReactNode;
}) {
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? 'page' : undefined}
        style={{ paddingLeft: 12 + depth * 14 }}
        className={`flex w-full items-center gap-2 rounded-lg py-1.5 pr-9 text-left text-sm transition-colors ${
          active ? 'bg-primary-soft font-semibold text-primary' : 'text-text hover:bg-primary-soft'
        }`}
      >
        <span aria-hidden className={active ? 'text-primary' : 'text-text-muted'}>
          {icon}
        </span>
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {count != null ? <span className="text-xs text-text-muted">{count}</span> : null}
      </button>
      {menu ? (
        <span className="absolute right-1 top-1/2 -translate-y-1/2 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          {menu}
        </span>
      ) : null}
    </li>
  );
}

type FolderDialogState =
  | { mode: 'create'; parent: Folder | null }
  | { mode: 'rename'; folder: Folder }
  | { mode: 'delete'; folder: Folder }
  | null;

export function FolderDialogs({
  state,
  onClose,
  onDeleted,
}: {
  state: FolderDialogState;
  onClose: () => void;
  onDeleted: (folder: Folder) => void;
}) {
  const toast = useToast();
  const { create, update, remove } = useFolderMutations();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<FolderDialogState>(null);
  if (state !== opened) {
    setOpened(state);
    setName(state?.mode === 'rename' ? state.folder.name : '');
    setError(null);
  }

  const fail = (e: unknown) =>
    setError(
      e instanceof ApiError
        ? (Object.values(e.fieldErrors())[0] ?? e.message)
        : 'Something went wrong.',
    );

  if (state?.mode === 'delete') {
    return (
      <Dialog
        open
        onClose={onClose}
        maxWidth="xs"
        title={`Delete “${state.folder.name}”?`}
        description="Only empty folders can be deleted. Move its videos and subfolders out first."
        actions={
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={remove.isPending}
              onClick={() =>
                remove.mutate(state.folder.id, {
                  onSuccess: () => {
                    toast.success('Folder deleted.');
                    onDeleted(state.folder);
                    onClose();
                  },
                  onError: (e) => {
                    toast.error(e.message);
                    onClose();
                  },
                })
              }
            >
              Delete folder
            </Button>
          </>
        }
      />
    );
  }

  const pending = create.isPending || update.isPending;
  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Give the folder a name.');
      return;
    }
    if (state?.mode === 'create') {
      create.mutate(
        { name: trimmed, parent: state.parent?.id ?? null },
        {
          onSuccess: () => {
            toast.success('Folder created.');
            onClose();
          },
          onError: fail,
        },
      );
    } else if (state?.mode === 'rename') {
      update.mutate(
        { id: state.folder.id, name: trimmed },
        {
          onSuccess: () => {
            toast.saved();
            onClose();
          },
          onError: fail,
        },
      );
    }
  };

  return (
    <Dialog
      open={!!state}
      onClose={onClose}
      maxWidth="xs"
      title={
        state?.mode === 'rename'
          ? 'Rename folder'
          : state?.mode === 'create' && state.parent
            ? `New folder in “${state.parent.name}”`
            : 'New folder'
      }
      actions={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="folder-form" loading={pending}>
            {state?.mode === 'rename' ? 'Save' : 'Create folder'}
          </Button>
        </>
      }
    >
      <form
        id="folder-form"
        noValidate
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <FormAlert messages={error ? [error] : []} />
        <TextField
          label="Folder name"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          slotProps={{ htmlInput: { maxLength: 120 } }}
        />
      </form>
    </Dialog>
  );
}

export function FolderTree({
  selected,
  trash,
  canEdit,
  onSelect,
  onTrash,
}: {
  /** Folder id, 'root' for unfiled, undefined for all videos. */
  selected: string | undefined;
  trash: boolean;
  canEdit: boolean;
  onSelect: (folder: string | undefined) => void;
  onTrash: () => void;
}) {
  const { data: folders, isPending, isError, refetch } = useFolders();
  const [dialog, setDialog] = useState<FolderDialogState>(null);
  const nodes = flattenFolders(folders ?? []);

  const folderMenu = (folder: Folder, depth: number) =>
    canEdit ? (
      <DropdownMenu
        trigger={(props) => (
          <IconButton {...props} size="small" aria-label={`Actions for ${folder.name}`}>
            <MoreHorizRounded fontSize="small" />
          </IconButton>
        )}
        items={[
          {
            key: 'new',
            label: 'New subfolder',
            icon: <CreateNewFolderRounded fontSize="small" />,
            disabled: depth + 1 >= MAX_DEPTH,
            onSelect: () => setDialog({ mode: 'create', parent: folder }),
          },
          {
            key: 'rename',
            label: 'Rename',
            icon: <DriveFileRenameOutlineRounded fontSize="small" />,
            onSelect: () => setDialog({ mode: 'rename', folder }),
          },
          {
            key: 'delete',
            label: 'Delete',
            icon: <DeleteOutlineRounded fontSize="small" />,
            danger: true,
            separated: true,
            onSelect: () => setDialog({ mode: 'delete', folder }),
          },
        ]}
      />
    ) : undefined;

  return (
    <nav aria-label="Folders" className="flex flex-col gap-1">
      <ul className="flex flex-col gap-0.5">
        <RailItem
          active={!trash && selected === undefined}
          icon={<VideoLibraryRounded fontSize="small" />}
          label="All videos"
          onClick={() => onSelect(undefined)}
        />
        <RailItem
          active={!trash && selected === 'root'}
          icon={<InboxRounded fontSize="small" />}
          label="Not in a folder"
          onClick={() => onSelect('root')}
        />
      </ul>
      <div className="mt-3 flex items-center justify-between px-3">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
          Folders
        </p>
        {canEdit ? (
          <IconButton
            size="small"
            aria-label="New folder"
            onClick={() => setDialog({ mode: 'create', parent: null })}
          >
            <CreateNewFolderRounded fontSize="small" />
          </IconButton>
        ) : null}
      </div>
      {isPending ? (
        <div className="grid gap-2 px-3">
          <Skeleton variant="text" />
          <Skeleton variant="text" />
        </div>
      ) : isError ? (
        <p role="alert" className="px-3 text-xs text-text-muted">
          Folders didn’t load.{' '}
          <button
            type="button"
            className="font-semibold text-primary underline-offset-2 hover:underline"
            onClick={() => void refetch()}
          >
            Try again
          </button>
        </p>
      ) : nodes.length === 0 ? (
        <p className="px-3 text-xs text-text-muted">
          No folders yet. Folders keep courses and series together.
        </p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {nodes.map(({ folder, depth }) => {
            const active = !trash && selected === String(folder.id);
            return (
              <RailItem
                key={folder.id}
                active={active}
                depth={depth}
                icon={
                  active ? (
                    <FolderOpenRounded fontSize="small" />
                  ) : (
                    <FolderRounded fontSize="small" />
                  )
                }
                label={folder.name}
                count={folder.video_count}
                onClick={() => onSelect(String(folder.id))}
                menu={folderMenu(folder, depth)}
              />
            );
          })}
        </ul>
      )}
      <ul className="mt-3 border-t border-border pt-3">
        <RailItem
          active={trash}
          icon={<DeleteOutlineRounded fontSize="small" />}
          label="Trash"
          onClick={onTrash}
        />
      </ul>
      <FolderDialogs
        state={dialog}
        onClose={() => setDialog(null)}
        onDeleted={(folder) => {
          if (selected === String(folder.id)) onSelect(undefined);
        }}
      />
    </nav>
  );
}
