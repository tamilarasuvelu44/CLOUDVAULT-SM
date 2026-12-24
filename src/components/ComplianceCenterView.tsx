import React, { useMemo, useState } from 'react';
import {
  FileCheck2,
  Download,
  AlertTriangle,
  ShieldAlert,
  Info,
  CheckCircle2,
  Clock,
  Lock,
} from 'lucide-react';
import type {
  ActivityRecord,
  SecurityScanRecord,
  VaultFileRecord,
} from '../lib/types';
import { formatRelativeDate } from '../lib/validation';

interface ComplianceCenterViewProps {
  files: VaultFileRecord[];
  securityScans: SecurityScanRecord[];
  activities: ActivityRecord[];
  onNavigateSection: (section: 'security-scanner' | 'privacy-vault') => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const RETENTION_KEY = 'cloudvault_sm_retention_target_days_v1';

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const ComplianceCenterView: React.FC<ComplianceCenterViewProps> = ({
  files,
  securityScans,
  activities,
  onNavigateSection,
  onToast,
}) => {
  const [retentionDays, setRetentionDays] = useState<number>(() => {
    try {
      return Number(localStorage.getItem(RETENTION_KEY)) || 365;
    } catch {
      return 365;
    }
  });

  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const piiScans = useMemo(() => securityScans.filter((s) => s.piiTypes.length > 0), [securityScans]);
  const violations = useMemo(
    () =>
      securityScans.filter(
        (s) =>
          s.status === 'high_risk' ||
          s.status === 'quarantined' ||
          (s.piiTypes.length > 0 && !activeFiles.find((f) => f.id === s.fileId)?.isEncrypted),
      ),
    [securityScans, activeFiles],
  );

  const handleRetentionChange = (days: number) => {
    setRetentionDays(days);
    try {
      localStorage.setItem(RETENTION_KEY, String(days));
      onToast(`Retention policy target updated to ${days} days (advisory local setting).`, 'success');
    } catch {
      onToast('Could not save retention setting in this browser.', 'error');
    }
  };

  const handleExportJson = () => {
    const report = {
      generatedAt: new Date().toISOString(),
      disclaimer:
        'CLOUDVAULT SM provides readiness and audit export tooling only. It does NOT constitute SOC 2, GDPR, HIPAA, or ISO 27001 certification.',
      retentionTargetDays: retentionDays,
      summary: {
        activeFiles: activeFiles.length,
        encryptedFiles: activeFiles.filter((f) => f.isEncrypted).length,
        scannedFiles: securityScans.length,
        piiDetectedFiles: piiScans.length,
        policyViolations: violations.length,
      },
      piiDetections: piiScans.map((s) => ({
        filename: s.filename,
        status: s.status,
        riskScore: s.riskScore,
        piiTypes: s.piiTypes,
      })),
      recentAuditEvents: activities.slice(0, 50).map((a) => ({
        action: a.action,
        targetName: a.targetName,
        category: a.category,
        sizeBytes: a.sizeBytes,
      })),
    };
    downloadBlob(JSON.stringify(report, null, 2), 'cloudvault-compliance-readiness.json', 'application/json');
    onToast('Exported compliance readiness report (JSON).', 'success');
  };

  const handleExportCsv = () => {
    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [
      ['Filename', 'Scan Status', 'Risk Score', 'PII / Secret Indicators', 'Quarantined'],
      ...securityScans.map((s) => [
        s.filename,
        s.status,
        s.riskScore,
        s.piiTypes.join('; '),
        s.isQuarantined ? 'Yes' : 'No',
      ]),
    ];
    downloadBlob(rows.map((r) => r.map(escape).join(',')).join('\n'), 'cloudvault-compliance-scans.csv', 'text/csv');
    onToast('Exported scan classification table (CSV).', 'success');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <FileCheck2 className="h-6 w-6 text-sky-400" />
            Compliance Center
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Sensitive-data classification, retention planning, policy violation tracking, and audit exports.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-sky-400 dark:border-slate-700 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
          <button
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-400"
          >
            <Download className="h-3.5 w-3.5" /> Export JSON Report
          </button>
        </div>
      </div>

      {/* Honest Certification Disclaimer */}
      <div className="flex items-start gap-3 rounded-2xl border border-sky-500/30 bg-sky-500/10 p-4 text-xs text-slate-800 dark:text-sky-100">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
        <p>
          <strong>Readiness Tooling Notice:</strong> This page summarizes real automated heuristic detections and audit logs from your vault. It is <strong>not</strong> formal legal compliance or certification for GDPR, SOC 2, HIPAA, or ISO 27001. Always verify with qualified legal/security reviewers.
        </p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Files Scanned</p>
          <p className="mt-1 text-2xl font-bold text-sky-400 tabular-nums">{securityScans.length}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">PII / Secrets Flagged</p>
          <p className={`mt-1 text-2xl font-bold tabular-nums ${piiScans.length > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
            {piiScans.length}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">Policy Violations</p>
          <p className={`mt-1 text-2xl font-bold tabular-nums ${violations.length > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
            {violations.length}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500 flex items-center gap-1">
            <Clock className="h-3 w-3" /> Retention Target
          </p>
          <select
            value={retentionDays}
            onChange={(e) => handleRetentionChange(Number(e.target.value))}
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
          >
            <option value={90}>90 Days</option>
            <option value={180}>180 Days</option>
            <option value={365}>1 Year</option>
            <option value={1095}>3 Years</option>
            <option value={2555}>7 Years</option>
          </select>
        </div>
      </div>

      {/* Policy Violation Callouts */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-400" />
            Policy Review Findings ({violations.length})
          </h2>
          <button
            onClick={() => onNavigateSection('privacy-vault')}
            className="text-xs font-medium text-sky-400 hover:underline inline-flex items-center gap-1"
          >
            <Lock className="h-3 w-3" /> Privacy Vault
          </button>
        </div>
        {violations.length === 0 ? (
          <p className="flex items-center gap-2 text-xs text-emerald-500">
            <CheckCircle2 className="h-4 w-4" />
            No unencrypted PII files or high-risk scan findings currently recorded.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {violations.map((s) => (
              <div key={s.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between text-xs">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-400" /> {s.filename}
                  </p>
                  <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                    Status: <span className="uppercase">{s.status}</span> • Indicators: {s.piiTypes.join(', ') || 'High risk scan finding'}
                  </p>
                </div>
                <button
                  onClick={() => onNavigateSection('security-scanner')}
                  className="shrink-0 rounded-lg border border-rose-500/40 px-3 py-1.5 font-medium text-rose-500 hover:bg-rose-500/10"
                >
                  Inspect Scan
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Classification Table */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden dark:border-slate-800 dark:bg-[#0B122E]">
        <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Sensitive Data Classification Log</h2>
        </div>
        {securityScans.length === 0 ? (
          <p className="p-6 text-center text-xs text-slate-500">
            No security scan classifications yet. Run the Security Scanner on your documents to populate this log.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 dark:bg-[#070D24] dark:text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Filename</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold">Risk</th>
                  <th className="px-4 py-2.5 font-semibold">Detected PII / Secrets</th>
                  <th className="px-4 py-2.5 font-semibold">Scanned</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {securityScans.slice(0, 30).map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">{s.filename}</td>
                    <td className="px-4 py-2.5 uppercase font-semibold text-slate-600 dark:text-slate-300">{s.status}</td>
                    <td className="px-4 py-2.5 tabular-nums font-mono">{s.riskScore}/100</td>
                    <td className="px-4 py-2.5">
                      {s.piiTypes.length > 0 ? (
                        <span className="text-amber-500 font-medium">{s.piiTypes.join(', ')}</span>
                      ) : (
                        <span className="text-slate-400">None flagged</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-400">{formatRelativeDate(s.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
