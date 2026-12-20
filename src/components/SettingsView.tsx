import { useState, type FormEvent } from 'react';
import { ShieldCheck, Trash2 } from 'lucide-react';
import type { ThemeMode, UserProfile } from '../types/vault.ts';
import { authFetch, logOut } from '../lib/firebase.ts';
import { formatBytes, formatShortDate } from '../lib/format.ts';

interface SettingsViewProps {
  profile: UserProfile;
  onProfileUpdated: (profile: UserProfile) => void;
  onThemeChange: (mode: ThemeMode) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string) => void;
}

export function SettingsView({
  profile,
  onProfileUpdated,
  onThemeChange,
  onNotify,
}: SettingsViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [notificationsEnabled, setNotificationsEnabled] = useState(profile.notificationsEnabled);
  const [emailAlertsEnabled, setEmailAlertsEnabled] = useState(profile.emailAlertsEnabled);
  const [aiConsentGranted, setAiConsentGranted] = useState(profile.aiConsentGranted);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await authFetch('/api/settings/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: displayName.trim() || profile.email,
          notificationsEnabled,
          emailAlertsEnabled,
          aiConsentGranted,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save settings.');
      onProfileUpdated(data.user);
      onNotify('success', 'Account settings saved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      const res = await authFetch('/api/settings/account', { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete account data.');
      await logOut();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to delete account.');
      setDeleting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-[#64748B] dark:text-[#94A3B8] mt-0.5">
          Manage your profile, theme, privacy consent, notifications, and storage preferences.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Profile */}
        <section className="p-6 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-4">
          <h2 className="font-display text-base font-semibold">Profile</h2>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="set-name" className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                Display name
              </label>
              <input
                id="set-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-[#F8FAFC] dark:bg-[#0D131F] text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="set-email" className="block text-xs font-medium text-[#334155] dark:text-[#CBD5E1]">
                Account email
              </label>
              <input
                id="set-email"
                type="email"
                disabled
                value={profile.email}
                className="w-full px-3.5 py-2 rounded-lg border border-[#E5E8EE] dark:border-[#1F2937] bg-[#F1F5F9] dark:bg-[#0B0F17] text-sm text-[#64748B]"
              />
            </div>
          </div>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8] font-mono tabular-nums">
            Member since {formatShortDate(profile.createdAt)} · Quota {formatBytes(profile.storageQuotaBytes)}
          </p>
        </section>

        {/* Theme */}
        <section className="p-6 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-4">
          <h2 className="font-display text-base font-semibold">Appearance</h2>
          <div className="inline-flex p-1 rounded-lg bg-[#F1F5F9] dark:bg-[#0D131F] border border-[#E5E8EE] dark:border-[#1F2937]">
            {(['light', 'dark', 'system'] as ThemeMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onThemeChange(mode)}
                className={`px-4 py-1.5 rounded-md text-xs font-medium capitalize transition-colors ${
                  profile.theme === mode
                    ? 'bg-white dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9] shadow-sm'
                    : 'text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </section>

        {/* Privacy, AI & Notifications */}
        <section className="p-6 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-4">
          <h2 className="font-display text-base font-semibold">Privacy, AI & notifications</h2>
          <div className="divide-y divide-[#E5E8EE] dark:divide-[#1F2937]">
            <label className="py-3 flex items-start justify-between gap-4 cursor-pointer">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">AI processing consent</p>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Allow server-side AI to summarize documents, answer questions, and power semantic search. Client-encrypted files are never processed by AI.
                </p>
              </div>
              <input
                type="checkbox"
                checked={aiConsentGranted}
                onChange={(e) => setAiConsentGranted(e.target.checked)}
                className="mt-1 rounded border-[#CBD5E1] text-[#2B50EC] focus:ring-[#2B50EC]"
              />
            </label>
            <label className="py-3 flex items-start justify-between gap-4 cursor-pointer">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">In-app notifications</p>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Receive alerts for uploads, share link activity, deletions, and storage quota thresholds.
                </p>
              </div>
              <input
                type="checkbox"
                checked={notificationsEnabled}
                onChange={(e) => setNotificationsEnabled(e.target.checked)}
                className="mt-1 rounded border-[#CBD5E1] text-[#2B50EC] focus:ring-[#2B50EC]"
              />
            </label>
            <label className="py-3 flex items-start justify-between gap-4 cursor-pointer">
              <div className="space-y-0.5">
                <p className="text-sm font-medium">Security alerts</p>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Track failed password attempts and shared link access events in your account feed.
                </p>
              </div>
              <input
                type="checkbox"
                checked={emailAlertsEnabled}
                onChange={(e) => setEmailAlertsEnabled(e.target.checked)}
                className="mt-1 rounded border-[#CBD5E1] text-[#2B50EC] focus:ring-[#2B50EC]"
              />
            </label>
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-xs font-medium disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save changes'}
            </button>
          </div>
        </section>
      </form>

      {/* Encryption Status */}
      <section className="p-6 rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <ShieldCheck className="w-4 h-4 text-[#2B50EC] dark:text-[#5B7CFA]" aria-hidden="true" />
          <span>Encryption & integrity architecture</span>
        </div>
        <p className="text-xs leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
          Every uploaded file is verified with a SHA-256 integrity checksum. Files uploaded with the &ldquo;Encrypt in browser&rdquo; option use true client-side Web Crypto AES-256-GCM encryption (PBKDF2-SHA256, 210,000 iterations) where your passphrase never leaves your device.
          {profile.serverEncryptionEnabled
            ? ' Server-managed envelope encryption (AES-256-GCM) is also active for standard uploads.'
            : ' For standard uploads, configure VAULT_MASTER_KEY in your deployment secrets to enable server-managed AES-256-GCM encryption at rest.'}
        </p>
      </section>

      {/* Danger Zone */}
      <section className="p-6 rounded-xl bg-white dark:bg-[#111827] border border-[#FECACA] dark:border-[#7F1D1D] space-y-3">
        <h2 className="font-display text-base font-semibold text-[#991B1B] dark:text-[#FCA5A5]">
          Delete vault data
        </h2>
        <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
          Permanently remove your CLOUDVAULT SM profile, folders, stored files, version history, shares, and AI chat logs from PostgreSQL.
        </p>
        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#FECACA] dark:border-[#7F1D1D] text-xs font-medium text-[#DC2626] hover:bg-[#FEE2E2] dark:hover:bg-[#451A1A]"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Delete my account data</span>
          </button>
        ) : (
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDeleteAccount()}
              className="px-4 py-2 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-medium disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : 'Confirm permanent deletion'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="px-3 py-2 text-xs text-[#64748B]"
            >
              Cancel
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
