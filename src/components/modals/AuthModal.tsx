import { useEffect, useState } from 'react';
import { ArrowRight, Loader2, Lock, User, X } from 'lucide-react';
import { loginUser, signUpUser } from '../../lib/auth';
import type { LumaUserProfileData, UserSession } from '../../types/music';

interface AuthModalProps {
  open: boolean;
  initialMode?: 'login' | 'signup';
  supabaseConfigured: boolean;
  onClose?: () => void;
  onAuthSuccess: (session: UserSession, profile: LumaUserProfileData, isSignUp: boolean) => void;
}

export function AuthModal({
  open,
  initialMode = 'login',
  supabaseConfigured,
  onClose,
  onAuthSuccess,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError(null);
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (!open || !onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const switchMode = (next: 'login' | 'signup') => {
    setMode(next);
    setError(null);
  };

  const handleUsernameChange = (raw: string) => {
    const cleaned = raw.replace(/\s+/g, '').toLowerCase().replace(/[^a-z0-9_]/g, '');
    setUsername(cleaned);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res =
        mode === 'login'
          ? await loginUser({ username, password })
          : await signUpUser({ username, password });
      onAuthSuccess(res.session, res.profile, mode === 'signup');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-[#0B0D12]/65 backdrop-blur-2xl"
      onClick={() => onClose?.()}
    >
      <div
        className="relative w-full max-w-[400px] glass-pill rounded-[28px] p-6 sm:p-8 shadow-[0_30px_90px_rgba(0,0,0,0.65)] animate-modal-in"
        onClick={(e) => e.stopPropagation()}
      >
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute top-4 right-4 min-w-[40px] min-h-[40px] rounded-full hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center luma-press"
          >
            <X className="w-5 h-5" />
          </button>
        )}

        {/* Brand mark */}
        <div className="flex flex-col items-center text-center mb-6">
          <img
            src="/luma-logo.png"
            alt="Luma"
            className="w-14 h-14 bg-transparent object-contain mb-3 drop-shadow-[0_8px_24px_rgba(16,240,140,0.2)]"
          />
          <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
            Luma
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            {mode === 'login'
              ? 'Sign in with your username to sync your library.'
              : 'Pick a username and password to start listening.'}
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 p-1 rounded-2xl bg-white/[0.06] border border-white/[0.08] mb-5">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`min-h-[40px] rounded-xl text-sm font-medium transition-colors ${
              mode === 'login'
                ? 'bg-white text-[#0B0D12] shadow-sm'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => switchMode('signup')}
            className={`min-h-[40px] rounded-xl text-sm font-medium transition-colors ${
              mode === 'signup'
                ? 'bg-white text-[#0B0D12] shadow-sm'
                : 'text-zinc-300 hover:text-white'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label htmlFor="auth-username" className="text-xs text-zinc-400 block mb-1.5">
              Username
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="auth-username"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
                minLength={3}
                maxLength={24}
                value={username}
                onChange={(e) => handleUsernameChange(e.target.value)}
                placeholder="e.g. aarav_v"
                className="w-full min-h-[46px] pl-10 pr-4 rounded-xl bg-white/[0.06] border border-white/10 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
              />
            </div>
            <p className="text-[11px] text-zinc-500 mt-1">
              Lowercase letters, numbers, and underscores only.
            </p>
          </div>

          <div>
            <label htmlFor="auth-password" className="text-xs text-zinc-400 block mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="auth-password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'login' ? 'Enter password' : 'At least 6 characters'}
                className="w-full min-h-[46px] pl-10 pr-4 rounded-xl bg-white/[0.06] border border-white/10 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
              />
            </div>
          </div>

          {error && (
            <p className="text-xs text-rose-300 bg-rose-500/12 border border-rose-400/20 rounded-xl px-3.5 py-2.5">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || !supabaseConfigured}
            className="w-full min-h-[48px] mt-1 rounded-xl bg-white text-[#0B0D12] text-sm font-semibold hover:bg-zinc-200 disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {mode === 'login' ? 'Signing in...' : 'Creating account...'}
              </>
            ) : (
              <>
                {mode === 'login' ? 'Sign In' : 'Create Account'}
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <p className="text-[11px] text-center text-zinc-500 mt-5">
          {supabaseConfigured
            ? 'Synced across devices with Supabase · Scoped per account'
            : 'Supabase is not configured in this environment'}
        </p>
      </div>
    </div>
  );
}
