import { CHRISTMAS_MODE } from '../lib/seasonal';

interface ChristmasLogoCapProps {
  className?: string;
}

/**
 * Tiny minimal Santa cap resting subtly on the Luma logo during Christmas season.
 * Pure inline SVG, zero layout shift, zero extra requests.
 */
export function ChristmasLogoCap({ className = '' }: ChristmasLogoCapProps) {
  if (!CHRISTMAS_MODE) return null;

  return (
    <svg
      viewBox="0 0 32 24"
      fill="none"
      aria-hidden="true"
      className={`pointer-events-none select-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] ${className}`}
    >
      {/* Warm crimson cap body */}
      <path
        d="M5 17C6.5 9.5 13 4 21.5 5.5C24.8 6.1 27.2 8.2 28.5 11.2C25.2 9.4 22.8 9.8 20.8 11.5L19.5 17H5Z"
        fill="#D93848"
      />
      {/* Subtle highlight fold */}
      <path
        d="M9 14.5C10.5 9.8 14.8 6.8 20 7.2"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      {/* Soft white brim */}
      <rect x="3.5" y="15.5" width="17.5" height="4.2" rx="2.1" fill="#F4F4F5" />
      {/* Tiny pom-pom */}
      <circle cx="28.2" cy="11.8" r="2.6" fill="#F4F4F5" />
    </svg>
  );
}
