import { useEffect, useState } from 'react';
import { Check, Loader2, LogOut, Search } from 'lucide-react';
import {
  getArtistInitials,
  getCachedArtistImage,
  normalizeArtistKey,
  resolveArtistImagesBatch,
} from '../../lib/artistImages';
import { DEFAULT_ALBUM_ART, SEED_ONBOARDING_ARTISTS } from '../../lib/constants';
import { searchItunesArtists } from '../../lib/waterfallSearch';
import type { ArtistSummary } from '../../types/music';
import { Artwork } from '../Artwork';

interface OnboardingModalProps {
  open: boolean;
  initialSelected: ArtistSummary[];
  onComplete: (artists: ArtistSummary[]) => void;
  onSkip?: () => void;
  onSignOut?: () => void;
  onClose?: () => void;
}

export function OnboardingModal({
  open,
  initialSelected,
  onComplete,
  onSkip,
  onSignOut,
  onClose,
}: OnboardingModalProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ArtistSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<ArtistSummary[]>(initialSelected);
  const [artistPortraits, setArtistPortraits] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const name of SEED_ONBOARDING_ARTISTS) {
      const hit = getCachedArtistImage(name);
      if (hit) initial[normalizeArtistKey(name)] = hit;
    }
    return initial;
  });

  useEffect(() => {
    setSelected(initialSelected);
  }, [initialSelected, open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(
        SEED_ONBOARDING_ARTISTS.map((name, i) => ({
          id: `seed_${i}_${name}`,
          name,
          artwork: getCachedArtistImage(name) || '',
          genre: 'Artist',
        }))
      );
      return;
    }

    setLoading(true);
    const timer = window.setTimeout(async () => {
      const found = await searchItunesArtists(trimmed);
      setResults(found);
      setLoading(false);
    }, 320);

    return () => clearTimeout(timer);
  }, [query, open]);

  // Resolve real portraits in parallel via Wikipedia + JioSaavn Promise.any race (2000ms timeout)
  const resultsKey = results.map((r) => normalizeArtistKey(r.name)).join('|');
  useEffect(() => {
    if (!open || results.length === 0) return;
    let cancelled = false;
    const seed: Record<string, string> = {};
    const toResolve: string[] = [];

    for (const artist of results) {
      const key = normalizeArtistKey(artist.name);
      const cached = getCachedArtistImage(artist.name);
      if (cached) {
        seed[key] = cached;
      } else {
        toResolve.push(artist.name);
      }
    }

    if (Object.keys(seed).length > 0) {
      setArtistPortraits((prev) => ({ ...prev, ...seed }));
    }

    if (toResolve.length > 0) {
      void resolveArtistImagesBatch(toResolve, [], (key, url) => {
        if (!cancelled) {
          setArtistPortraits((prev) => (prev[key] === url ? prev : { ...prev, [key]: url }));
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [open, resultsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  const isSelected = (name: string) =>
    selected.some((a) => a.name.toLowerCase() === name.toLowerCase());

  const resolveDisplayArtwork = (artist: ArtistSummary): string => {
    const key = normalizeArtistKey(artist.name);
    if (artistPortraits[key]) return artistPortraits[key];
    const cached = getCachedArtistImage(artist.name);
    if (cached) return cached;
    if (artist.artwork && artist.artwork !== DEFAULT_ALBUM_ART) return artist.artwork;
    return '';
  };

  const toggleArtist = (artist: ArtistSummary) => {
    const portrait = resolveDisplayArtwork(artist);
    const enriched: ArtistSummary = portrait ? { ...artist, artwork: portrait } : artist;
    setSelected((prev) =>
      prev.some((a) => a.name.toLowerCase() === artist.name.toLowerCase())
        ? prev.filter((a) => a.name.toLowerCase() !== artist.name.toLowerCase())
        : [...prev, enriched]
    );
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#0B0D12]/90 backdrop-blur-xl p-4">
      <div className="glass-pill rounded-3xl w-full max-w-2xl max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="p-6 pb-4 border-b border-white/10">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white">
                Pick 3 or more artists you love
              </h2>
              <p className="text-sm text-zinc-400 mt-1">
                We&apos;ll shape your Daylist, Daily Mixes, and Discover shelves immediately.
              </p>
            </div>
            {(onSkip || onSignOut) && (
              <div className="flex items-center gap-2 shrink-0">
                {onSignOut && (
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="min-h-[44px] px-3.5 rounded-xl bg-white/[0.06] hover:bg-rose-500/20 text-xs font-medium text-zinc-300 hover:text-rose-200 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign Out
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="relative mt-4">
            <Search className="w-4 h-4 text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search any artist..."
              className="w-full min-h-[46px] pl-11 pr-10 rounded-xl bg-white/[0.06] border border-white/10 text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
            />
            {loading && (
              <Loader2 className="w-4 h-4 text-zinc-300 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {results.map((artist, idx) => {
              const active = isSelected(artist.name);
              const portraitUrl = resolveDisplayArtwork(artist);
              return (
                <button
                  key={`${artist.id}_${idx}`}
                  type="button"
                  onClick={() => toggleArtist(artist)}
                  className={`relative p-3 rounded-2xl border text-center transition-all luma-press ${
                    active
                      ? 'bg-white/14 border-white/40'
                      : 'bg-white/[0.04] border-white/[0.06] hover:bg-white/[0.08]'
                  }`}
                >
                  <div className="relative w-16 h-16 mx-auto">
                    <Artwork
                      src={portraitUrl}
                      alt={artist.name}
                      fallbackInitials={getArtistInitials(artist.name)}
                      loading="eager"
                      className="w-16 h-16 border border-white/12"
                      rounded="rounded-full"
                    />
                    {active && (
                      <span className="absolute inset-0 rounded-full bg-black/55 flex items-center justify-center">
                        <Check className="w-6 h-6 text-white" />
                      </span>
                    )}
                  </div>
                  <div className="mt-2.5 text-xs font-medium text-white truncate">
                    {artist.name}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-5 border-t border-white/10 flex items-center justify-between gap-4">
          <div className="text-xs text-zinc-400 tabular-nums">
            {selected.length} selected {selected.length < 3 ? `(pick ${3 - selected.length} more)` : ''}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {onSkip && (
              <button
                type="button"
                onClick={onSkip}
                className="min-h-[44px] px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 text-sm font-medium transition-colors"
              >
                Skip
              </button>
            )}
            {onClose && initialSelected.length >= 3 && (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl bg-white/10 text-zinc-200 text-sm font-medium hover:bg-white/15"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={selected.length < 3}
              onClick={() => onComplete(selected)}
              className="min-h-[44px] px-6 rounded-xl bg-white text-[#0B0D12] text-sm font-medium hover:bg-zinc-200 disabled:opacity-40 transition-colors"
            >
              Start Listening
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
