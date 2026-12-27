import { memo } from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateCardProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  visual?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

/**
 * Animated glass empty-state card with a gentle floating icon, concise hint, and one-click action.
 */
export const EmptyStateCard = memo(function EmptyStateCard({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  visual,
  children,
  className = '',
}: EmptyStateCardProps) {
  return (
    <div
      className={`glass-card rounded-3xl p-8 sm:p-10 text-center flex flex-col items-center justify-center relative overflow-hidden ${className}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 left-1/2 -translate-x-1/2 w-56 h-32 rounded-full opacity-30"
        style={{
          background: 'radial-gradient(circle, var(--ambient-a) 0%, transparent 70%)',
        }}
      />

      {visual ? (
        <div className="relative z-10 mb-3 flex items-center justify-center">{visual}</div>
      ) : (
        <div className="relative z-10 w-14 h-14 rounded-2xl bg-white/[0.06] border border-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] flex items-center justify-center mb-4 animate-luma-float">
          <Icon className="w-6 h-6 text-zinc-200" />
        </div>
      )}

      <h3 className="relative z-10 font-display text-base sm:text-lg font-semibold text-white">
        {title}
      </h3>
      <p className="relative z-10 text-xs sm:text-sm text-zinc-400 mt-1.5 max-w-sm leading-relaxed">
        {description}
      </p>

      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="relative z-10 mt-5 min-h-[44px] px-6 rounded-full bg-white text-[#0B0D12] text-xs sm:text-sm font-semibold hover:bg-zinc-200 luma-press luma-hover-lift"
        >
          {actionLabel}
        </button>
      )}

      {children && <div className="relative z-10 mt-5 w-full">{children}</div>}
    </div>
  );
});
