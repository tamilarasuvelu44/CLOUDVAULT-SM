import React, { useMemo, useState } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  ScanSearch,
  AlertTriangle,
  Loader2,
  CheckCircle2,
  ExternalLink,
  Lock,
  FileText,
  ArrowUpRight,
} from 'lucide-react';
import type {
  SecurityAlertRecord,
  SecurityScanRecord,
  SecurityScanStatus,
  VaultFileRecord,
} from '../lib/types';
import { resolveSecurityAlert, scanVaultFile, setScanQuarantineState } from '../lib/intelligenceService';
import { formatRelativeDate } from '../lib/validation';

interface SecurityScannerViewProps {
  files: VaultFileRecord[];
  scans: SecurityScanRecord[];
  alerts: SecurityAlertRecord[];
  virusTotalConfigured?: boolean;
  initialFileId?: string | null;
  onSelectFileDetail: (file: VaultFileRecord) => void;
  onRefreshWorkspace: () => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const STATUS_META: Record<
  SecurityScanStatus,
  { label: string; badge: string; icon: React.FC<{ className?: string }> }
> = {
  safe: {
    label: 'Safe (Static Pass)',
    badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    icon: ShieldCheck,
  },
  suspicious: {
    label: 'Suspicious',
    badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    icon: AlertTriangle,
  },
  high_risk: {
    label: 'High Risk',
    badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
    icon: ShieldAlert,
  },
  scan_failed: {
    label: 'Scan Failed',
    badge: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
    icon: ShieldOff,
  },
  quarantined: {
    label: 'Quarantined',
    badge: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30',
    icon: Lock,
  },
};

export const SecurityScannerView: React.FC<SecurityScannerViewProps> = ({
  files,
  scans,
  alerts,
  virusTotalConfigured = false,
  initialFileId,
  onSelectFileDetail,
  onRefreshWorkspace,
  onToast,
}) => {
  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const [selectedFileId, setSelectedFileId] = useState<string>(
    initialFileId && activeFiles.some((f) => f.id === initialFileId)
      ? initialFileId
      : activeFiles[0]?.id || '',
  );
  const [scanningId, setScanningId] = useState<string | null>(null);
  const [bulkScanning, setBulkScanning] = useState(false);
  const [activeScanId, setActiveScanId] = useState<string>(scans[0]?.id || '');
  const [releaseNote, setReleaseNote] = useState('');
  const [tab, setTab] = useState<'history' | 'alerts'>('history');

  const activeScan = scans.find((s) => s.id === activeScanId) || scans[0] || null;
  const openAlerts = alerts.filter((a) => !a.resolved);
  const counts = useMemo(() => {
    const latest = new Map<string, SecurityScanRecord>();
    scans.forEach((s) => {
      if (!latest.has(s.fileId)) latest.set(s.fileId, s);
    });
    const list = Array.from(latest.values());
    return {
      safe: list.filter((s) => s.status === 'safe').length,
      flagged: list.filter((s) => s.status === 'suspicious' || s.status === 'high_risk').length,
      quarantined: list.filter((s) => s.status === 'quarantined').length,
    };
  }, [scans]);

  const handleScanOne = async (file: VaultFileRecord) => {
    setScanningId(file.id);
    try {
      const rec = await scanVaultFile(file);
      setActiveScanId(rec.id);
      onRefreshWorkspace();
      onToast(`Security scan complete: ${STATUS_META[rec.status].label}.`, rec.status === 'safe' ? 'success' : 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Scan failed.', 'error');
    } finally {
      setScanningId(null);
    }
  };

  const handleScanAll = async () => {
    if (activeFiles.length === 0) return;
    setBulkScanning(true);
    let done = 0;
    try {
      for (const file of activeFiles.slice(0, 15)) {
        await scanVaultFile(file);
        done++;
      }
      onRefreshWorkspace();
      onToast(`Scanned ${done} active vault file(s).`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Bulk scan stopped early.', 'error');
    } finally {
      setBulkScanning(false);
    }
  };

  const handleQuarantineToggle = async (scan: SecurityScanRecord, quarantine: boolean) => {
    try {
      await setScanQuarantineState(
        scan.id,
        quarantine,
        quarantine ? 'Placed in quarantine by user review' : releaseNote || 'Released after manual verification',
      );
      setReleaseNote('');
      onRefreshWorkspace();
      onToast(quarantine ? `"${scan.filename}" quarantined.` : `"${scan.filename}" released from quarantine.`, 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update quarantine status.', 'error');
    }
  };

  const handleResolveAlert = async (alertId: string) => {
    try {
      await resolveSecurityAlert(alertId);
      onRefreshWorkspace();
      onToast('Security alert marked resolved.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not resolve alert.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <ShieldAlert className="h-6 w-6 text-sky-400" />
            AI Security Scanner
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Magic-byte validation, double-extension & PDF active-action detection, suspicious URL inspection, secrets/PII scanning, and quarantine control.
          </p>
        </div>
        <button
          onClick={handleScanAll}
          disabled={bulkScanning || activeFiles.length === 0}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
        >
          {bulkScanning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanSearch className="h-3.5 w-3.5" />}
          Scan All Files ({Math.min(activeFiles.length, 15)})
        </button>
      </div>

      {/* Active multi-layer engine status */}
      <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-950 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-100">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <div className="space-y-1">
          <p>
            <strong>Active Engines:</strong> CLOUDVAULT Static Inspection (magic bytes, double extensions, active PDF/SVG/HTML scripts, suspicious URLs, secrets/PII, EICAR test signature) <strong>+ CIRCL Hashlookup Threat Intelligence</strong> (live SHA-256 reputation check — no API key required; only hashes are sent, never file contents).
          </p>
          <p className="opacity-90">
            {virusTotalConfigured ? (
              <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                Bonus Layer Active: VirusTotal API v3 multi-engine hash lookup is connected.
              </span>
            ) : (
              <span>
                Optional extra layer: add <code className="font-mono">VIRUSTOTAL_API_KEY</code> in server environment variables to also query VirusTotal&apos;s multi-engine reputation index alongside CIRCL Hashlookup.
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Summary metrics */}
      <div className="grid gap-4 sm:grid-cols-4">
        <MetricCard label="Static Pass" value={counts.safe} tone="text-emerald-600 dark:text-emerald-400" />
        <MetricCard label="Flagged Files" value={counts.flagged} tone="text-amber-600 dark:text-amber-400" />
        <MetricCard label="Quarantined" value={counts.quarantined} tone="text-purple-600 dark:text-purple-400" />
        <MetricCard label="Open Alerts" value={openAlerts.length} tone="text-rose-600 dark:text-rose-400" />
      </div>

      {/* Quick scan picker */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
        <select
          value={selectedFileId}
          onChange={(e) => setSelectedFileId(e.target.value)}
          className="min-w-[220px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
        >
          {activeFiles.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        <button
          onClick={() => {
            const file = activeFiles.find((f) => f.id === selectedFileId);
            if (file) handleScanOne(file);
          }}
          disabled={!selectedFileId || scanningId !== null}
          className="inline-flex items-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-500/20 disabled:opacity-50 dark:text-sky-300"
        >
          {scanningId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanSearch className="h-3.5 w-3.5" />}
          Scan Selected File
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: History / Alerts tabs */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E] lg:col-span-5">
          <div className="mb-3 flex gap-1.5 border-b border-slate-200 pb-2.5 dark:border-slate-800">
            <button
              onClick={() => setTab('history')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === 'history'
                  ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Scan History ({scans.length})
            </button>
            <button
              onClick={() => setTab('alerts')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                tab === 'alerts'
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Alerts ({openAlerts.length})
            </button>
          </div>

          {tab === 'history' ? (
            <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
              {scans.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">No scans recorded yet.</p>
              ) : (
                scans.map((scan) => {
                  const meta = STATUS_META[scan.status] || STATUS_META.scan_failed;
                  const Icon = meta.icon;
                  return (
                    <button
                      key={scan.id}
                      onClick={() => setActiveScanId(scan.id)}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        activeScan?.id === scan.id
                          ? 'border-sky-500/60 bg-sky-50/70 dark:bg-sky-500/10'
                          : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                          <span className="truncate">{scan.filename}</span>
                        </span>
                        <span className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${meta.badge}`}>
                          <Icon className="h-3 w-3" /> {scan.status.replace('_', ' ')}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                        <span className="tabular-nums">Risk {scan.riskScore}/100</span>
                        <span>{formatRelativeDate(scan.createdAt)}</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          ) : (
            <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
              {alerts.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">No security alerts raised.</p>
              ) : (
                alerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`rounded-xl border p-3 text-xs ${
                      alert.resolved
                        ? 'border-slate-200 opacity-60 dark:border-slate-800'
                        : 'border-rose-300/70 bg-rose-50/60 dark:border-rose-500/30 dark:bg-rose-500/10'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">{alert.title}</span>
                      {alert.resolved ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      ) : (
                        <button
                          onClick={() => handleResolveAlert(alert.id)}
                          className="shrink-0 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-500"
                        >
                          Resolve
                        </button>
                      )}
                    </div>
                    <div className="mt-1 text-slate-600 dark:text-slate-300">{alert.filename}</div>
                    <div className="mt-0.5 text-slate-500 dark:text-slate-400">{alert.detail}</div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Right: Detailed scan report + quarantine control */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] lg:col-span-7">
          {!activeScan ? (
            <div className="flex h-72 flex-col items-center justify-center text-center text-slate-500">
              <ShieldCheck className="h-10 w-10 text-slate-400" />
              <p className="mt-3 text-sm">Run a security scan on any file to view its full inspection report.</p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                <div className="min-w-0">
                  <h2 className="truncate font-display text-lg font-bold text-slate-900 dark:text-white">
                    {activeScan.filename}
                  </h2>
                  <p className="mt-1 font-mono text-[11px] text-slate-500">
                    SHA-256: {activeScan.checksumSha256}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {(() => {
                    const sourceFile = activeFiles.find((f) => f.id === activeScan.fileId);
                    return sourceFile ? (
                      <button
                        onClick={() => onSelectFileDetail(sourceFile)}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        File <ArrowUpRight className="h-3 w-3" />
                      </button>
                    ) : null;
                  })()}
                  <span className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${STATUS_META[activeScan.status].badge}`}>
                    {STATUS_META[activeScan.status].label}
                  </span>
                </div>
              </div>

              {/* Risk meter */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-600 dark:text-slate-300">Risk Score</span>
                  <span className="font-bold tabular-nums text-slate-900 dark:text-white">{activeScan.riskScore} / 100</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all ${
                      activeScan.riskScore >= 60
                        ? 'bg-rose-500'
                        : activeScan.riskScore >= 20
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.max(4, activeScan.riskScore)}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{activeScan.engineSummary}</p>
              </div>

              {/* Findings */}
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Inspection Findings ({activeScan.findings.length})
                </h3>
                <div className="mt-2 space-y-2">
                  {activeScan.findings.map((f, i) => (
                    <div
                      key={i}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-[#070D24]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">{f.title}</span>
                        <span className="font-mono text-[10px] uppercase text-slate-500">{f.severity}</span>
                      </div>
                      <p className="mt-1 text-slate-600 dark:text-slate-400">{f.detail}</p>
                    </div>
                  ))}
                </div>
              </div>

              {activeScan.piiTypes.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Sensitive Data / PII</h3>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {activeScan.piiTypes.map((p) => (
                      <span key={p} className="rounded-lg bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                        {p}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {activeScan.urlsFound.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Embedded Links Inspected ({activeScan.urlsFound.length})
                  </h3>
                  <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto rounded-xl bg-slate-50 p-2.5 font-mono text-[11px] dark:bg-[#070D24]">
                    {activeScan.urlsFound.map((u, i) => (
                      <div key={i} className="flex items-center gap-1.5 truncate text-slate-600 dark:text-slate-400">
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        <span className="truncate">{u}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Quarantine & controlled release workflow */}
              <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Quarantine Control</h3>
                {activeScan.isQuarantined ? (
                  <div className="mt-2.5 flex flex-col gap-2.5 sm:flex-row">
                    <input
                      type="text"
                      value={releaseNote}
                      onChange={(e) => setReleaseNote(e.target.value)}
                      placeholder="Release verification note (required for audit trail)..."
                      className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
                    />
                    <button
                      onClick={() => handleQuarantineToggle(activeScan, false)}
                      className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                      Release from Quarantine
                    </button>
                  </div>
                ) : (
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {activeScan.releaseNote ? `Last audit note: "${activeScan.releaseNote}"` : 'Quarantine suspicious files to flag them across your vault.'}
                    </p>
                    <button
                      onClick={() => handleQuarantineToggle(activeScan, true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-purple-500"
                    >
                      <Lock className="h-3.5 w-3.5" /> Quarantine File
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const MetricCard: React.FC<{ label: string; value: number; tone: string }> = ({ label, value, tone }) => (
  <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</div>
    <div className={`mt-1 font-display text-2xl font-bold tabular-nums ${tone}`}>{value}</div>
  </div>
);
