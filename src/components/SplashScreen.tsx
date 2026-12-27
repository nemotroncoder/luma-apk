import { useEffect, useRef, useState } from 'react';
import { ChristmasLogoCap } from './ChristmasLogoCap';

const MIN_SPLASH_MS = 450;
const MAX_SPLASH_MS = 800;
const FADE_DURATION_MS = 280;

interface SplashScreenProps {
  ready: boolean;
}

/**
 * Lightweight, GPU-composited boot splash screen.
 * Appears instantly on frame 1 with an inline circular Luma emblem fallback underneath the preloaded logo,
 * animates cleanly (opacity 0->1, scale 0.88->1 over 500ms ease-out), and dismisses in <=800ms.
 */
export function SplashScreen({ ready }: SplashScreenProps) {
  const [minElapsed, setMinElapsed] = useState(false);
  const [maxElapsed, setMaxElapsed] = useState(false);
  const [logoLoaded, setLogoLoaded] = useState(false);
  const [hidden, setHidden] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setLogoLoaded(true);
    }
    const minTimer = window.setTimeout(() => setMinElapsed(true), MIN_SPLASH_MS);
    const maxTimer = window.setTimeout(() => setMaxElapsed(true), MAX_SPLASH_MS);
    return () => {
      clearTimeout(minTimer);
      clearTimeout(maxTimer);
    };
  }, []);

  const canDismiss = (ready && minElapsed) || maxElapsed;

  useEffect(() => {
    if (!canDismiss) return;
    const t = window.setTimeout(() => setHidden(true), FADE_DURATION_MS);
    return () => clearTimeout(t);
  }, [canDismiss]);

  if (hidden) return null;

  return (
    <div
      aria-hidden={canDismiss}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#0b0d10] ${
        canDismiss ? 'pointer-events-none' : 'pointer-events-auto'
      }`}
      style={{
        opacity: canDismiss ? 0 : 1,
        transform: canDismiss ? 'scale(1.02)' : 'scale(1)',
        transition: `opacity ${FADE_DURATION_MS}ms ease-out, transform ${FADE_DURATION_MS}ms ease-out`,
        willChange: 'opacity, transform',
      }}
    >
      <div className="relative flex flex-col items-center gap-4 overflow-visible animate-splash-logo-in">
        <div
          className="absolute -inset-12 rounded-full pointer-events-none opacity-80"
          style={{
            background:
              'radial-gradient(circle, rgba(16, 240, 140, 0.34) 0%, rgba(0, 210, 255, 0.22) 44%, transparent 72%)',
          }}
        />
        <div className="relative w-20 h-20 overflow-visible shrink-0 flex items-center justify-center">
          {/* Instant inline SVG ring visible on frame 1 while /luma-logo.png paints */}
          <svg
            viewBox="0 0 80 80"
            fill="none"
            aria-hidden="true"
            className={`absolute inset-0 w-20 h-20 overflow-visible transition-opacity duration-200 ${
              logoLoaded ? 'opacity-0' : 'opacity-100'
            }`}
          >
            <defs>
              <linearGradient id="splashLumaGrad" x1="8" y1="8" x2="72" y2="72" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#10F08C" />
                <stop offset="52%" stopColor="#00D2FF" />
                <stop offset="100%" stopColor="#C8F020" />
              </linearGradient>
            </defs>
            <circle cx="40" cy="40" r="34" stroke="url(#splashLumaGrad)" strokeWidth="5.5" />
            <circle cx="40" cy="40" r="23" stroke="url(#splashLumaGrad)" strokeWidth="3.5" strokeOpacity="0.72" />
            <path
              d="M34 26L48 26C52 26 52 54 38 54L30 54"
              stroke="url(#splashLumaGrad)"
              strokeWidth="5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <img
            ref={imgRef}
            src="/luma-logo.png"
            alt="Luma"
            width={80}
            height={80}
            loading="eager"
            decoding="sync"
            onLoad={() => setLogoLoaded(true)}
            className={`relative w-20 h-20 bg-transparent object-contain drop-shadow-[0_12px_28px_rgba(16,240,140,0.3)] transition-opacity duration-200 ${
              logoLoaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
          <ChristmasLogoCap className="w-10 h-7 -top-4 -right-2.5 rotate-[16deg] absolute z-10" />
        </div>
        <span className="relative font-display text-sm font-semibold tracking-[0.28em] text-zinc-200 uppercase">
          LUMA
        </span>
      </div>
    </div>
  );
}
