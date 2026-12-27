import { memo, useEffect, useRef, useState } from 'react';
import { Disc3 } from 'lucide-react';
import { DEFAULT_ALBUM_ART, getSizedArtworkUrl, getTrackArtwork } from '../lib/constants';

interface ArtworkProps {
  src?: string;
  item?: Parameters<typeof getTrackArtwork>[0];
  alt: string;
  className?: string;
  rounded?: string;
  fallbackInitials?: string;
  loading?: 'lazy' | 'eager';
  artworkSize?: number;
}

export const Artwork = memo(function Artwork({
  src,
  item,
  alt,
  className = 'w-12 h-12',
  rounded = 'rounded-xl',
  fallbackInitials,
  loading = 'lazy',
  artworkSize,
}: ArtworkProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  // 0 = sized primary, 1 = untouched original fallback retry, 2 = exhausted (show placeholder/monogram)
  const [attempt, setAttempt] = useState<0 | 1 | 2>(0);
  const [loaded, setLoaded] = useState(false);

  const normalizedFromItem = item ? getTrackArtwork(item) : '';
  const rawSrc =
    src && src.trim() && src !== DEFAULT_ALBUM_ART
      ? src.trim()
      : normalizedFromItem;
  const sizedSrc = rawSrc && artworkSize ? getSizedArtworkUrl(rawSrc, artworkSize) : rawSrc;

  useEffect(() => {
    setAttempt(0);
    const el = imgRef.current;
    setLoaded(Boolean(el && el.complete && el.naturalWidth > 0));
  }, [rawSrc, sizedSrc]);

  const hasValidUrl = Boolean(rawSrc);
  const showMonogram = Boolean(fallbackInitials) && (!hasValidUrl || attempt === 2);
  const activeSrc = !hasValidUrl
    ? DEFAULT_ALBUM_ART
    : attempt === 0
      ? sizedSrc
      : attempt === 1
        ? rawSrc
        : DEFAULT_ALBUM_ART;

  return (
    <div className={`relative overflow-hidden shrink-0 bg-[#12151E] ${rounded} ${className}`}>
      {showMonogram ? (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-white/[0.14] via-white/[0.08] to-white/[0.03] border border-white/10 text-white/90 font-display font-semibold tracking-wide text-xl sm:text-2xl select-none">
          {fallbackInitials}
        </div>
      ) : attempt === 2 && !DEFAULT_ALBUM_ART ? (
        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-white/10 to-white/5 text-zinc-400">
          <Disc3 className="w-1/2 h-1/2" />
        </div>
      ) : (
        <img
          key={`${activeSrc}-${attempt}`}
          ref={imgRef}
          src={activeSrc}
          alt={alt}
          loading={loading}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => {
            if (!hasValidUrl || activeSrc === DEFAULT_ALBUM_ART) {
              setAttempt(2);
              return;
            }
            if (attempt === 0) {
              // Retry once with untouched original URL before falling back to vinyl/monogram
              setAttempt(1);
            } else {
              setAttempt(2);
            }
          }}
          className={`w-full h-full object-cover transition-opacity duration-200 ${
            loaded || activeSrc === DEFAULT_ALBUM_ART ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
    </div>
  );
});
