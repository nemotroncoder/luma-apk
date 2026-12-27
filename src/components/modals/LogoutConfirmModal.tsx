import { LogOut, X } from 'lucide-react';

interface LogoutConfirmModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function LogoutConfirmModal({ open, onCancel, onConfirm }: LogoutConfirmModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="logout-confirm-title"
      className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-view-in"
      onClick={onCancel}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm glass-pill rounded-3xl p-6 shadow-2xl border border-white/12 animate-modal-in space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-rose-500/15 border border-rose-400/25 flex items-center justify-center shrink-0">
              <LogOut className="w-5 h-5 text-rose-300" />
            </div>
            <div>
              <h2 id="logout-confirm-title" className="font-display text-lg font-semibold text-white">
                Log out of Luma?
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Are you sure you want to log out?
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel logout"
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-zinc-400 leading-relaxed">
          Your playlists, liked songs, and taste profile stay safely synced in your account when you sign back in.
        </p>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-sm font-medium text-zinc-200 transition-colors luma-press"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[44px] px-5 rounded-xl bg-rose-500 hover:bg-rose-400 text-sm font-semibold text-white transition-colors luma-press inline-flex items-center gap-1.5"
          >
            <LogOut className="w-4 h-4" />
            Log Out
          </button>
        </div>
      </div>
    </div>
  );
}
