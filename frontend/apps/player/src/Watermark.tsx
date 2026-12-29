/**
 * Viewer watermark, drawn on a canvas over the video. It names the viewer in a screen recording.
 * It is a deterrent, not a lock: if the canvas is removed or hidden, playback stops.
 */
import { useEffect, useRef } from 'react';

import type { WatermarkLayer } from './session';
import { isTampered, placeLayer } from './placement';

function draw(canvas: HTMLCanvasElement, layers: WatermarkLayer[], now: number) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const { clientWidth: width, clientHeight: height } = canvas;
  const ratio = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.textBaseline = 'top';
  layers.forEach((layer, i) => {
    const place = placeLayer(layer, i, now);
    if (!place) return;
    const size = Math.max(9, (layer.size * height) / 720);
    context.font = `600 ${size}px sans-serif`;
    context.globalAlpha = layer.opacity;
    context.fillStyle = layer.color;
    // Long text on a small player is squeezed to fit rather than cut off.
    const textWidth = Math.min(context.measureText(layer.text).width, width * 0.95);
    context.fillText(
      layer.text,
      place.x * Math.max(0, width - textWidth),
      place.y * Math.max(0, height - size * 1.2),
      textWidth,
    );
  });
}

export function Watermark({
  layers,
  onTamper,
}: {
  layers: WatermarkLayer[];
  onTamper: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const tick = () => {
      if (isTampered(canvas)) onTamper();
      else draw(canvas, layers, Date.now());
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [layers, onTamper]);
  return (
    <canvas
      ref={ref}
      data-testid="watermark"
      aria-hidden
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
