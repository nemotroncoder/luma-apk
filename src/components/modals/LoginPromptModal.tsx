import { useEffect } from 'react';
import { X } from 'lucide-react';

interface LoginPromptModalProps {
  open: boolean;
  message?: string;
  onClose: () => void;
  onLogin: () => void;
  onSignUp: () => void;
}

export function LoginPromptModal({
  open,
  message,
  onClose,
  onLogin,
  onSignUp,
}: LoginPromptModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#0B0D12]/70 backdrop-blur-xl"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[380px] glass-pill rounded-[28px] p-6 sm:p-7 text-center shadow-[0_30px_90px_rgba(0,0,0,0.65)] animate-modal-in border border-white/12"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-3.5 right-3.5 min-w-[40px] min-h-[40px] rounded-full hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center luma-press"
        >
          <X className="w-5 h-5" />
        </button>

        <img
          src="/luma-logo.png"
          alt="Luma"
          className="w-16 h-16 bg-transparent object-contain mx-auto mb-4 drop-shadow-[0_8px_24px_rgba(16,240,140,0.2)]"
        />
        <h2 className="font-display text-2xl font-semibold tracking-tight text-white">
          Log in / Sign up to continue
        </h2>
        <p className="text-sm text-zinc-400 mt-2 leading-relaxed">
          {message || 'Create a free Luma account in seconds to stream songs, save playlists, and jam with friends.'}
        </p>

        <div className="mt-6 space-y-2.5">
          <button
            type="button"
            onClick={onSignUp}
            className="w-full min-h-[46px] rounded-full bg-white text-[#0B0D12] text-sm font-semibold hover:bg-zinc-200 luma-press"
          >
            Sign up free
          </button>
          <button
            type="button"
            onClick={onLogin}
            className="w-full min-h-[46px] rounded-full bg-white/[0.08] border border-white/15 text-white text-sm font-semibold hover:bg-white/[0.14] luma-press"
          >
            Log in
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mt-4 text-xs text-zinc-400 hover:text-white transition-colors"
        >
          Not now — keep browsing
        </button>
      </div>
    </div>
  );
}
