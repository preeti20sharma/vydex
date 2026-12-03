/**
 * Watermark layers in the dashboard: defaults, and the same checks the server makes
 * (backend/apps/playback/watermark.py), so the JSON editor can say what is wrong before saving.
 */
import { MAX_WATERMARK_LAYERS, type WatermarkLayer } from '@vaultstream/player-sdk';

export const MAX_TEXT = 200;

export function newLayer(type: WatermarkLayer['type']): WatermarkLayer {
  return type === 'moving'
    ? { type, text: '{email}', color: '#FFFFFF', opacity: 0.6, size: 16, interval: 5000, skip: 0 }
    : { type, text: '{name}', color: '#FFFFFF', opacity: 0.4, size: 14, x: 0.05, y: 0.05 };
}

function num(value: unknown, label: string, low: number, high: number, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) throw new Error(`${label} must be a number.`);
  if (n < low || n > high) throw new Error(`${label} must be between ${low} and ${high}.`);
  return n;
}

function layer(raw: unknown, index: number): WatermarkLayer {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new Error(`Layer ${index} must be an object.`);
  const r = raw as Record<string, unknown>;
  const rawType = String(r.type ?? 'moving').toLowerCase();
  const type = rawType === 'rtext' ? 'moving' : rawType === 'text' ? 'static' : rawType;
  if (type !== 'moving' && type !== 'static')
    throw new Error(`Layer ${index}: type must be moving or static.`);
  const text = String(r.text ?? '').trim();
  if (!text) throw new Error(`Layer ${index} needs some text.`);
  if (text.length > MAX_TEXT)
    throw new Error(`Layer ${index}: text can be up to ${MAX_TEXT} characters.`);
  const color = /^(?:#|0x)?([0-9a-f]{6})$/i.exec(String(r.color ?? '#FFFFFF').trim());
  if (!color) throw new Error(`Layer ${index}: color must look like #FF0000.`);
  const base = {
    text,
    color: `#${color[1]!.toUpperCase()}`,
    opacity:
      Math.round(num(r.opacity ?? r.alpha, `Layer ${index}: opacity`, 0.05, 1, 0.6) * 100) / 100,
    size: Math.round(num(r.size, `Layer ${index}: size`, 8, 72, 16)),
  };
  if (type === 'moving') {
    return {
      type,
      ...base,
      interval: Math.round(num(r.interval, `Layer ${index}: interval`, 1000, 60000, 5000)),
      skip: Math.round(num(r.skip, `Layer ${index}: skip`, 0, 60000, 0)),
    };
  }
  return {
    type,
    ...base,
    x: Math.round(num(r.x, `Layer ${index}: x`, 0, 1, 0.05) * 1000) / 1000,
    y: Math.round(num(r.y, `Layer ${index}: y`, 0, 1, 0.05) * 1000) / 1000,
  };
}

/** Normalized layers from JSON text or any value; throws an Error with a readable message. */
export function parseLayers(value: unknown): WatermarkLayer[] {
  let data = value;
  if (typeof data === 'string') {
    if (!data.trim()) return [];
    try {
      data = JSON.parse(data);
    } catch {
      throw new Error('Watermark must be valid JSON.');
    }
  }
  if (data && typeof data === 'object' && !Array.isArray(data)) data = [data];
  if (!Array.isArray(data)) throw new Error('Watermark must be a list of layers.');
  if (data.length > MAX_WATERMARK_LAYERS)
    throw new Error(`Up to ${MAX_WATERMARK_LAYERS} watermark layers.`);
  return data.map((raw, i) => layer(raw, i + 1));
}

/** How a layer's text will read for a sample viewer, for previews. */
export function sampleText(text: string): string {
  const today = new Date().toISOString().slice(0, 10);
  const values: Record<string, string> = {
    name: 'Sam Viewer',
    email: 'sam@example.com',
    userId: 'user-1042',
    ip: '203.0.113.7',
    date: today,
  };
  return text.replace(/\{(name|email|userId|ip|date)\}/g, (_m, key: string) => values[key] ?? '');
}

export function sampleLayers(layers: WatermarkLayer[]): WatermarkLayer[] {
  return layers.map((l) => ({ ...l, text: sampleText(l.text) }));
}
