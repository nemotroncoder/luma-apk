import { memo } from 'react';
import type { AmbientPalette } from '../lib/colorExtract';
import { CHRISTMAS_MODE } from '../lib/seasonal';

interface AmbientBackdropProps {
  palette: AmbientPalette;
}

const SNOW_FLAKES: Array<{ left: string; size: number; duration: string; delay: string; opacity: number }> = [
  { left: '6%', size: 2.5, duration: '19s', delay: '-2s', opacity: 0.2 },
  { left: '14%', size: 2, duration: '24s', delay: '-11s', opacity: 0.14 },
  { left: '22%', size: 3, duration: '21s', delay: '-6s', opacity: 0.22 },
  { left: '31%', size: 2, duration: '26s', delay: '-14s', opacity: 0.15 },
  { left: '39%', size: 2.5, duration: '20s', delay: '-8s', opacity: 0.18 },
  { left: '47%', size: 3.5, duration: '23s', delay: '-17s', opacity: 0.16 },
  { left: '55%', size: 2, duration: '22s', delay: '-4s', opacity: 0.14 },
  { left: '63%', size: 3, duration: '18s', delay: '-9s', opacity: 0.21 },
  { left: '70%', size: 2, duration: '25s', delay: '-13s', opacity: 0.13 },
  { left: '77%', size: 2.5, duration: '21s', delay: '-3s', opacity: 0.19 },
  { left: '84%', size: 3, duration: '24s', delay: '-16s', opacity: 0.17 },
  { left: '91%', size: 2, duration: '20s', delay: '-7s', opacity: 0.15 },
  { left: '43%', size: 2, duration: '27s', delay: '-19s', opacity: 0.12 },
  { left: '96%', size: 2.5, duration: '22s', delay: '-12s', opacity: 0.16 },
];

/**
 * Pure GPU-composited dynamic gradient mesh.
 * Uses radial-gradient alpha falloff + transform: translate3d instead of heavy animated filter: blur(),
 * keeping scrolling and playback locked at 60-120fps on both mobile and desktop.
 */
export const AmbientBackdrop = memo(function AmbientBackdrop({ palette }: AmbientBackdropProps) {
  const [c1, c2, c3] = palette;

  return (
    <div
      className="fixed inset-0 -z-10 overflow-hidden bg-[#0B0D12] pointer-events-none select-none"
      aria-hidden="true"
    >
      {/* Vivid macOS-style ambient orbs using pure radial falloff */}
      <div
        className="absolute -top-[28%] -left-[16%] w-[86vw] h-[86vw] rounded-full opacity-75 animate-luma-a"
        style={{
          background: `radial-gradient(circle at center, ${c1} 0%, ${c1}88 28%, transparent 66%)`,
          transition: 'background 1200ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />
      <div
        className="absolute top-[12%] -right-[20%] w-[78vw] h-[78vw] rounded-full opacity-70 animate-luma-b"
        style={{
          background: `radial-gradient(circle at center, ${c2} 0%, ${c2}80 30%, transparent 68%)`,
          transition: 'background 1200ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />
      <div
        className="absolute -bottom-[30%] left-[12%] w-[80vw] h-[80vw] rounded-full opacity-65 animate-luma-a"
        style={{
          background: `radial-gradient(circle at center, ${c3} 0%, ${c3}77 26%, transparent 66%)`,
          transition: 'background 1200ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />
      {/* Subtle animated aurora ribbon gliding behind frosted glass panels */}
      <div
        className="absolute top-[18%] -left-[12%] w-[124vw] h-[42vh] rounded-[100%] animate-luma-aurora"
        style={{
          background: `linear-gradient(105deg, transparent 8%, ${c1}55 32%, ${c2}66 56%, ${c3}44 78%, transparent 94%)`,
          transition: 'background 1200ms cubic-bezier(0.22, 1, 0.36, 1)',
        }}
      />

      {/* Measured contrast scrim for crisp glass readability */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#0B0D12]/32 via-[#0B0D12]/50 to-[#0B0D12]/82" />

      {/* Ultra-light GPU-accelerated falling snow (Christmas season only) */}
      {CHRISTMAS_MODE && (
        <div className="absolute inset-0 overflow-hidden">
          {SNOW_FLAKES.map((flake, idx) => (
            <span
              key={idx}
              className="animate-luma-snow absolute -top-2 rounded-full bg-white"
              style={{
                left: flake.left,
                width: `${flake.size}px`,
                height: `${flake.size}px`,
                opacity: flake.opacity,
                animationDuration: flake.duration,
                animationDelay: flake.delay,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
});
