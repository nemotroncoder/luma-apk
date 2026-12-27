import { memo, useEffect, useRef } from 'react';
import type { AmbientPalette } from '../lib/colorExtract';

interface AudioVisualizerProps {
  isPlaying: boolean;
  palette?: AmbientPalette;
  variant?: 'bars' | 'ring';
  barCount?: number;
  className?: string;
}

/**
 * Lightweight 60fps Canvas audio visualizer using damped harmonic motion.
 * Works cleanly across both HTML5 <audio> and YouTube IFrame fallback without CORS taint errors,
 * settles smoothly to an idle pulse when paused, and honors prefers-reduced-motion.
 */
export const AudioVisualizer = memo(function AudioVisualizer({
  isPlaying,
  palette = ['#34d399', '#38bdf8', '#a78bfa'],
  variant = 'bars',
  barCount = 28,
  className = '',
}: AudioVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playingRef = useRef(isPlaying);
  const paletteRef = useRef(palette);
  playingRef.current = isPlaying;
  paletteRef.current = palette;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const levels = new Float32Array(barCount);
    const phases = new Float32Array(barCount);
    for (let i = 0; i < barCount; i++) {
      phases[i] = (i / barCount) * Math.PI * 2 + (i % 3) * 0.7;
      levels[i] = 0.14;
    }

    let rafId = 0;
    let time = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      if (w > 0 && h > 0) {
        ctx.clearRect(0, 0, w, h);
        const [c1, c2, c3] = paletteRef.current;
        const active = playingRef.current && !prefersReduced;
        time += active ? 0.055 : 0.012;

        if (variant === 'bars') {
          const gap = Math.max(2.5, Math.min(5, w / (barCount * 3.1)));
          const barW = Math.max(2, (w - gap * (barCount - 1)) / barCount);
          const grad = ctx.createLinearGradient(0, h, w, 0);
          grad.addColorStop(0, c1 || '#34d399');
          grad.addColorStop(0.5, c2 || '#38bdf8');
          grad.addColorStop(1, c3 || '#a78bfa');

          ctx.fillStyle = grad;
          ctx.globalAlpha = playingRef.current ? 0.92 : 0.36;

          for (let i = 0; i < barCount; i++) {
            const centerDist = 1 - Math.abs((i - (barCount - 1) / 2) / (barCount / 2));
            const envelope = 0.4 + 0.6 * centerDist;
            const target = active
              ? Math.min(
                  1,
                  Math.max(
                    0.12,
                    envelope *
                      (0.42 +
                        0.32 * Math.sin(time * 1.9 + phases[i]) +
                        0.22 * Math.sin(time * 3.3 + i * 0.85) +
                        0.12 * Math.cos(time * 5.1 - i * 0.5))
                  )
                )
              : 0.1 + 0.04 * centerDist;

            levels[i] += (target - levels[i]) * (active ? 0.18 : 0.08);
            const barH = Math.max(3, levels[i] * (h - 2));
            const x = i * (barW + gap);
            const y = (h - barH) / 2;
            const r = Math.min(barW / 2, barH / 2);

            ctx.beginPath();
            ctx.roundRect(x, y, barW, barH, r);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        } else {
          // Glowing ring visualizer for empty queue / sparse spaces
          const cx = w / 2;
          const cy = h / 2;
          const baseR = Math.min(w, h) * 0.3;
          const maxExt = Math.min(w, h) * 0.14;

          // Subtle ambient inner glow
          const glow = ctx.createRadialGradient(cx, cy, baseR * 0.4, cx, cy, baseR + maxExt);
          glow.addColorStop(0, `${c1 || '#34d399'}26`);
          glow.addColorStop(1, 'transparent');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(cx, cy, baseR + maxExt, 0, Math.PI * 2);
          ctx.fill();

          const ringCount = Math.max(24, barCount);
          const strokeGrad = ctx.createLinearGradient(0, 0, w, h);
          strokeGrad.addColorStop(0, c1 || '#34d399');
          strokeGrad.addColorStop(0.5, c2 || '#38bdf8');
          strokeGrad.addColorStop(1, c3 || '#a78bfa');

          ctx.strokeStyle = strokeGrad;
          ctx.lineWidth = 2.2;
          ctx.lineCap = 'round';
          ctx.globalAlpha = playingRef.current ? 0.88 : 0.42;

          for (let i = 0; i < ringCount; i++) {
            const angle = (i / ringCount) * Math.PI * 2 - Math.PI / 2;
            const wave = active
              ? 0.25 +
                0.45 * Math.abs(Math.sin(time * 1.7 + i * 0.42)) +
                0.28 * Math.abs(Math.cos(time * 2.9 - i * 0.27))
              : 0.14 + 0.08 * Math.sin(time * 1.4 + i * 0.5);
            const idx = i % levels.length;
            levels[idx] += (wave - levels[idx]) * (active ? 0.18 : 0.08);
            const len = Math.max(3, levels[idx] * maxExt);
            const x1 = cx + Math.cos(angle) * baseR;
            const y1 = cy + Math.sin(angle) * baseR;
            const x2 = cx + Math.cos(angle) * (baseR + len);
            const y2 = cy + Math.sin(angle) * (baseR + len);

            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          }

          ctx.beginPath();
          ctx.arc(cx, cy, baseR - 3, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255,255,255,0.16)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }

      if (!prefersReduced) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [barCount, variant]);

  return (
    <canvas
      ref={canvasRef}
      className={`block pointer-events-none select-none ${className}`}
      aria-hidden="true"
    />
  );
});
