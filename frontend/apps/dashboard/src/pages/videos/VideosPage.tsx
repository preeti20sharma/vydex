/**
 * Video library: folder rail, filters, grid or list view, bulk actions in the list, Trash with a
 * 7-day restore window, and the details drawer (`?video=<id>`). Dropping files anywhere on the
 * page uploads them into the folder being viewed.
 */
import CloudUploadRounded from '@mui/icons-material/CloudUploadRounded';
import DeleteForeverRounded from '@mui/icons-material/DeleteForeverRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import DriveFileMoveRounded from '@mui/icons-material/DriveFileMoveRounded';
import EditRounded from '@mui/icons-material/EditRounded';
import CodeRounded from '@mui/icons-material/CodeRounded';
import GridViewRounded from '@mui/icons-material/GridViewRounded';
import RestoreFromTrashRounded from '@mui/icons-material/RestoreFromTrashRounded';
import SearchRounded from '@mui/icons-material/SearchRounded';
import SellRounded from '@mui/icons-material/SellRounded';
import ViewListRounded from '@mui/icons-material/ViewListRounded';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Breadcrumbs from '@mui/material/Breadcrumbs';
import InputAdornment from '@mui/material/InputAdornment';
import MenuItem from '@mui/material/MenuItem';
import Pagination from '@mui/material/Pagination';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import { DataGrid, type GridColDef, type GridRowSelectionModel } from '@mui/x-data-grid';
import {
  Button,
  Card,
  Dialog,
  DropdownMenu,
  EmptyState,
  ErrorState,
  formatBytes,
  SkeletonCard,
  useToast,
} from '@vaultstream/ui';
import { useEffect, useMemo, useState, type DragEvent } from 'react';

import { ButtonLink } from '../../components/ButtonLink';
import { PageHeader } from '../../components/PageHeader';
import { ApiError, type Video } from '../../lib/api';
import { can } from '../../lib/permissions';
import { useMe } from '../../lib/queries';
import { startUploads } from '../../lib/uploads';
import {
  folderPath,
  formatDate,
  formatDuration,
  STATUS_LABEL,
  useBulk,
  useFolders,
  useRestoreVideo,
  useTags,
  useTrashVideo,
  useVideos,
  type BulkAction,
  type SortKey,
} from '../../lib/videos';
import { FolderTree } from './FolderTree';
import { flattenFolders, matchesVideo } from './library';
import { CopyId, Poster, StatusPill } from './parts';
import { ImportUrlDialog, UploadButton, UploadDialog } from './UploadControls';
import { PAGE_SIZE, useLibraryParams } from './useLibraryParams';
import { VideoDrawer } from './VideoDrawer';

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'name', label: 'Name A–Z' },
  { value: '-name', label: 'Name Z–A' },
  { value: 'size', label: 'Largest first' },
];

const EMPTY_SELECTION: GridRowSelectionModel = { type: 'include', ids: new Set() };

/** Plan-limit and other refusals from the API, in the words the API chose. */
function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong. Try again.';
}

// ----------------------------------------------------------------------------- grid card

function VideoCard({
  video,
  trash,
  canDelete,
  onOpen,
}: {
  video: Video;
  trash: boolean;
  canDelete: boolean;
  onOpen: () => void;
}) {
  const toast = useToast();
  const restore = useRestoreVideo();
  const trashVideo = useTrashVideo();
  const [confirmPurge, setConfirmPurge] = useState(false);

  return (
    <Card padding="none" className="flex flex-col overflow-hidden">
      <div className="relative">
        {/* A larger click target for the title button below, which is the one keyboard and
            screen-reader users get; one control per card instead of two with the same job. */}
        <button
          type="button"
          onClick={onOpen}
          className="block w-full text-left"
          tabIndex={-1}
          aria-hidden
        >
          <Poster video={video} />
        </button>
        {video.status !== 'ready' ? (
          <span className="pointer-events-none absolute left-2 top-2 rounded-full bg-card/95">
            <StatusPill status={video.status} progress={video.progress} />
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3">
        <button
          type="button"
          onClick={onOpen}
          className="line-clamp-2 text-left text-sm font-semibold text-text hover:text-primary"
          title={video.title}
        >
          {video.title}
        </button>
        <CopyId id={video.id} compact />
        <p className="text-xs text-text-muted">
          {trash
            ? `Deleted for good on ${formatDate(video.purge_after)}`
            : `Uploaded ${formatDate(video.uploaded_at ?? video.created_at)}`}
        </p>
        <div className="mt-auto flex gap-2 pt-2">
          {trash ? (
            canDelete ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  startIcon={<RestoreFromTrashRounded />}
                  loading={restore.isPending}
                  onClick={() =>
                    restore.mutate(video.id, {
                      onSuccess: () => toast.success('Video restored.'),
                      onError: (e) => toast.error(errorText(e)),
                    })
                  }
                >
                  Restore
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmPurge(true)}>
                  Delete forever
                </Button>
              </>
            ) : null
          ) : (
            <>
              <Button size="sm" variant="outline" startIcon={<EditRounded />} onClick={onOpen}>
                Edit
              </Button>
              <ButtonLink
                to={`/videos/${video.id}/embed`}
                size="sm"
                variant="ghost"
                startIcon={<CodeRounded />}
              >
                Embed
              </ButtonLink>
            </>
          )}
        </div>
      </div>
      <Dialog
        open={confirmPurge}
        onClose={() => setConfirmPurge(false)}
        maxWidth="xs"
        title="Delete forever?"
        description={`“${video.title}” and all its files are deleted now. This can’t be undone.`}
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirmPurge(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={trashVideo.isPending}
              onClick={() =>
                trashVideo.mutate(
                  { id: video.id, permanent: true },
                  {
                    onSuccess: () => toast.success('Video deleted.'),
                    onError: (e) => toast.error(errorText(e)),
                    onSettled: () => setConfirmPurge(false),
                  },
                )
              }
            >
              Delete forever
            </Button>
          </>
        }
      />
    </Card>
  );
}

// ----------------------------------------------------------------------------- bulk bar

function BulkBar({
  ids,
  trash,
  canEdit,
  canDelete,
  onDone,
}: {
  ids: string[];
  trash: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onDone: () => void;
}) {
  const toast = useToast();
  const bulk = useBulk();
  const { data: folders } = useFolders();
  const { data: allTags } = useTags();
  const [tagDialog, setTagDialog] = useState<'tag' | 'untag' | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [confirm, setConfirm] = useState<'trash' | 'purge' | null>(null);
  const n = ids.length;
  const plural = n === 1 ? 'video' : 'videos';

  const run = (
    action: BulkAction,
    extra: { folder?: number | null; tags?: string[] },
    done: string,
  ) =>
    bulk.mutate(
      { ids, action, ...extra },
      {
        onSuccess: () => {
          toast.success(done);
          setTagDialog(null);
          setConfirm(null);
          setTags([]);
          onDone();
        },
        onError: (e) => toast.error(errorText(e)),
      },
    );

  return (
    <div
      role="region"
      aria-label="Bulk actions"
      className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-primary-soft px-3 py-2"
    >
      <span className="mr-2 text-sm font-semibold text-text">
        {n} {plural} selected
      </span>
      {trash ? (
        canDelete ? (
          <>
            <Button
              size="sm"
              variant="outline"
              startIcon={<RestoreFromTrashRounded />}
              loading={bulk.isPending && !confirm}
              onClick={() => run('restore', {}, `Restored ${n} ${plural}.`)}
            >
              Restore
            </Button>
            <Button
              size="sm"
              variant="ghost"
              startIcon={<DeleteForeverRounded />}
              onClick={() => setConfirm('purge')}
            >
              Delete forever
            </Button>
          </>
        ) : null
      ) : (
        <>
          {canEdit ? (
            <>
              <DropdownMenu
                align="left"
                trigger={(props) => (
                  <Button
                    {...props}
                    size="sm"
                    variant="outline"
                    startIcon={<DriveFileMoveRounded />}
                  >
                    Move to
                  </Button>
                )}
                items={[
                  {
                    key: 'root',
                    label: 'Not in a folder',
                    onSelect: () => run('move', { folder: null }, `Moved ${n} ${plural}.`),
                  },
                  ...flattenFolders(folders ?? []).map(({ folder, depth }) => ({
                    key: String(folder.id),
                    label: <span style={{ paddingLeft: depth * 12 }}>{folder.name}</span>,
                    onSelect: () =>
                      run('move', { folder: folder.id }, `Moved ${n} ${plural} to ${folder.name}.`),
                  })),
                ]}
              />
              <Button
                size="sm"
                variant="outline"
                startIcon={<SellRounded />}
                onClick={() => setTagDialog('tag')}
              >
                Add tags
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setTagDialog('untag')}>
                Remove tags
              </Button>
            </>
          ) : null}
          {canDelete ? (
            <Button
              size="sm"
              variant="ghost"
              startIcon={<DeleteOutlineRounded />}
              onClick={() => setConfirm('trash')}
            >
              Move to trash
            </Button>
          ) : null}
        </>
      )}
      <Button size="sm" variant="ghost" className="!ml-auto" onClick={onDone}>
        Clear selection
      </Button>

      <Dialog
        open={!!tagDialog}
        onClose={() => setTagDialog(null)}
        maxWidth="xs"
        title={tagDialog === 'untag' ? `Remove tags from ${n} ${plural}` : `Tag ${n} ${plural}`}
        actions={
          <>
            <Button variant="ghost" onClick={() => setTagDialog(null)}>
              Cancel
            </Button>
            <Button
              disabled={!tags.length}
              loading={bulk.isPending}
              onClick={() =>
                tagDialog &&
                run(
                  tagDialog,
                  { tags },
                  tagDialog === 'tag'
                    ? `Tagged ${n} ${plural}.`
                    : `Removed tags from ${n} ${plural}.`,
                )
              }
            >
              {tagDialog === 'untag' ? 'Remove' : 'Add tags'}
            </Button>
          </>
        }
      >
        <Autocomplete
          multiple
          freeSolo={tagDialog === 'tag'}
          options={(allTags ?? []).map((t) => t.name)}
          value={tags}
          onChange={(_e, v) => setTags([...new Set(v.map((t) => t.trim()).filter(Boolean))])}
          renderInput={(params) => (
            <TextField
              {...params}
              autoFocus
              label="Tags"
              placeholder={tagDialog === 'tag' ? 'Type a tag and press Enter' : 'Pick tags'}
            />
          )}
        />
      </Dialog>

      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        maxWidth="xs"
        title={
          confirm === 'purge' ? `Delete ${n} ${plural} forever?` : `Move ${n} ${plural} to trash?`
        }
        description={
          confirm === 'purge'
            ? 'Their files are deleted now. This can’t be undone.'
            : 'They stop playing everywhere they are embedded. You can restore them for 7 days.'
        }
        actions={
          <>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={bulk.isPending}
              onClick={() =>
                confirm &&
                run(
                  confirm,
                  {},
                  confirm === 'purge'
                    ? `Deleted ${n} ${plural}.`
                    : `Moved ${n} ${plural} to trash.`,
                )
              }
            >
              {confirm === 'purge' ? 'Delete forever' : 'Move to trash'}
            </Button>
          </>
        }
      />
    </div>
  );
}

// ----------------------------------------------------------------------------- list view

function VideoList({
  rows,
  count,
  page,
  loading,
  trash,
  selection,
  onSelection,
  onPage,
  onOpen,
}: {
  rows: Video[];
  count: number;
  page: number;
  loading: boolean;
  trash: boolean;
  selection: GridRowSelectionModel;
  onSelection: (s: GridRowSelectionModel) => void;
  onPage: (page: number) => void;
  onOpen: (id: string) => void;
}) {
  const columns = useMemo<GridColDef<Video>[]>(
    () => [
      {
        field: 'title',
        headerName: 'Video',
        flex: 1,
        minWidth: 280,
        renderCell: ({ row }) => (
          <div className="flex h-full items-center gap-3 py-1.5">
            <Poster video={row} className="w-24 shrink-0 rounded-md" showDuration={false} />
            <div className="min-w-0 flex-1 leading-tight">
              <button
                type="button"
                className="block max-w-full truncate text-left text-sm font-semibold text-text hover:text-primary"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpen(row.id);
                }}
              >
                {row.title}
              </button>
              <CopyId id={row.id} compact />
            </div>
          </div>
        ),
      },
      {
        field: 'status',
        headerName: 'Status',
        width: 150,
        valueFormatter: (value: Video['status']) => STATUS_LABEL[value],
        renderCell: ({ row }) => (
          <div className="flex h-full items-center">
            <StatusPill status={row.status} progress={row.progress} />
          </div>
        ),
      },
      {
        field: 'duration',
        headerName: 'Duration',
        width: 100,
        valueFormatter: (value: number | null) => formatDuration(value),
      },
      {
        field: 'storage_bytes',
        headerName: 'Size',
        width: 100,
        valueGetter: (_v, row) => row.storage_bytes || row.source_size,
        valueFormatter: (value: number) => (value ? formatBytes(value) : '—'),
      },
      trash
        ? {
            field: 'purge_after',
            headerName: 'Deleted for good',
            width: 150,
            valueFormatter: (value: string | null) => formatDate(value),
          }
        : {
            field: 'created_at',
            headerName: 'Uploaded',
            width: 130,
            valueFormatter: (value: string) => formatDate(value),
          },
    ],
    [onOpen, trash],
  );

  return (
    <Card padding="none" className="overflow-hidden">
      <DataGrid<Video>
        rows={rows}
        columns={columns}
        loading={loading}
        autoHeight
        rowHeight={72}
        checkboxSelection
        disableRowSelectionOnClick
        disableColumnMenu
        disableColumnSorting
        rowSelectionModel={selection}
        onRowSelectionModelChange={onSelection}
        paginationMode="server"
        rowCount={count}
        pageSizeOptions={[PAGE_SIZE.list]}
        paginationModel={{ page: page - 1, pageSize: PAGE_SIZE.list }}
        onPaginationModelChange={(m) => onPage(m.page + 1)}
        localeText={{ noRowsLabel: 'No videos match these filters.' }}
        sx={{ border: 0, '--DataGrid-containerBackground': 'var(--card)' }}
      />
    </Card>
  );
}

// ----------------------------------------------------------------------------- toolbar

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }
  useEffect(() => {
    if (draft === value) return;
    const t = setTimeout(() => onChange(draft), 300);
    return () => clearTimeout(t);
  }, [draft, value, onChange]);
  return (
    <TextField
      size="small"
      placeholder="Search by title, ID or file name"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      className="min-w-[220px] flex-1"
      slotProps={{
        htmlInput: { 'aria-label': 'Search videos', type: 'search' },
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <SearchRounded fontSize="small" />
            </InputAdornment>
          ),
        },
      }}
    />
  );
}

// ----------------------------------------------------------------------------- page

export function VideosPage() {
  const toast = useToast();
  const { data: me } = useMe();
  const canUpload = can(me, 'upload');
  const canEdit = can(me, 'edit_content');
  const canDelete = can(me, 'delete_content');
  const { filters, layout, trash, videoId, uploadRequested, update, setLayout, openVideo } =
    useLibraryParams();
  const { data, isPending, isFetching, isError, error, refetch } = useVideos(filters);
  const { data: folders } = useFolders();
  const { data: tags } = useTags();
  const [dialog, setDialog] = useState<'upload' | 'url' | null>(null);
  const [selection, setSelection] = useState<GridRowSelectionModel>(EMPTY_SELECTION);
  const [dragging, setDragging] = useState(false);

  // `?upload=1` (from the Overview page) opens the upload dialog once.
  useEffect(() => {
    if (uploadRequested && canUpload) {
      setDialog('upload');
      update({ upload: null }, { keepPage: true });
    }
  }, [uploadRequested, canUpload, update]);

  // Selection belongs to one result set.
  const selectionKey = JSON.stringify({ ...filters, page: undefined });
  const [selectionFor, setSelectionFor] = useState(selectionKey);
  if (selectionFor !== selectionKey) {
    setSelectionFor(selectionKey);
    setSelection(EMPTY_SELECTION);
  }

  const rows = data?.results ?? [];
  const selectedIds =
    selection.type === 'include'
      ? [...selection.ids].map(String)
      : rows.filter((r) => !selection.ids.has(r.id)).map((r) => r.id);

  const currentFolder = filters.folder && filters.folder !== 'root' ? Number(filters.folder) : null;
  const crumbs = folderPath(folders, currentFolder);
  const pageCount = data ? Math.ceil(data.count / PAGE_SIZE[layout]) : 0;
  const hasFilters = !!(filters.q || filters.tag || filters.status || filters.from || filters.to);

  const onDrop = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    setDragging(false);
    if (!canUpload || trash) return;
    const all = Array.from(e.dataTransfer.files);
    const files = all.filter(matchesVideo);
    if (files.length < all.length)
      toast.warning(
        `Skipped ${all.length - files.length} file(s) that are not videos or are too large.`,
      );
    if (files.length) void startUploads(files, currentFolder);
  };

  const title = trash
    ? 'Trash'
    : filters.folder === 'root'
      ? 'Not in a folder'
      : (crumbs.at(-1)?.name ?? 'Videos');

  return (
    <div
      onDragOver={(e) => {
        if (!canUpload || trash || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={onDrop}
      className="relative"
    >
      {dragging ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-primary-soft/90">
          <p className="flex items-center gap-2 font-semibold text-primary">
            <CloudUploadRounded /> Drop to upload {crumbs.length ? `to ${title}` : ''}
          </p>
        </div>
      ) : null}

      <PageHeader
        title={title}
        lede={
          trash ? (
            'Videos stay here for 7 days, then they and their files are deleted for good.'
          ) : crumbs.length ? (
            <Breadcrumbs aria-label="Folder path" sx={{ fontSize: 14 }}>
              <button
                type="button"
                className="hover:text-primary"
                onClick={() => update({ folder: null })}
              >
                Library
              </button>
              {crumbs.map((f, i) =>
                i === crumbs.length - 1 ? (
                  <span key={f.id} className="text-text" aria-current="page">
                    {f.name}
                  </span>
                ) : (
                  <button
                    key={f.id}
                    type="button"
                    className="hover:text-primary"
                    onClick={() => update({ folder: f.id })}
                  >
                    {f.name}
                  </button>
                ),
              )}
            </Breadcrumbs>
          ) : (
            'Upload, organize and protect your videos.'
          )
        }
        action={
          canUpload && !trash ? (
            <UploadButton
              onUpload={() => setDialog('upload')}
              onImportUrl={() => setDialog('url')}
            />
          ) : undefined
        }
      />

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="hidden lg:sticky lg:top-24 lg:block lg:self-start">
          <FolderTree
            selected={filters.folder}
            trash={trash}
            canEdit={canEdit}
            onSelect={(folder) => update({ folder, view: null, video: null })}
            onTrash={() => update({ view: 'trash', folder: null, status: null, video: null })}
          />
        </aside>

        <div className="min-w-0">
          {/* Phones: the folder rail collapses into one select so videos come first. */}
          <TextField
            select
            size="small"
            fullWidth
            label="Showing"
            className="!mb-3 lg:!hidden"
            value={trash ? 'trash' : (filters.folder ?? 'all')}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'trash') update({ view: 'trash', folder: null, status: null, video: null });
              else update({ folder: v === 'all' ? null : v, view: null, video: null });
            }}
          >
            <MenuItem value="all">All videos</MenuItem>
            <MenuItem value="root">Not in a folder</MenuItem>
            {flattenFolders(folders ?? []).map(({ folder, depth }) => (
              <MenuItem key={folder.id} value={String(folder.id)} sx={{ pl: 2 + depth * 1.5 }}>
                {folder.name}
              </MenuItem>
            ))}
            <MenuItem value="trash">Trash</MenuItem>
          </TextField>

          <div className="mb-3 flex flex-wrap items-center gap-2">
            <SearchBox value={filters.q ?? ''} onChange={(q) => update({ q })} />
            <TextField
              select
              size="small"
              label="Sort"
              value={filters.sort}
              onChange={(e) =>
                update({ sort: e.target.value === 'newest' ? null : e.target.value })
              }
              sx={{ minWidth: 150 }}
            >
              {SORT_OPTIONS.map((o) => (
                <MenuItem key={o.value} value={o.value}>
                  {o.label}
                </MenuItem>
              ))}
            </TextField>
            <ToggleButtonGroup
              size="small"
              exclusive
              value={layout}
              onChange={(_e, v: 'grid' | 'list' | null) => v && setLayout(v)}
              aria-label="Layout"
            >
              <ToggleButton value="grid" aria-label="Grid view">
                <GridViewRounded fontSize="small" />
              </ToggleButton>
              <ToggleButton value="list" aria-label="List view">
                <ViewListRounded fontSize="small" />
              </ToggleButton>
            </ToggleButtonGroup>
          </div>
          <div className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            {!trash ? (
              <TextField
                select
                size="small"
                label="Status"
                value={filters.status ?? ''}
                onChange={(e) => update({ status: e.target.value })}
                sx={{ minWidth: 140 }}
              >
                <MenuItem value="">All</MenuItem>
                {Object.entries(STATUS_LABEL).map(([value, label]) => (
                  <MenuItem key={value} value={value}>
                    {label}
                  </MenuItem>
                ))}
              </TextField>
            ) : null}
            <TextField
              select
              size="small"
              label="Tag"
              value={filters.tag ?? ''}
              onChange={(e) => update({ tag: e.target.value })}
              sx={{ minWidth: 140 }}
            >
              <MenuItem value="">Any</MenuItem>
              {(tags ?? []).map((t) => (
                <MenuItem key={t.name} value={t.name}>
                  {t.name} <span className="ml-2 text-xs text-text-muted">{t.video_count}</span>
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              type="date"
              label="Uploaded from"
              value={filters.from ?? ''}
              onChange={(e) => update({ from: e.target.value })}
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <TextField
              size="small"
              type="date"
              label="Uploaded to"
              value={filters.to ?? ''}
              onChange={(e) => update({ to: e.target.value })}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </div>

          {layout === 'list' && selectedIds.length ? (
            <BulkBar
              ids={selectedIds}
              trash={trash}
              canEdit={canEdit}
              canDelete={canDelete}
              onDone={() => setSelection(EMPTY_SELECTION)}
            />
          ) : null}

          {isError ? (
            error instanceof ApiError && error.status === 402 ? (
              <Alert severity="warning">{error.message}</Alert>
            ) : (
              <ErrorState onRetry={() => void refetch()} />
            )
          ) : isPending ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => (
                <SkeletonCard key={i} />
              ))}
            </div>
          ) : rows.length === 0 && layout === 'grid' ? (
            <Card>
              {trash ? (
                <EmptyState
                  title="Trash is empty"
                  description="Deleted videos stay here for 7 days so you can restore them."
                  icon={<DeleteOutlineRounded />}
                />
              ) : hasFilters ? (
                <EmptyState
                  title="No videos match"
                  description="Try a different search or clear the filters."
                  action={
                    <Button
                      variant="outline"
                      onClick={() =>
                        update({ q: null, tag: null, status: null, from: null, to: null })
                      }
                    >
                      Clear filters
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  title={filters.folder ? 'This folder is empty' : 'Upload your first video'}
                  description="Drag video files onto this page, or use Upload. Every video is encrypted as it is processed."
                  icon={<CloudUploadRounded />}
                  action={
                    canUpload ? (
                      <Button onClick={() => setDialog('upload')}>Upload videos</Button>
                    ) : undefined
                  }
                />
              )}
            </Card>
          ) : layout === 'grid' ? (
            <div
              className={`grid gap-4 transition-opacity sm:grid-cols-2 xl:grid-cols-3 ${
                isFetching ? 'opacity-80' : ''
              }`}
            >
              {rows.map((video) => (
                <VideoCard
                  key={video.id}
                  video={video}
                  trash={trash}
                  canDelete={canDelete}
                  onOpen={() => openVideo(video.id)}
                />
              ))}
            </div>
          ) : (
            <VideoList
              rows={rows}
              count={data?.count ?? 0}
              page={filters.page ?? 1}
              loading={isFetching}
              trash={trash}
              selection={selection}
              onSelection={setSelection}
              onPage={(page) => update({ page: page > 1 ? page : null }, { keepPage: true })}
              onOpen={openVideo}
            />
          )}

          {layout === 'grid' && pageCount > 1 ? (
            <div className="mt-6 flex justify-center">
              <Pagination
                count={pageCount}
                page={filters.page ?? 1}
                onChange={(_e, page) =>
                  update({ page: page > 1 ? page : null }, { keepPage: true })
                }
                color="primary"
              />
            </div>
          ) : null}
          {data ? (
            <p className="mt-3 text-xs text-text-muted">
              {data.count} video{data.count === 1 ? '' : 's'}
            </p>
          ) : null}
        </div>
      </div>

      <UploadDialog
        open={dialog === 'upload'}
        onClose={() => setDialog(null)}
        defaultFolder={currentFolder}
      />
      <ImportUrlDialog
        open={dialog === 'url'}
        onClose={() => setDialog(null)}
        defaultFolder={currentFolder}
      />
      <VideoDrawer
        videoId={videoId}
        canEdit={canEdit}
        canDelete={canDelete}
        onClose={() => openVideo(null)}
        onNavigate={(id) => update({ video: id }, { keepPage: true })}
      />
    </div>
  );
}
