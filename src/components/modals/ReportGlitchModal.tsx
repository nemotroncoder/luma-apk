import { useEffect, useState } from 'react';
import { Bug, CheckCircle2, Loader2, X } from 'lucide-react';
import { getSupabase, isSupabaseConfigured } from '../../lib/supabase';

interface ReportGlitchModalProps {
  open: boolean;
  onClose: () => void;
  username?: string | null;
  userId?: string | null;
  currentRoute?: string;
}

const LOCAL_REPORTS_KEY = 'luma_bug_reports_local_v1';

export function ReportGlitchModal({
  open,
  onClose,
  username,
  userId,
  currentRoute = '/',
}: ReportGlitchModalProps) {
  const [summary, setSummary] = useState('');
  const [details, setDetails] = useState('');
  const [appVersion, setAppVersion] = useState('unknown');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSubmitted(false);
    fetch('/version.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.version) setAppVersion(String(d.version));
      })
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSummary = summary.trim();
    const cleanDetails = details.trim();
    if (!cleanSummary) {
      setError('Please describe the glitch briefly.');
      return;
    }
    setSubmitting(true);
    setError(null);

    const deviceInfo = {
      route: currentRoute || (typeof window !== 'undefined' ? window.location.pathname : '/'),
      viewport:
        typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown',
      platform: typeof navigator !== 'undefined' ? navigator.platform : 'unknown',
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 220) : 'unknown',
      version: appVersion,
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    };

    const payload = {
      user_id: userId || null,
      username: username || 'guest',
      summary: cleanSummary.slice(0, 160),
      details: cleanDetails.slice(0, 1200),
      route: deviceInfo.route,
      device_info: deviceInfo,
      status: 'open',
      created_at: new Date().toISOString(),
    };

    try {
      let savedRemote = false;
      const sb = getSupabase();
      if (isSupabaseConfigured && sb) {
        const { error: dbErr } = await sb.from('bug_reports').insert(payload);
        if (!dbErr) {
          savedRemote = true;
        } else {
          console.warn('[ReportGlitch] public.bug_reports insert failed:', dbErr.message);
        }
      }

      if (!savedRemote) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          try {
            const prev = JSON.parse(localStorage.getItem(LOCAL_REPORTS_KEY) || '[]');
            const next = [{ id: `local_${Date.now()}`, ...payload }, ...(Array.isArray(prev) ? prev : [])].slice(0, 40);
            localStorage.setItem(LOCAL_REPORTS_KEY, JSON.stringify(next));
          } catch {
            // ignore quota
          }
        } else {
          setError('Could not save report to server. Please try again shortly.');
          setSubmitting(false);
          return;
        }
      }

      setSubmitted(true);
      setSummary('');
      setDetails('');
      window.setTimeout(() => onClose(), 1100);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send report. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-glitch-title"
      className="fixed inset-0 z-[85] flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-view-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md glass-pill rounded-3xl p-6 shadow-2xl border border-white/12 animate-modal-in space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-400/25 flex items-center justify-center shrink-0">
              <Bug className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <h2 id="report-glitch-title" className="font-display text-lg font-semibold text-white">
                Report a Glitch
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Includes your screen size, route, and app version ({appVersion}).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {submitted ? (
          <div className="py-8 flex flex-col items-center gap-2 text-center">
            <CheckCircle2 className="w-9 h-9 text-emerald-400" />
            <p className="text-sm font-medium text-white">Report sent — thank you!</p>
            <p className="text-xs text-zinc-400">We&apos;ll inspect it from the Admin Inbox.</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label htmlFor="glitch-summary" className="block text-xs text-zinc-400 mb-1.5">
                What happened?
              </label>
              <input
                id="glitch-summary"
                type="text"
                maxLength={160}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="e.g., Cover art didn't load on Daily Mix"
                className="w-full min-h-[46px] px-4 rounded-xl bg-white/[0.06] border border-white/12 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25"
              />
            </div>

            <div>
              <label htmlFor="glitch-details" className="block text-xs text-zinc-400 mb-1.5">
                Extra details (optional)
              </label>
              <textarea
                id="glitch-details"
                rows={3}
                maxLength={1200}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Steps to reproduce or song title..."
                className="w-full px-4 py-3 rounded-xl bg-white/[0.06] border border-white/12 text-base text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-white/25 resize-none"
              />
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-400/25 text-xs text-rose-200">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-sm font-medium text-zinc-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] px-5 rounded-xl bg-white text-[#0B0D12] text-sm font-semibold hover:bg-zinc-200 disabled:opacity-50 inline-flex items-center gap-1.5 luma-press"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Send Report
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
