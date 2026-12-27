import { memo } from 'react';

interface MiniEqualizerProps {
  playing: boolean;
  color?: string;
  size?: 'sm' | 'md';
  className?: string;
  label?: string;
}

/**
 * Lightweight 3-bar GPU scaleY equalizer indicator.
 * Smoothly pauses in-place when audio pauses without tearing down the DOM.
 */
export const MiniEqualizer = memo(function MiniEqualizer({
  playing,
  color = 'var(--luma-accent)',
  size = 'sm',
  className = '',
  label = 'Audio equalizer',
}: MiniEqualizerProps) {
  const heightClass = size === 'md' ? 'h-4' : 'h-3';
  const barWidth = size === 'md' ? 'w-[3px]' : 'w-[2.5px]';

  return (
    <span
      className={`inline-flex items-end gap-[2px] ${heightClass} shrink-0 ${className}`}
      role="img"
      aria-label={playing ? label : 'Paused'}
    >
      <span
        className={`${barWidth} h-full rounded-full animate-eq-bar-1 ${playing ? '' : 'luma-eq-paused'}`}
        style={{ backgroundColor: color, transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease' }}
      />
      <span
        className={`${barWidth} h-full rounded-full animate-eq-bar-2 ${playing ? '' : 'luma-eq-paused'}`}
        style={{ backgroundColor: color, transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease' }}
      />
      <span
        className={`${barWidth} h-full rounded-full animate-eq-bar-3 ${playing ? '' : 'luma-eq-paused'}`}
        style={{ backgroundColor: color, transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease' }}
      />
    </span>
  );
});
