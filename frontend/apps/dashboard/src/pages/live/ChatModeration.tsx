/**
 * Chat moderation over the moderator socket: the conversation as it happens, sending as a
 * moderator, deleting messages, muting viewers (for a while or until lifted), slow mode, clearing
 * the chat, and the list of muted viewers.
 */
import BlockRounded from '@mui/icons-material/BlockRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import SendRounded from '@mui/icons-material/SendRounded';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { Badge, Button, Card, CardHeader, EmptyState, Skeleton, Tooltip } from '@vaultstream/ui';
import { useEffect, useRef, useState } from 'react';

import { ConfirmDialog } from '../../components/ConfirmDialog';
import { formatDateTime, formatNumber } from '../../lib/format';
import { CHAT_MODE_LABEL, type LiveAccess, type LiveStream } from '../../lib/live';
import type { ModerationClient, ModMessage, ModState } from './moderation';
import { FeatureHint } from './parts';
import { SLOW_MODES, slowModeLabel } from './streamForm';

/** The longest a moderator message can be (the server's limit for everyone). */
const MAX_LENGTH = 300;

const MUTE_OPTIONS: { minutes: number | null; label: string }[] = [
  { minutes: 5, label: '5 minutes' },
  { minutes: 15, label: '15 minutes' },
  { minutes: 60, label: '1 hour' },
  { minutes: 1440, label: '1 day' },
  { minutes: null, label: 'Until unmuted' },
];

const STATUS_TEXT: Record<ModState['status'], string> = {
  connecting: 'Connecting…',
  open: 'Connected',
  reconnecting: 'Reconnecting…',
  closed: 'Disconnected',
  unavailable: 'Unavailable',
};
const STATUS_TONE = {
  connecting: 'neutral',
  open: 'success',
  reconnecting: 'warning',
  closed: 'danger',
  unavailable: 'danger',
} as const;

function time(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function MessageRow({
  message,
  muted,
  onDelete,
  onMute,
  onUnmute,
}: {
  message: ModMessage;
  muted: boolean;
  onDelete: () => void;
  onMute: (minutes: number | null) => void;
  onUnmute: () => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const moderator = message.author.role === 'moderator';
  return (
    <li className="group flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-primary-soft/40">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-text-muted">
          <span className="font-semibold text-text">{message.author.name || 'Viewer'}</span>
          {moderator ? <Badge tone="primary" label="Moderator" /> : null}
          {muted ? <Badge tone="warning" label="Muted" /> : null}
          {message.author.userId ? <span>userId {message.author.userId}</span> : null}
          <time dateTime={message.createdAt}>{time(message.createdAt)}</time>
        </div>
        {/* Plain text: React escapes it. Never render chat as HTML. */}
        <p className="m-0 whitespace-pre-wrap break-words text-sm text-text">{message.text}</p>
      </div>
      <span className="flex shrink-0 gap-0.5">
        <Tooltip title="Delete message">
          <IconButton
            size="small"
            aria-label={`Delete message from ${message.author.name || 'viewer'}`}
            onClick={onDelete}
          >
            <DeleteOutlineRounded fontSize="small" />
          </IconButton>
        </Tooltip>
        {moderator ? null : muted ? (
          <Button size="sm" variant="ghost" onClick={onUnmute}>
            Unmute
          </Button>
        ) : (
          <>
            <Tooltip title="Mute">
              <IconButton
                size="small"
                aria-label={`Mute ${message.author.name || 'viewer'}`}
                aria-haspopup="menu"
                onClick={(e) => setAnchor(e.currentTarget)}
              >
                <BlockRounded fontSize="small" />
              </IconButton>
            </Tooltip>
            <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
              {MUTE_OPTIONS.map((option) => (
                <MenuItem
                  key={option.label}
                  onClick={() => {
                    setAnchor(null);
                    onMute(option.minutes);
                  }}
                >
                  {option.minutes ? `Mute for ${option.label}` : 'Mute until unmuted'}
                </MenuItem>
              ))}
            </Menu>
          </>
        )}
      </span>
    </li>
  );
}

export function ChatModeration({
  stream,
  access,
  client,
  state,
}: {
  stream: LiveStream;
  access: LiveAccess;
  client: ModerationClient | null;
  state: ModState;
}) {
  const [text, setText] = useState('');
  const [clearing, setClearing] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const open = state.status === 'open';
  const mutedIds = new Set(state.mutes.map((m) => m.authorId));

  // Follow new messages unless the moderator scrolled up to read.
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) el.scrollTop = el.scrollHeight;
  }, [state.messages.length]);

  if (access.features.chat === false) {
    return (
      <Card>
        <EmptyState
          compact
          title="Chat isn’t in your live plan"
          description={<FeatureHint feature="chat" access={access} />}
        />
      </Card>
    );
  }

  const send = () => {
    if (client?.send(text)) setText('');
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card>
        <CardHeader
          title="Chat"
          description={
            stream.chat_mode === 'off'
              ? 'Chat is off for this stream: viewers don’t see it. Turn it on in Settings.'
              : `${CHAT_MODE_LABEL[stream.chat_mode]} chat. Messages are plain text, at most ${MAX_LENGTH} characters.`
          }
          action={
            <span className="flex items-center gap-2">
              <span className="text-sm text-text-muted">
                {formatNumber(state.viewers || stream.viewers)} watching
              </span>
              <Badge tone={STATUS_TONE[state.status]} label={STATUS_TEXT[state.status]} />
            </span>
          }
        />
        {state.closeReason ? (
          <Alert severity="error" className="mb-3">
            {state.closeReason}
          </Alert>
        ) : null}
        {state.status === 'unavailable' ? (
          <Alert severity="warning" className="mb-3">
            This browser can’t open the chat connection.
          </Alert>
        ) : null}
        {state.error ? (
          <Alert severity="error" className="mb-3" onClose={() => client?.dismissError()}>
            {state.error.message || state.error.code}
          </Alert>
        ) : null}

        {state.status === 'connecting' && !state.messages.length ? (
          <Skeleton variant="rounded" height={280} />
        ) : state.messages.length ? (
          <ol
            ref={list}
            aria-label="Chat messages"
            aria-live="polite"
            className="m-0 grid max-h-[28rem] list-none content-start gap-0.5 overflow-y-auto p-0"
          >
            {state.messages.map((m) => (
              <MessageRow
                key={m.id}
                message={m}
                muted={mutedIds.has(m.author.id)}
                onDelete={() => client?.remove(m.id)}
                onMute={(minutes) => client?.mute(m.author.id, minutes)}
                onUnmute={() => client?.unmute(m.author.id)}
              />
            ))}
          </ol>
        ) : (
          <EmptyState
            compact
            title="No messages yet"
            description="Messages appear here as viewers send them."
          />
        )}

        <form
          className="mt-4 flex items-start gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <TextField
            size="small"
            fullWidth
            label="Message as moderator"
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, MAX_LENGTH))}
            disabled={!open}
            helperText={`${text.length}/${MAX_LENGTH}`}
          />
          <Button
            type="submit"
            startIcon={<SendRounded />}
            disabled={!open || !text.trim()}
            className="shrink-0"
          >
            Send
          </Button>
        </form>
      </Card>

      <div className="grid content-start gap-6">
        <Card>
          <CardHeader title="Controls" />
          <div className="grid gap-4">
            <TextField
              select
              size="small"
              label="Slow mode"
              value={String(state.slowMode)}
              onChange={(e) => client?.setSlowMode(Number(e.target.value))}
              disabled={!open}
              helperText="How long each viewer waits between messages."
            >
              {SLOW_MODES.map((s) => (
                <MenuItem key={s} value={String(s)}>
                  {slowModeLabel(s)}
                </MenuItem>
              ))}
              {SLOW_MODES.includes(state.slowMode) ? null : (
                <MenuItem value={String(state.slowMode)}>{state.slowMode} seconds</MenuItem>
              )}
            </TextField>
            <Button variant="outline" onClick={() => setClearing(true)} disabled={!open}>
              Clear chat
            </Button>
          </div>
        </Card>
        <Card>
          <CardHeader
            title="Muted viewers"
            description="Muted viewers can still watch and read, but can’t send."
          />
          {state.mutes.length ? (
            <ul aria-label="Muted viewers" className="m-0 grid list-none gap-2 p-0">
              {state.mutes.map((m) => (
                <li key={m.authorId} className="flex items-center justify-between gap-2">
                  <span className="grid min-w-0">
                    <span className="truncate text-sm font-medium text-text">
                      {m.name || 'Viewer'}
                    </span>
                    <span className="text-xs text-text-muted">
                      {m.until ? `Until ${formatDateTime(m.until)}` : 'Until unmuted'}
                    </span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!open}
                    onClick={() => client?.unmute(m.authorId)}
                    aria-label={`Unmute ${m.name || 'viewer'}`}
                  >
                    Unmute
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-text-muted">Nobody is muted.</p>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={clearing}
        onClose={() => setClearing(false)}
        title="Clear the chat?"
        description="Every message disappears for all viewers. This can’t be undone."
        confirmLabel="Clear chat"
        variant="destructive"
        onConfirm={() => {
          client?.clear();
          setClearing(false);
        }}
      />
    </div>
  );
}
