'use client';

import InputAdornment from '@mui/material/InputAdornment';
import Slider from '@mui/material/Slider';
import TextField from '@mui/material/TextField';
import { useEffect, useId, useState, type ReactNode } from 'react';

export interface SliderNumberInputProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  helperText?: ReactNode;
  /** Format the slider's value label (e.g. "2.5 Mbps"). */
  formatValue?: (value: number) => string;
}

export function clampToStep(raw: number, min: number, max: number, step: number): number {
  if (Number.isNaN(raw)) return min;
  const clamped = Math.min(max, Math.max(min, raw));
  const stepped = Math.round((clamped - min) / step) * step + min;
  // Avoid 0.30000000000000004-style float noise.
  const decimals = (String(step).split('.')[1] ?? '').length;
  return Number(Math.min(max, stepped).toFixed(decimals));
}

/**
 * A range slider and a number field that always show the same value. Typing is free-form; the
 * number is clamped to [min, max] and the step when the field loses focus or Enter is pressed.
 */
export function SliderNumberInput({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
  helperText,
  formatValue,
}: SliderNumberInputProps) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));

  useEffect(() => setDraft(String(value)), [value]);

  const commit = () => {
    const next = clampToStep(Number(draft), min, max, step);
    setDraft(String(next));
    if (next !== value) onChange(next);
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4">
        <label
          id={`${id}-label`}
          htmlFor={`${id}-input`}
          className="text-sm font-semibold text-text"
        >
          {label}
        </label>
        <TextField
          id={`${id}-input`}
          size="small"
          type="number"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
          }}
          slotProps={{
            htmlInput: {
              min,
              max,
              step,
              inputMode: 'decimal',
              'aria-describedby': helperText ? `${id}-help` : undefined,
            },
            input: unit
              ? { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> }
              : undefined,
          }}
          sx={{ width: 160 }}
        />
      </div>
      <Slider
        aria-labelledby={`${id}-label`}
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(_e, v) => onChange(v as number)}
        valueLabelDisplay="auto"
        valueLabelFormat={formatValue ?? ((v) => (unit ? `${v} ${unit}` : String(v)))}
        getAriaValueText={formatValue ?? ((v) => (unit ? `${v} ${unit}` : String(v)))}
      />
      {helperText ? (
        <p id={`${id}-help`} className="text-xs text-text-muted">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
