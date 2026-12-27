import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bug, Camera, HardDrive, Loader2, LogOut, Sparkles, Trash2 } from 'lucide-react';
import {
  clearAllOfflineTracks,
  clearTempPlaybackCache,
  formatBytes,
  getStorageQuotaInfo,
  type StorageQuotaInfo,
} from '../../lib/indexedDb';
import { ACCENT_COLOR_OPTIONS, DEFAULT_ACCENT_HEX } from '../../lib/social';
import type { AppSettings, ArtistSummary, UserSession } from '../../types/music';
import { PWAInstallButton } from '../PWAInstallButton';

interface SettingsViewProps {
  session: UserSession | null;
  onLogout: () => void;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  avatarUrl?: string;
  accentColor?: string;
  avatarUploading?: boolean;
  onUploadAvatar?: (file: File) => Promise<void>;
  onChangeAccentColor?: (hex: string) => void;
  favoriteArtists: ArtistSummary[];
  onOpenOnboarding: () => void;
  supabaseConfigured: boolean;
  offlineCount?: number;
  onOfflineCleared?: () => void;
  onReportGlitch?: () => void;
}

export function SettingsView({
  session,
  onLogout,
  settings,
  onUpdateSettings,
  avatarUrl = '',
  accentColor = DEFAULT_ACCENT_HEX,
  avatarUploading = false,
  onUploadAvatar,
  onChangeAccentColor,
  favoriteArtists,
  onOpenOnboarding,
  supabaseConfigured,
  offlineCount = 0,
  onOfflineCleared,
  onReportGlitch,
}: SettingsViewProps) {
  const [appVersion, setAppVersion] = useState('1.3.0');
  const [quota, setQuota] = useState<StorageQuotaInfo | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const refreshQuota = useCallback(async () => {
    try {
      const info = await getStorageQuotaInfo();
      setQuota(info);
    } catch {
      // safe noop
    }
  }, []);

  useEffect(() => {
    fetch('/version.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.version) setAppVersion(String(d.version));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    void refreshQuota();
  }, [offlineCount, refreshQuota]);

  const handleClearOffline = async () => {
    setClearingCache(true);
    try {
      await clearAllOfflineTracks();
      onOfflineCleared?.();
      await refreshQuota();
    } catch {
      // safe noop
    } finally {
      setClearingCache(false);
    }
  };

  const handleClearTempCache = async () => {
    setClearingCache(true);
    try {
      await clearTempPlaybackCache();
      await refreshQuota();
    } catch {
      // safe noop
    } finally {
      setClearingCache(false);
    }
  };

  return (
    <div className="space-y-8 pb-10 max-w-3xl">
      <header>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-white">
          Settings
        </h1>
        <p className="text-sm text-zinc-400 mt-1">
          Playback quality, crossfade, privacy, and app preferences.
        </p>
      </header>

      {/* Profile */}
      <section className="glass-subtle rounded-3xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-white">Profile & Taste</h2>
            {session && (
              <p className="text-xs text-zinc-400 mt-0.5">
                Signed in as <span className="text-zinc-200 font-medium">@{session.username}</span>
                {supabaseConfigured ? ' · Synced with Supabase' : ' · Local profile'}
              </p>
            )}
          </div>
          {session && (
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[44px] px-4 rounded-xl bg-white/[0.08] hover:bg-rose-500/20 hover:text-rose-200 text-sm text-zinc-200 inline-flex items-center gap-2 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Log Out
            </button>
          )}
        </div>

        {session && (
          <div className="flex flex-wrap items-center gap-4 pt-4 border-t border-white/[0.08]">
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f && onUploadAvatar) void onUploadAvatar(f);
              }}
            />
            <button
              type="button"
              disabled={avatarUploading || !onUploadAvatar}
              onClick={() => avatarInputRef.current?.click()}
              aria-label="Upload profile photo"
              className="group relative w-16 h-16 rounded-full p-[2.5px] shrink-0 transition-all luma-press"
              style={{
                border: `2.5px solid ${accentColor}`,
                boxShadow: `0 0 16px ${accentColor}66`,
              }}
            >
              <span className="w-full h-full rounded-full bg-[#12151E] flex items-center justify-center text-lg font-display font-semibold text-white overflow-hidden">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={settings.displayName || session.username} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                ) : (
                  (settings.displayName || session.username || 'L').slice(0, 1).toUpperCase()
                )}
              </span>
              <span className="absolute inset-0 rounded-full bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                {avatarUploading ? (
                  <Loader2 className="w-5 h-5 text-white animate-spin" />
                ) : (
                  <Camera className="w-5 h-5 text-white" />
                )}
              </span>
            </button>

            <div className="flex-1 min-w-[180px] space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={avatarUploading || !onUploadAvatar}
                  onClick={() => avatarInputRef.current?.click()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-white/[0.1] hover:bg-white/[0.16] text-xs font-medium text-white inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  {avatarUploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                  {avatarUploading ? 'Uploading...' : 'Change Photo'}
                </button>
                <span className="text-[11px] text-zinc-400">JPEG, PNG or WebP (auto-cropped 256×256)</span>
              </div>
              {onChangeAccentColor && (
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-[11px] text-zinc-400 mr-1">Accent Ring:</span>
                  {ACCENT_COLOR_OPTIONS.map((sw) => {
                    const active = accentColor.toLowerCase() === sw.hex.toLowerCase();
                    return (
                      <button
                        key={sw.id}
                        type="button"
                        onClick={() => onChangeAccentColor(sw.hex)}
                        aria-label={`Use ${sw.label} accent`}
                        aria-pressed={active}
                        className={`w-6 h-6 rounded-full transition-all luma-press ${
                          active ? 'scale-110 opacity-100' : 'opacity-70 hover:opacity-100'
                        }`}
                        style={{
                          backgroundColor: sw.hex,
                          border: active ? '2px solid #ffffff' : '2px solid transparent',
                          boxShadow: active ? `0 0 10px ${sw.hex}` : 'none',
                        }}
                      />
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between pt-4 border-t border-white/[0.08]">
          <div className="flex-1">
            <label htmlFor="luma-display-name" className="text-xs text-zinc-400 block mb-1.5">
              Display name (shown in Jam rooms & greetings)
            </label>
            <input
              id="luma-display-name"
              type="text"
              value={settings.displayName}
              onChange={(e) => onUpdateSettings({ displayName: e.target.value })}
              className="w-full sm:max-w-xs min-h-[44px] px-4 rounded-xl bg-white/[0.06] border border-white/10 text-base text-white focus:outline-none focus:ring-2 focus:ring-white/25"
            />
          </div>
          <button
            type="button"
            onClick={onOpenOnboarding}
            className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/16 text-sm text-white inline-flex items-center gap-2 transition-colors self-start sm:self-end"
          >
            <Sparkles className="w-4 h-4" />
            Edit Artists ({favoriteArtists.length})
          </button>
        </div>
      </section>

      {/* Audio & Streaming */}
      <section className="glass-subtle rounded-3xl p-6 space-y-5">
        <h2 className="font-display text-lg font-semibold text-white">Audio & Playback</h2>
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-white">Crossfade</div>
            <div className="text-xs text-zinc-400 mt-0.5 tabular-nums">
              {settings.crossfadeSeconds === 0 ? 'Off (instant gapless)' : `${settings.crossfadeSeconds}s smooth transition`}
            </div>
          </div>
          <input
            type="range"
            min={0}
            max={8}
            step={1}
            value={settings.crossfadeSeconds}
            onChange={(e) => onUpdateSettings({ crossfadeSeconds: Number(e.target.value) })}
            className="luma-range w-32"
            aria-label="Crossfade duration"
          />
        </div>

        <div className="pt-2 border-t border-white/[0.08] space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-white">Download Quality</div>
              <div className="text-xs text-zinc-400 mt-0.5">
                Bitrate used when saving JioSaavn tracks offline (default 160kbps).
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Download quality">
            {([
              { id: '96kbps', label: '96 kbps', hint: '~2.2 MB/song' },
              { id: '160kbps', label: '160 kbps', hint: '~3.8 MB/song' },
              { id: '320kbps', label: '320 kbps', hint: '~7.5 MB/song' },
            ] as const).map((opt) => {
              const active = (settings.downloadQuality || '160kbps') === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onUpdateSettings({ downloadQuality: opt.id })}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-center transition-colors ${
                    active
                      ? 'bg-white text-[#0B0D12] border-white font-semibold'
                      : 'bg-white/[0.05] hover:bg-white/[0.1] text-zinc-200 border-white/10'
                  }`}
                >
                  <div className="text-xs leading-tight tabular-nums">{opt.label}</div>
                  <div
                    className={`text-[10px] leading-tight mt-0.5 tabular-nums ${
                      active ? 'text-[#0B0D12]/70' : 'text-zinc-400'
                    }`}
                  >
                    {opt.hint}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Offline Storage Quota */}
      <section className="glass-subtle rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-4 h-4 text-zinc-300" />
            <h2 className="font-display text-lg font-semibold text-white">Offline Storage</h2>
          </div>
          {quota && quota.offlinePercentUsed >= 80 && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/15 border border-amber-400/25 text-[11px] font-medium text-amber-200">
              <AlertTriangle className="w-3.5 h-3.5" />
              Cache nearly full ({quota.offlinePercentUsed}%)
            </span>
          )}
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-zinc-300 tabular-nums">
              {quota
                ? `${(quota.offlineBytes / (1024 * 1024)).toFixed(1)} MB / ${(quota.maxOfflineBytes / (1024 * 1024)).toFixed(0)} MB cached locally`
                : 'Checking storage usage...'}
            </span>
            <span className="text-zinc-400 tabular-nums shrink-0">
              {quota
                ? `${quota.offlineCount} ${quota.offlineCount === 1 ? 'track' : 'tracks'}${
                    quota.pinnedCount > 0 ? ` (${quota.pinnedCount} pinned)` : ''
                  }`
                : ''}
            </span>
          </div>

          <div className="h-2 w-full rounded-full bg-white/[0.08] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                quota && quota.offlinePercentUsed >= 80 ? 'bg-amber-400' : 'bg-white/75'
              }`}
              style={{
                width: `${Math.max(
                  quota && quota.offlineBytes > 0 ? 2 : 0,
                  quota?.offlinePercentUsed ?? 0
                )}%`,
              }}
            />
          </div>

          {quota && quota.quotaBytes > 0 && (
            <p className="text-[11px] text-zinc-500 tabular-nums">
              Total browser storage: {formatBytes(quota.usageBytes)} used of ~{formatBytes(quota.quotaBytes)}
            </p>
          )}

          {quota && quota.offlinePercentUsed >= 80 && (
            <p className="text-xs text-amber-200/90">
              Oldest unpinned cached tracks are auto-evicted past 500 MB to keep storage light.
            </p>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
          <div className="text-xs text-zinc-400 tabular-nums">
            {quota
              ? `Temp playback cache: ${(quota.tempCacheBytes / (1024 * 1024)).toFixed(1)} MB (${quota.tempCacheCount}/${quota.maxTempCacheTracks} tracks, max ${(quota.maxTempCacheBytes / (1024 * 1024)).toFixed(0)} MB)`
              : 'Temp playback cache: —'}
          </div>
          <button
            type="button"
            disabled={clearingCache || !quota || quota.tempCacheCount === 0}
            onClick={() => void handleClearTempCache()}
            className="min-h-[44px] px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-xs font-medium text-zinc-300 inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
          >
            Clear Temp Cache
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
          <p className="text-xs text-zinc-500">
            Clears explicit offline downloads locally. Your synced offline list in Supabase stays intact until you remove a download.
          </p>
          <button
            type="button"
            disabled={clearingCache || !quota || quota.offlineCount === 0}
            onClick={() => void handleClearOffline()}
            className="min-h-[44px] px-4 rounded-xl bg-white/[0.08] hover:bg-rose-500/20 hover:text-rose-200 disabled:opacity-40 text-xs font-medium text-zinc-200 inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {clearingCache ? 'Clearing...' : 'Clear Offline Cache'}
          </button>
        </div>
      </section>

      {/* Privacy & Social */}
      <section className="glass-subtle rounded-3xl p-6 space-y-5">
        <h2 className="font-display text-lg font-semibold text-white">Privacy & Social</h2>

        <ToggleRow
          label="Private Session"
          description="Hide your current song from accepted friends' live activity feed."
          checked={settings.privateSession}
          onChange={(val) => onUpdateSettings({ privateSession: val })}
        />
      </section>

      {/* Keyboard Shortcuts & Install */}
      <section className="glass-subtle rounded-3xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-display text-lg font-semibold text-white">Shortcuts & App</h2>
          <PWAInstallButton compact />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
          {[
            ['Space', 'Play / Pause'],
            ['Left / Right', 'Seek ±10s'],
            ['Up / Down', 'Volume'],
            ['M', 'Mute toggle'],
            ['N', 'Next track'],
            ['P', 'Previous track'],
          ].map(([key, label]) => (
            <div key={key} className="flex items-center justify-between gap-2 py-2 px-3 rounded-xl bg-white/[0.04]">
              <span className="text-zinc-400">{label}</span>
              <span className="font-mono text-zinc-200">{key}</span>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.08]">
          <span className="text-xs text-zinc-500 tabular-nums">
            Luma · Version {appVersion}
          </span>
          {onReportGlitch && (
            <button
              type="button"
              onClick={onReportGlitch}
              className="min-h-[44px] px-3.5 rounded-xl bg-white/[0.06] hover:bg-amber-500/15 text-xs font-medium text-zinc-300 hover:text-amber-200 inline-flex items-center gap-1.5 transition-colors"
            >
              <Bug className="w-3.5 h-3.5" />
              Report Glitch
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <div className="text-sm font-medium text-white">{label}</div>
        <div className="text-xs text-zinc-400 mt-0.5">{description}</div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative w-12 h-7 rounded-full shrink-0 transition-colors ${
          checked ? 'bg-white' : 'bg-white/15'
        }`}
      >
        <span
          className={`absolute top-1 left-1 w-5 h-5 rounded-full transition-transform ${
            checked ? 'translate-x-5 bg-[#0B0D12]' : 'translate-x-0 bg-zinc-300'
          }`}
        />
      </button>
    </div>
  );
}
