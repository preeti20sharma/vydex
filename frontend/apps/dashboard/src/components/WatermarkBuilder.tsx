/**
 * Watermark layers editor with two modes: a form, and the raw JSON the OTP API accepts as
 * `annotate`. Both edit the same list; the JSON mode only hands valid layers back.
 */
import AddRounded from '@mui/icons-material/AddRounded';
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded';
import Alert from '@mui/material/Alert';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import {
  MAX_WATERMARK_LAYERS,
  WATERMARK_VARIABLES,
  type WatermarkLayer,
} from '@vaultstream/player-sdk';
import { Button, Chip, SegmentedControl, SliderNumberInput } from '@vaultstream/ui';
import { useRef, useState } from 'react';

import { MAX_TEXT, newLayer, parseLayers } from '../lib/watermark';

type Mode = 'form' | 'json';

function LayerEditor({
  layer,
  index,
  onChange,
  onRemove,
  disabled,
}: {
  layer: WatermarkLayer;
  index: number;
  onChange: (layer: WatermarkLayer) => void;
  onRemove: () => void;
  disabled?: boolean;
}) {
  const textRef = useRef<HTMLInputElement>(null);
  const set = (changes: Partial<WatermarkLayer>) =>
    onChange({ ...layer, ...changes } as WatermarkLayer);

  const switchType = (type: WatermarkLayer['type']) => {
    if (type === layer.type) return;
    const fresh = newLayer(type);
    onChange({
      ...fresh,
      text: layer.text,
      color: layer.color,
      opacity: layer.opacity,
      size: layer.size,
    });
  };

  const insert = (variable: string) => {
    const input = textRef.current;
    const token = `{${variable}}`;
    const start = input?.selectionStart ?? layer.text.length;
    const end = input?.selectionEnd ?? layer.text.length;
    set({
      text: `${layer.text.slice(0, start)}${token}${layer.text.slice(end)}`.slice(0, MAX_TEXT),
    });
  };

  return (
    <fieldset
      className="grid gap-3 rounded-xl border border-border p-3"
      aria-label={`Layer ${index + 1}`}
      disabled={disabled}
    >
      <div className="flex items-center justify-between gap-2">
        <legend className="text-sm font-semibold text-text">Layer {index + 1}</legend>
        <IconButton size="small" aria-label={`Remove layer ${index + 1}`} onClick={onRemove}>
          <DeleteOutlineRounded fontSize="small" />
        </IconButton>
      </div>
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <TextField
          select
          size="small"
          label="Kind"
          value={layer.type}
          onChange={(e) => switchType(e.target.value as WatermarkLayer['type'])}
        >
          <MenuItem value="moving">Moving</MenuItem>
          <MenuItem value="static">Fixed position</MenuItem>
        </TextField>
        <TextField
          size="small"
          label="Text"
          value={layer.text}
          inputRef={textRef}
          onChange={(e) => set({ text: e.target.value.slice(0, MAX_TEXT) })}
          helperText={`${layer.text.length}/${MAX_TEXT}`}
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-text-muted">Insert:</span>
        {WATERMARK_VARIABLES.map((v) => (
          <Chip
            key={v}
            size="small"
            label={`{${v}}`}
            onClick={() => insert(v)}
            aria-label={`Insert ${v}`}
          />
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label="Color picker"
            value={layer.color}
            onChange={(e) => set({ color: e.target.value.toUpperCase() })}
            className="h-9 w-10 cursor-pointer rounded border border-border bg-transparent"
          />
          <TextField
            size="small"
            label="Color"
            value={layer.color}
            onChange={(e) => set({ color: e.target.value })}
          />
        </div>
        <SliderNumberInput
          label="Text size"
          unit="px"
          min={8}
          max={72}
          value={layer.size}
          onChange={(size) => set({ size })}
        />
        <SliderNumberInput
          label="Opacity"
          min={0.05}
          max={1}
          step={0.05}
          value={layer.opacity}
          onChange={(opacity) => set({ opacity })}
        />
        {layer.type === 'moving' ? (
          <>
            <SliderNumberInput
              label="Moves every"
              unit="ms"
              min={1000}
              max={60000}
              step={500}
              value={layer.interval}
              onChange={(interval) => set({ interval })}
            />
            <SliderNumberInput
              label="Hidden between moves"
              unit="ms"
              min={0}
              max={60000}
              step={100}
              value={layer.skip}
              onChange={(skip) => set({ skip })}
            />
          </>
        ) : (
          <>
            <SliderNumberInput
              label="From the left"
              min={0}
              max={1}
              step={0.01}
              value={layer.x}
              onChange={(x) => set({ x })}
              formatValue={(v) => `${Math.round(v * 100)}%`}
            />
            <SliderNumberInput
              label="From the top"
              min={0}
              max={1}
              step={0.01}
              value={layer.y}
              onChange={(y) => set({ y })}
              formatValue={(v) => `${Math.round(v * 100)}%`}
            />
          </>
        )}
      </div>
    </fieldset>
  );
}

export function WatermarkBuilder({
  value,
  onChange,
  disabled,
}: {
  value: WatermarkLayer[];
  onChange: (layers: WatermarkLayer[]) => void;
  disabled?: boolean;
}) {
  const [mode, setMode] = useState<Mode>('form');
  const [json, setJson] = useState('');
  const [error, setError] = useState<string | null>(null);

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    if (next === 'json') {
      setJson(JSON.stringify(value, null, 2));
      setError(null);
      setMode('json');
      return;
    }
    try {
      onChange(parseLayers(json));
      setError(null);
      setMode('form');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const onJson = (text: string) => {
    setJson(text);
    try {
      onChange(parseLayers(text));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const full = value.length >= MAX_WATERMARK_LAYERS;

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-text-muted">
          Variables are filled in for each viewer when playback starts.
        </p>
        <SegmentedControl
          aria-label="Watermark editor mode"
          size="sm"
          value={mode}
          onChange={switchMode}
          options={[
            { value: 'form', label: 'Form' },
            { value: 'json', label: 'JSON' },
          ]}
        />
      </div>
      {mode === 'form' ? (
        <>
          {value.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-text-muted">
              No watermark. Add a layer to stamp each viewer’s details on the video.
            </p>
          ) : null}
          {value.map((layer, i) => (
            <LayerEditor
              key={i}
              index={i}
              layer={layer}
              disabled={disabled}
              onChange={(next) => onChange(value.map((l, j) => (j === i ? next : l)))}
              onRemove={() => onChange(value.filter((_l, j) => j !== i))}
            />
          ))}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              startIcon={<AddRounded />}
              disabled={disabled || full}
              onClick={() => onChange([...value, newLayer('moving')])}
            >
              Moving text
            </Button>
            <Button
              size="sm"
              variant="outline"
              startIcon={<AddRounded />}
              disabled={disabled || full}
              onClick={() => onChange([...value, newLayer('static')])}
            >
              Fixed text
            </Button>
            {full ? (
              <span className="self-center text-xs text-text-muted">
                Up to {MAX_WATERMARK_LAYERS} layers.
              </span>
            ) : null}
          </div>
        </>
      ) : (
        <TextField
          label="Layers (JSON)"
          multiline
          minRows={8}
          value={json}
          disabled={disabled}
          onChange={(e) => onJson(e.target.value)}
          error={!!error}
          slotProps={{ htmlInput: { spellCheck: false, className: 'font-mono text-xs' } }}
        />
      )}
      {error ? <Alert severity="error">{error}</Alert> : null}
    </div>
  );
}
