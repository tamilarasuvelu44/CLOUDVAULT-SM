import { useState } from 'react';
import { Sun, Moon, ShieldCheck, LogOut, Save, Bell, Sparkles } from 'lucide-react';
import type { UserProfile } from '../lib/types';
import { formatBytes } from '../lib/validation';
import { updateUserPreferences } from '../lib/vaultService';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  profile: UserProfile;
  theme: 'light' | 'dark';
  onToggleTheme: (next: 'light' | 'dark') => void;
  onProfileUpdated: () => void;
  onSignOut: () => void;
  onNotify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, message?: string) => void;
}

export function SettingsView({
  profile,
  theme,
  onToggleTheme,
  onProfileUpdated,
  onSignOut,
  onNotify,
}: SettingsViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [aiConsent, setAiConsent] = useState(profile.aiConsent);
  const [notificationsEnabled, setNotificationsEnabled] = useState(profile.notificationsEnabled);
  const [shareAlertsEnabled, setShareAlertsEnabled] = useState(profile.shareAlertsEnabled);
  const [saving, setSaving] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await updateUserPreferences({
        displayName: displayName.trim() || profile.displayName,
        aiConsent,
        notificationsEnabled,
        shareAlertsEnabled,
      });
      onNotify('success', 'Settings Saved', 'Your account preferences were updated.');
      onProfileUpdated();
    } catch (err) {
      onNotify('error', 'Save Failed', err instanceof Error ? err.message : '');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Account Settings
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          Manage your profile, appearance, AI processing consent, and notification preferences.
        </p>
      </div>

      {/* Profile & Preferences Form */}
      <form
        onSubmit={handleSave}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] divide-y divide-slate-200 dark:divide-slate-800"
      >
        <div className="p-6 space-y-4">
          <h2 className="font-display font-semibold text-base">Profile</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="settings-name" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Display Name
              </label>
              <input
                id="settings-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#070D24] px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Verified Email
              </label>
              <input
                type="text"
                readOnly
                value={profile.email}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#05091B] px-3 py-2 text-sm text-slate-500"
              />
            </div>
          </div>
        </div>

        <div className="p-6 space-y-4">
          <h2 className="font-display font-semibold text-base">Appearance</h2>
          <div className="flex items-center gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 w-fit">
            <button
              type="button"
              onClick={() => onToggleTheme('light')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                theme === 'light'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              Light Mode
            </button>
            <button
              type="button"
              onClick={() => onToggleTheme('dark')}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                theme === 'dark'
                  ? 'bg-[#0B122E] text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              Dark Mode
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4">
          <h2 className="font-display font-semibold text-base">Privacy &amp; Alerts</h2>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={aiConsent}
              onChange={(e) => setAiConsent(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <div>
              <p className="text-sm font-medium flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-sky-400" />
                Allow AI Document Intelligence &amp; Semantic Search
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Allows sending selected document excerpts to the server-side Gemini API with zero retention (`store: false`).
              </p>
            </div>
          </label>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={notificationsEnabled}
              onChange={(e) => setNotificationsEnabled(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <div>
              <p className="text-sm font-medium flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-slate-500" />
                In-App Upload &amp; Storage Alerts
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Receive notifications when uploads complete, files are deleted, or quota reaches 80%.
              </p>
            </div>
          </label>

          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={shareAlertsEnabled}
              onChange={(e) => setShareAlertsEnabled(e.target.checked)}
              className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <div>
              <p className="text-sm font-medium">Share Security Alerts</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Notify you when share links are created or revoked.
              </p>
            </div>
          </label>
        </div>

        <div className="px-6 py-4 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>

      {/* App Installation */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-semibold text-base">Install CLOUDVAULT SM</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Add CLOUDVAULT SM to your desktop or home screen for instant launch in a standalone window.
          </p>
        </div>
        <div className="shrink-0">
          <PWAInstallButton variant="settings" />
        </div>
      </div>

      {/* Storage & Security Summary */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B122E] p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-sky-400" />
          <h2 className="font-display font-semibold text-base">Storage &amp; Session</h2>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          <div className="py-2.5 flex justify-between">
            <span className="text-slate-500">Vault Quota</span>
            <span className="font-mono font-semibold tabular-nums">{formatBytes(profile.storageQuotaBytes)}</span>
          </div>
          <div className="py-2.5 flex justify-between">
            <span className="text-slate-500">Client Encryption</span>
            <span className="font-mono">AES-256-GCM (PBKDF2 100k)</span>
          </div>
          <div className="py-2.5 flex justify-between">
            <span className="text-slate-500">Integrity Verification</span>
            <span className="font-mono">SHA-256 Checksum</span>
          </div>
        </div>
        <div className="pt-2">
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-rose-300 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-semibold cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out of CLOUDVAULT SM
          </button>
        </div>
      </div>
    </div>
  );
}
