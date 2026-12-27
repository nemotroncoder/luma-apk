import { memo } from 'react';

export const SearchSkeletonList = memo(function SearchSkeletonList({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-label="Loading results" role="status">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="flex items-center gap-3 px-2.5 sm:px-3 py-2 min-h-[58px] rounded-xl bg-white/[0.025] border border-white/[0.05]"
        >
          <div className="w-11 h-11 rounded-lg luma-skeleton shrink-0" />
          <div className="flex-1 min-w-0 space-y-2">
            <div
              className="h-3.5 rounded-full luma-skeleton"
              style={{ width: `${52 + ((i * 17) % 34)}%` }}
            />
            <div
              className="h-2.5 rounded-full luma-skeleton"
              style={{ width: `${30 + ((i * 13) % 28)}%` }}
            />
          </div>
          <div className="hidden sm:block w-10 h-3 rounded-full luma-skeleton shrink-0" />
        </div>
      ))}
    </div>
  );
});

export const CardGridSkeleton = memo(function CardGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4" aria-label="Loading" role="status">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="glass-card rounded-2xl p-3 space-y-2.5">
          <div className="w-full aspect-square rounded-xl luma-skeleton" />
          <div className="h-3.5 rounded-full luma-skeleton w-3/4" />
          <div className="h-2.5 rounded-full luma-skeleton w-1/2" />
        </div>
      ))}
    </div>
  );
});
