import React, { useMemo, useState } from 'react';
import {
  Shield,
  ShieldCheck,
  ShieldAlert,
  Lock,
  Share2,
  KeyRound,
  Activity,
  CheckCircle2,
  AlertTriangle,
  ArrowUpRight,
} from 'lucide-react';
import type {
  ActivityRecord,
  FileShareRecord,
  SecurityAlertRecord,
  SecurityScanRecord,
  UserProfile,
  VaultFileRecord,
} from '../lib/types';
import { auth } from '../lib/firebase';
import { formatRelativeDate } from '../lib/validation';

interface SecurityCenterViewProps {
  profile: UserProfile | null;
  files: VaultFileRecord[];
  sharesByMe: FileShareRecord[];
  securityScans: SecurityScanRecord[];
  securityAlerts: SecurityAlertRecord[];
  activities: ActivityRecord[];
  onNavigateSection: (section: 'security-scanner' | 'privacy-vault' | 'shared-by-me' | 'settings') => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const POLICY_STORAGE_KEY = 'cloudvault_sm_security_policies_v1';

interface LocalPolicies {
  encryptReminder: boolean;
  strictSharePasswordReminder: boolean;
  idleLockMinutes: number;
}

function loadPolicies(): LocalPolicies {
  try {
    const raw = localStorage.getItem(POLICY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        encryptReminder: Boolean(parsed.encryptReminder ?? true),
        strictSharePasswordReminder: Boolean(parsed.strictSharePasswordReminder ?? true),
        idleLockMinutes: Number(parsed.idleLockMinutes || 15),
      };
    }
  } catch {
    // ignore storage errors
  }
  return { encryptReminder: true, strictSharePasswordReminder: true, idleLockMinutes: 15 };
}

export const SecurityCenterView: React.FC<SecurityCenterViewProps> = ({
  profile,
  files,
  sharesByMe,
  securityScans,
  securityAlerts,
  activities,
  onNavigateSection,
  onToast,
}) => {
  const [policies, setPolicies] = useState<LocalPolicies>(loadPolicies);
  const currentUser = auth.currentUser;

  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const encryptedCount = useMemo(() => activeFiles.filter((f) => f.isEncrypted).length, [activeFiles]);
  const encryptionRatio = activeFiles.length > 0 ? Math.round((encryptedCount / activeFiles.length) * 100) : 0;

  const activeShares = useMemo(() => sharesByMe.filter((s) => !s.revoked), [sharesByMe]);
  const unprotectedShares = useMemo(
    () => activeShares.filter((s) => !s.isPasswordProtected && !s.isOneTime),
    [activeShares],
  );
  const openAlerts = useMemo(() => securityAlerts.filter((a) => !a.resolved), [securityAlerts]);
  const quarantined = useMemo(() => securityScans.filter((s) => s.isQuarantined), [securityScans]);

  const updatePolicy = (patch: Partial<LocalPolicies>) => {
    const next = { ...policies, ...patch };
    setPolicies(next);
    try {
      localStorage.setItem(POLICY_STORAGE_KEY, JSON.stringify(next));
      onToast('Security preference reminder saved locally.', 'success');
    } catch {
      onToast('Could not persist preference in this browser.', 'error');
    }
  };

  const maskedUid = currentUser?.uid
    ? `${currentUser.uid.slice(0, 6)}••••${currentUser.uid.slice(-4)}`
    : 'Not available';

  const recentSecurityEvents = useMemo(
    () =>
      activities
        .filter((a) => ['share', 'revoke', 'delete', 'upload', 'download'].includes(a.action))
        .slice(0, 10),
    [activities],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Shield className="h-6 w-6 text-sky-400" />
            Security Center
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Live session posture, share exposure monitoring, open scan alerts, and local security preferences.
          </p>
        </div>
        <button
          onClick={() => onNavigateSection('security-scanner')}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-400"
        >
          Open Security Scanner <ArrowUpRight className="h-4 w-4" />
        </button>
      </div>

      {/* Posture Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Auth Verification</p>
          <p className="mt-1.5 flex items-center gap-1.5 text-lg font-bold text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
            {currentUser?.emailVerified ? 'Verified' : 'Unverified'}
          </p>
          <p className="mt-1 text-[11px] font-mono text-slate-400">{maskedUid}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Encrypted Ratio</p>
          <p className="mt-1.5 text-2xl font-bold text-sky-400 tabular-nums">{encryptionRatio}%</p>
          <p className="mt-1 text-[11px] text-slate-400">{encryptedCount} of {activeFiles.length} active files</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Open Scan Alerts</p>
          <p className={`mt-1.5 text-2xl font-bold tabular-nums ${openAlerts.length > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
            {openAlerts.length}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">{quarantined.length} quarantined item(s)</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Share Exposure</p>
          <p className={`mt-1.5 text-2xl font-bold tabular-nums ${unprotectedShares.length > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
            {activeShares.length}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">{unprotectedShares.length} without password/one-time</p>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Session & Policy Panel */}
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] space-y-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <KeyRound className="h-4 w-4 text-sky-400" />
            Identity & Browser Policy Reminders
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5 dark:border-slate-800 dark:bg-[#070D24]">
            <div className="flex justify-between">
              <span className="text-slate-500">Signed-in Account</span>
              <span className="font-medium text-slate-900 dark:text-white">{profile?.email || currentUser?.email || '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Auth Provider</span>
              <span className="font-medium text-slate-900 dark:text-white">
                {currentUser?.providerData?.[0]?.providerId || 'firebase'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Server AI Storage</span>
              <span className="font-medium text-emerald-400">Stateless (store: false)</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">AI Consent</span>
              <span className={`font-medium ${profile?.aiConsent ? 'text-sky-400' : 'text-amber-400'}`}>
                {profile?.aiConsent ? 'Enabled' : 'Disabled'}
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800 cursor-pointer">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">Encrypt Sensitive Uploads Reminder</p>
                <p className="text-xs text-slate-500">Client-side AES-256-GCM preference stored in this browser.</p>
              </div>
              <input
                type="checkbox"
                checked={policies.encryptReminder}
                onChange={(e) => updatePolicy({ encryptReminder: e.target.checked })}
                className="h-4 w-4 accent-sky-500"
              />
            </label>
            <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800 cursor-pointer">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">Strict Share Link Protection</p>
                <p className="text-xs text-slate-500">Remind to attach PBKDF2 password or one-time view limit.</p>
              </div>
              <input
                type="checkbox"
                checked={policies.strictSharePasswordReminder}
                onChange={(e) => updatePolicy({ strictSharePasswordReminder: e.target.checked })}
                className="h-4 w-4 accent-sky-500"
              />
            </label>
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">Target Session Review Interval</p>
                <p className="text-xs text-slate-500">Advisory timeout reminder (minutes).</p>
              </div>
              <select
                value={policies.idleLockMinutes}
                onChange={(e) => updatePolicy({ idleLockMinutes: Number(e.target.value) })}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
              >
                <option value={5}>5 min</option>
                <option value={15}>15 min</option>
                <option value={30}>30 min</option>
                <option value={60}>60 min</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onNavigateSection('privacy-vault')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-sky-400 dark:border-slate-700 dark:text-slate-200"
            >
              <Lock className="h-3.5 w-3.5 text-emerald-400" /> Privacy Vault
            </button>
            <button
              onClick={() => onNavigateSection('shared-by-me')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-sky-400 dark:border-slate-700 dark:text-slate-200"
            >
              <Share2 className="h-3.5 w-3.5 text-sky-400" /> Review Active Shares
            </button>
          </div>
        </div>

        {/* Alerts & Security Audit Stream */}
        <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] space-y-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            Active Alerts ({openAlerts.length})
          </div>
          {openAlerts.length === 0 ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4 text-xs text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              No unresolved security scanner alerts. Note: run scans periodically on new uploads.
            </div>
          ) : (
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
              {openAlerts.slice(0, 6).map((alert) => (
                <div
                  key={alert.id}
                  className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-rose-500 flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5" /> {alert.title}
                    </span>
                    <span className="uppercase text-[10px] font-semibold text-rose-400">{alert.severity}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">{alert.filename}: {alert.detail}</p>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Activity className="h-4 w-4 text-sky-400" />
              Recent Security-Relevant Activity
            </div>
            {recentSecurityEvents.length === 0 ? (
              <p className="text-xs text-slate-500">No logged security events yet.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-56 overflow-y-auto">
                {recentSecurityEvents.map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                    <div className="min-w-0">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300 mr-2">
                        {ev.action}
                      </span>
                      <span className="text-slate-800 dark:text-slate-200 truncate">{ev.targetName}</span>
                    </div>
                    <span className="text-slate-400 shrink-0">{formatRelativeDate(ev.createdAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
