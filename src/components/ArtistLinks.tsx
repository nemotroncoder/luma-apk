import { Fragment } from 'react';

export interface ArtistToken {
  name: string;
  /** Plain non-clickable separator immediately following this artist name */
  separator: string;
}

/**
 * Splits a multi-artist credit string cleanly on `,`, `&`, `feat.`, `ft.`, `featuring`,
 * or standalone ` x ` / ` × ` while preserving hyphenated or multi-word names
 * such as "Garvit-Priyansh", "Garvit–Priyansh", "A. R. Rahman", or "Twenty One Pilots".
 */
export function splitArtistNames(raw: string): ArtistToken[] {
  const input = (raw || '').trim();
  if (!input) return [];

  const pattern = /(\s*,\s*|\s*&\s*|\s+(?:feat\.?|ft\.?|featuring)\s+|\s+[x×]\s+)/gi;
  const parts = input.split(pattern);
  const tokens: ArtistToken[] = [];

  for (let i = 0; i < parts.length; i += 2) {
    const name = (parts[i] || '').trim();
    const rawSep = parts[i + 1] ?? '';
    if (!name) continue;
    // Normalize bare comma spacing to clean ", " while preserving other separators nicely
    const separator = rawSep
      ? rawSep.trim() === ','
        ? ', '
        : rawSep
      : '';
    tokens.push({ name, separator });
  }

  return tokens;
}

interface ArtistLinksProps {
  artists: string;
  primaryArtistId?: string;
  onArtistClick?: (artistName: string, artistId?: string) => void;
  className?: string;
  linkClassName?: string;
  separatorClassName?: string;
}

export function ArtistLinks({
  artists,
  primaryArtistId,
  onArtistClick,
  className = '',
  linkClassName = 'hover:text-zinc-100 hover:underline cursor-pointer transition-colors',
  separatorClassName = '',
}: ArtistLinksProps) {
  const tokens = splitArtistNames(artists);
  if (tokens.length === 0) return null;

  return (
    <span className={className}>
      {tokens.map((tok, idx) => (
        <Fragment key={`${tok.name}_${idx}`}>
          {onArtistClick ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onArtistClick(tok.name, idx === 0 ? primaryArtistId : undefined);
              }}
              className={`inline p-0 m-0 bg-transparent border-0 text-left font-inherit align-baseline ${linkClassName}`}
            >
              {tok.name}
            </button>
          ) : (
            <span>{tok.name}</span>
          )}
          {tok.separator && idx < tokens.length - 1 && (
            <span className={`pointer-events-none select-none no-underline ${separatorClassName}`}>
              {tok.separator}
            </span>
          )}
        </Fragment>
      ))}
    </span>
  );
}
