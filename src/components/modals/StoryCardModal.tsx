import { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import type { AmbientPalette } from '../../lib/colorExtract';
import type { Track } from '../../types/music';

interface StoryCardModalProps {
  open: boolean;
  track: Track | null;
  lyricLine: string;
  palette: AmbientPalette;
  onClose: () => void;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length === maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function StoryCardModal({ open, track, lyricLine, palette, onClose }: StoryCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [quote, setQuote] = useState(lyricLine);
  const [dataUrl, setDataUrl] = useState('');

  useEffect(() => {
    setQuote(lyricLine);
  }, [lyricLine, open]);

  useEffect(() => {
    if (!open || !track || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 1080;
    const H = 1920;
    canvas.width = W;
    canvas.height = H;

    const drawCard = (img?: HTMLImageElement) => {
      // Base gradient
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, palette[0]);
      bg.addColorStop(0.5, '#0B0D12');
      bg.addColorStop(1, palette[2]);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Soft ambient circles
      const g1 = ctx.createRadialGradient(220, 380, 40, 220, 380, 720);
      g1.addColorStop(0, `${palette[0]}cc`);
      g1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, W, H);

      const g2 = ctx.createRadialGradient(880, 1480, 40, 880, 1480, 720);
      g2.addColorStop(0, `${palette[1]}bb`);
      g2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, W, H);

      // Frosted glass card frame
      const cardX = 96;
      const cardY = 260;
      const cardW = W - 192;
      const cardH = 1360;
      roundRect(ctx, cardX, cardY, cardW, cardH, 64);
      ctx.fillStyle = 'rgba(18, 21, 30, 0.58)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.stroke();

      // Album artwork
      const artSize = 620;
      const artX = (W - artSize) / 2;
      const artY = 360;
      ctx.save();
      roundRect(ctx, artX, artY, artSize, artSize, 44);
      ctx.clip();
      if (img) {
        ctx.drawImage(img, artX, artY, artSize, artSize);
      } else {
        ctx.fillStyle = '#181c26';
        ctx.fillRect(artX, artY, artSize, artSize);
      }
      ctx.restore();

      ctx.save();
      roundRect(ctx, artX, artY, artSize, artSize, 44);
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.stroke();
      ctx.restore();

      // Lyric quote
      const displayQuote = quote.trim();
      if (displayQuote) {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '600 54px Outfit, sans-serif';
        ctx.textAlign = 'center';
        const lines = wrapText(ctx, `\u201C${displayQuote}\u201D`, cardW - 140, 4);
        let y = 1090;
        for (const l of lines) {
          ctx.fillText(l, W / 2, y);
          y += 74;
        }
      }

      // Track Title & Artist
      ctx.textAlign = 'center';
      ctx.fillStyle = '#F5F3EE';
      ctx.font = '700 48px Outfit, sans-serif';
      const titleLine = wrapText(ctx, track.title, cardW - 140, 1)[0] || track.title;
      ctx.fillText(titleLine, W / 2, displayQuote ? 1460 : 1140);

      ctx.fillStyle = 'rgba(244,244,245,0.68)';
      ctx.font = '400 34px DM Sans, sans-serif';
      const artistLine = wrapText(ctx, track.artist, cardW - 140, 1)[0] || track.artist;
      ctx.fillText(artistLine, W / 2, displayQuote ? 1525 : 1205);

      // Subtle watermark
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = '500 30px Outfit, sans-serif';
      ctx.fillText('Luma', W / 2, 1740);

      try {
        setDataUrl(canvas.toDataURL('image/png'));
      } catch {
        setDataUrl('');
      }
    };

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => drawCard(img);
    img.onerror = () => drawCard();
    img.src = track.artwork;
  }, [open, track, quote, palette]);

  if (!open || !track) return null;

  const handleDownload = () => {
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${track.title.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_story.png`;
    a.click();
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
      <div className="glass-pill rounded-3xl w-full max-w-md max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h3 className="font-display text-lg font-semibold text-white">Share Story Card</h3>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-full hover:bg-white/10 text-zinc-400 flex items-center justify-center"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          <div className="aspect-[9/16] max-h-[380px] mx-auto rounded-2xl overflow-hidden border border-white/10 bg-[#0B0D12]">
            <canvas ref={canvasRef} className="w-full h-full object-contain" />
          </div>

          <div>
            <label htmlFor="story-lyric-input" className="text-xs text-zinc-400 block mb-1.5">
              Featured lyric line (optional)
            </label>
            <input
              id="story-lyric-input"
              type="text"
              value={quote}
              onChange={(e) => setQuote(e.target.value)}
              placeholder="Paste a favorite line from the song..."
              className="w-full min-h-[44px] px-4 rounded-xl bg-white/[0.06] border border-white/10 text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
            />
          </div>
        </div>

        <div className="p-4 border-t border-white/10 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[44px] rounded-xl bg-white/10 text-zinc-200 text-sm font-medium hover:bg-white/15"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={!dataUrl}
            className="flex-1 min-h-[44px] rounded-xl bg-white text-[#0B0D12] text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-zinc-200 disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            Save PNG
          </button>
        </div>
      </div>
    </div>
  );
}
