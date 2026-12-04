/**
 * Stream settings fields, shared by the create dialog and the Settings tab. Features the plan
 * doesn't include are disabled with an upgrade hint; latency, DVR and recording are locked while
 * the stream is live.
 */
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import MenuItem from '@mui/material/MenuItem';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';

import {
  CHAT_MODE_LABEL,
  DVR_WINDOWS,
  LATENCY_LABEL,
  type ChatMode,
  type LatencyMode,
  type LiveAccess,
} from '../../lib/live';
import { FeatureHint } from './parts';
import {
  SLOW_MODES,
  slowModeLabel,
  TITLE_MAX,
  type StreamForm,
  type StreamFormErrors,
} from './streamForm';

const CHAT_HELP: Record<ChatMode, string> = {
  anonymous: 'Viewers pick a display name, then chat.',
  authenticated: 'Only viewers whose OTP has a userId can send, under their name.',
  off: 'No chat panel in the player.',
};

export function StreamFields({
  form,
  errors,
  set,
  access,
  locked = false,
  advanced = false,
  children,
}: {
  form: StreamForm;
  errors: StreamFormErrors;
  set: (changes: Partial<StreamForm>) => void;
  access: LiveAccess | undefined;
  /** The stream is live: latency, DVR and recording can't change. */
  locked?: boolean;
  /** Description and slow mode (the Settings tab). */
  advanced?: boolean;
  children?: React.ReactNode;
}) {
  const features = access?.features;
  const lockNote = locked ? 'Can’t change while the stream is live.' : undefined;

  return (
    <div className="grid gap-5">
      <TextField
        label="Title"
        required
        value={form.title}
        onChange={(e) => set({ title: e.target.value.slice(0, TITLE_MAX) })}
        error={!!errors.title}
        helperText={errors.title ?? 'At least 4 characters. Viewers see it in the player.'}
        placeholder="Weekly office hours"
      />
      {advanced ? (
        <TextField
          label="Description"
          multiline
          minRows={2}
          value={form.description}
          onChange={(e) => set({ description: e.target.value })}
          error={!!errors.description}
          helperText={errors.description}
        />
      ) : null}

      <FormControl error={!!errors.chatMode}>
        <FormLabel id="chat-mode-label">Chat</FormLabel>
        <RadioGroup
          row
          aria-labelledby="chat-mode-label"
          value={form.chatMode}
          onChange={(e) => set({ chatMode: e.target.value as ChatMode })}
        >
          {(Object.keys(CHAT_MODE_LABEL) as ChatMode[]).map((mode) => (
            <FormControlLabel
              key={mode}
              value={mode}
              control={<Radio size="small" />}
              label={CHAT_MODE_LABEL[mode]}
              disabled={mode !== 'off' && features?.chat === false}
            />
          ))}
        </RadioGroup>
        <FormHelperText>{errors.chatMode ?? CHAT_HELP[form.chatMode]}</FormHelperText>
        <FeatureHint feature="chat" access={access} />
      </FormControl>

      {advanced && form.chatMode !== 'off' ? (
        <TextField
          select
          label="Slow mode"
          value={String(form.slowMode)}
          onChange={(e) => set({ slowMode: Number(e.target.value) })}
          helperText={errors.slowMode ?? 'How long each viewer waits between messages.'}
          error={!!errors.slowMode}
        >
          {SLOW_MODES.map((s) => (
            <MenuItem key={s} value={String(s)}>
              {slowModeLabel(s)}
            </MenuItem>
          ))}
        </TextField>
      ) : null}

      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-4">
          <FormControlLabel
            control={
              <Switch
                checked={form.dvr && features?.dvr !== false}
                onChange={(e) => set({ dvr: e.target.checked })}
                disabled={locked || features?.dvr === false}
              />
            }
            label="DVR (viewers can rewind)"
          />
          {form.dvr && features?.dvr !== false ? (
            <TextField
              select
              size="small"
              label="DVR window"
              value={String(form.dvrWindow)}
              onChange={(e) => set({ dvrWindow: Number(e.target.value) })}
              disabled={locked}
              error={!!errors.dvrWindow}
              helperText={errors.dvrWindow}
              className="min-w-40"
            >
              {DVR_WINDOWS.map((w) => (
                <MenuItem key={w.value} value={String(w.value)}>
                  {w.label}
                </MenuItem>
              ))}
              {DVR_WINDOWS.some((w) => w.value === form.dvrWindow) ? null : (
                <MenuItem value={String(form.dvrWindow)}>{form.dvrWindow} seconds</MenuItem>
              )}
            </TextField>
          ) : null}
        </div>
        <FeatureHint feature="dvr" access={access} />
      </div>

      <div className="grid gap-1">
        <FormControlLabel
          control={
            <Switch
              checked={form.record && features?.recording !== false}
              onChange={(e) => set({ record: e.target.checked })}
              disabled={locked || features?.recording === false}
            />
          }
          label="Record to VOD"
        />
        <p className="text-xs text-text-muted">
          Each broadcast becomes an encrypted video in the “Live recordings” folder, played with the
          same watermark and protection as your other videos.
        </p>
        <FeatureHint feature="recording" access={access} />
      </div>

      <FormControl error={!!errors.latency}>
        <FormLabel id="latency-label">Latency</FormLabel>
        <RadioGroup
          row
          aria-labelledby="latency-label"
          value={form.latency}
          onChange={(e) => set({ latency: e.target.value as LatencyMode })}
        >
          {(Object.keys(LATENCY_LABEL) as LatencyMode[]).map((mode) => (
            <FormControlLabel
              key={mode}
              value={mode}
              control={<Radio size="small" />}
              label={LATENCY_LABEL[mode]}
              disabled={locked || (mode === 'low' && features?.latency === false)}
            />
          ))}
        </RadioGroup>
        <FormHelperText>
          {errors.latency ??
            lockNote ??
            'Low latency uses 1-second segments: closer to real time, more rebuffering on weak connections.'}
        </FormHelperText>
        <FeatureHint feature="latency" access={access} />
      </FormControl>

      <div className="grid gap-2">
        <FormControlLabel
          control={
            <Switch checked={form.schedule} onChange={(e) => set({ schedule: e.target.checked })} />
          }
          label="Schedule stream"
        />
        {form.schedule ? (
          <TextField
            type="datetime-local"
            label="Starts at"
            value={form.scheduledAt}
            onChange={(e) => set({ scheduledAt: e.target.value })}
            error={!!errors.scheduledAt}
            helperText={
              errors.scheduledAt ??
              'Listed under Scheduled until then. Viewers see “This stream hasn’t started yet”.'
            }
            slotProps={{ inputLabel: { shrink: true } }}
          />
        ) : null}
      </div>
      {children}
    </div>
  );
}
