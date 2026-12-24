import React, { useMemo, useState } from 'react';
import {
  TrendingUp,
  Sparkles,
  AlertTriangle,
  Loader2,
  ShieldAlert,
  Info,
  HardDrive,
} from 'lucide-react';
import type { ActivityRecord, UserProfile, VaultFileRecord } from '../lib/types';
import { authedFetch } from '../lib/apiClient';
import { DEFAULT_QUOTA_BYTES } from '../lib/crypto';
import { formatBytes } from '../lib/validation';

interface PredictiveIntelligenceViewProps {
  profile: UserProfile | null;
  files: VaultFileRecord[];
  activities: ActivityRecord[];
  aiConsent: boolean;
  onNavigateSettings: () => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

function toMillis(val: { toDate?: () => Date } | Date | string | null | undefined): number {
  if (!val) return Date.now();
  if (val instanceof Date) return val.getTime();
  if (typeof val === 'object' && typeof val.toDate === 'function') return val.toDate().getTime();
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : Date.now();
}

export const PredictiveIntelligenceView: React.FC<PredictiveIntelligenceViewProps> = ({
  profile,
  files,
  activities,
  aiConsent,
  onNavigateSettings,
  onToast,
}) => {
  const [forecasting, setForecasting] = useState(false);
  const [aiNarrative, setAiNarrative] = useState('');
  const [aiRecommendations, setAiRecommendations] = useState<string[]>([]);
  const [aiRisk, setAiRisk] = useState<'low' | 'moderate' | 'high' | null>(null);

  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const quotaBytes = profile?.storageQuotaBytes || DEFAULT_QUOTA_BYTES;
  const usedBytes = useMemo(() => activeFiles.reduce((acc, f) => acc + f.sizeBytes, 0), [activeFiles]);

  // Linear growth projection from real upload timestamps
  const projection = useMemo(() => {
    const now = Date.now();
    const oldest = activeFiles.reduce(
      (min, f) => Math.min(min, toMillis(f.createdAt)),
      now - 7 * 86400_000,
    );
    const activeSpanDays = Math.max(1, (now - oldest) / 86400_000);
    const bytesPerDay = usedBytes / activeSpanDays;
    const est30 = Math.min(quotaBytes, usedBytes + bytesPerDay * 30);
    const est90 = Math.min(quotaBytes, usedBytes + bytesPerDay * 90);
    const est180 = Math.min(quotaBytes, usedBytes + bytesPerDay * 180);
    const daysToFull = bytesPerDay > 0 ? Math.round((quotaBytes - usedBytes) / bytesPerDay) : null;

    return {
      activeSpanDays: Math.round(activeSpanDays),
      bytesPerDay,
      est30,
      est90,
      est180,
      daysToFull,
    };
  }, [activeFiles, usedBytes, quotaBytes]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of activeFiles) {
      map.set(f.category, (map.get(f.category) || 0) + f.sizeBytes);
    }
    return Array.from(map.entries())
      .map(([category, bytes]) => ({ category, bytes }))
      .sort((a, b) => b.bytes - a.bytes);
  }, [activeFiles]);

  // Real anomaly detection from activity logs
  const anomalies = useMemo(() => {
    const list: Array<{ label: string; detail: string; confirmed: boolean }> = [];
    const oneDayAgo = Date.now() - 86400_000;
    const last24hDeletes = activities.filter((a) => a.action === 'delete' && toMillis(a.createdAt) >= oneDayAgo);
    const last24hShares = activities.filter((a) => a.action === 'share' && toMillis(a.createdAt) >= oneDayAgo);
    const last24hUploads = activities.filter((a) => a.action === 'upload' && toMillis(a.createdAt) >= oneDayAgo);

    if (last24hDeletes.length >= 3) {
      list.push({
        label: 'Elevated Deletion Activity',
        detail: `${last24hDeletes.length} file deletion events confirmed in the last 24 hours.`,
        confirmed: true,
      });
    }
    if (last24hShares.length >= 4) {
      list.push({
        label: 'High Share Creation Velocity',
        detail: `${last24hShares.length} share links generated in the last 24 hours.`,
        confirmed: true,
      });
    }
    if (last24hUploads.length >= 8) {
      list.push({
        label: 'Bulk Upload Burst',
        detail: `${last24hUploads.length} uploads recorded in the last 24 hours.`,
        confirmed: true,
      });
    }
    if (usedBytes / quotaBytes >= 0.75) {
      list.push({
        label: 'Storage Capacity Threshold Exceeded',
        detail: `Current usage is ${Math.round((usedBytes / quotaBytes) * 100)}% of your 5 GB quota.`,
        confirmed: true,
      });
    }
    return list;
  }, [activities, usedBytes, quotaBytes]);

  const handleGenerateForecast = async () => {
    if (!aiConsent) {
      onToast('Enable AI Consent in Settings to generate an AI forecast narrative.', 'info');
      return;
    }
    setForecasting(true);
    try {
      const res = await authedFetch('/api/ai/predict', {
        method: 'POST',
        body: JSON.stringify({
          storageStats: {
            usedBytes,
            quotaBytes,
            percentUsed: Number(((usedBytes / quotaBytes) * 100).toFixed(2)),
            bytesPerDayEstimate: Math.round(projection.bytesPerDay),
            est30DaysBytes: Math.round(projection.est30),
            est90DaysBytes: Math.round(projection.est90),
            daysToFullEstimate: projection.daysToFull,
          },
          categoryBreakdown: categoryBreakdown.slice(0, 10),
          recentActivityCount: activities.length,
          anomalies: anomalies.map((a) => `${a.label}: ${a.detail}`),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Forecast generation failed.');
      setAiNarrative(String(data.narrative || ''));
      setAiRecommendations(Array.isArray(data.recommendations) ? data.recommendations : []);
      setAiRisk(data.capacityRisk || 'low');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to generate AI forecast.', 'error');
    } finally {
      setForecasting(false);
    }
  };

  const chartPoints = [
    { label: 'Now', bytes: usedBytes, estimate: false },
    { label: '+30d', bytes: projection.est30, estimate: true },
    { label: '+90d', bytes: projection.est90, estimate: true },
    { label: '+180d', bytes: projection.est180, estimate: true },
  ];
  const maxChart = Math.max(quotaBytes * 0.05, projection.est180 * 1.2, usedBytes * 1.2, 1024);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <TrendingUp className="h-6 w-6 text-sky-400" />
            Predictive Intelligence
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Storage growth projections and activity anomaly detection built from your real vault history.
          </p>
        </div>
        <button
          onClick={handleGenerateForecast}
          disabled={forecasting}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-400 disabled:opacity-50"
        >
          {forecasting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          Generate AI Forecast
        </button>
      </div>

      {!aiConsent && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200">
          <span className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            Linear projections work locally; enable AI Consent in Settings for AI-generated narrative advice.
          </span>
          <button onClick={onNavigateSettings} className="rounded-lg bg-amber-500 px-3 py-1.5 font-semibold text-slate-950">
            Settings
          </button>
        </div>
      )}

      {/* KPI Strip with explicit Estimate vs Confirmed labels */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase text-slate-500">Current Used</span>
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">Confirmed</span>
          </div>
          <p className="mt-1.5 text-xl font-bold text-slate-900 dark:text-white tabular-nums">{formatBytes(usedBytes)}</p>
          <p className="text-[11px] text-slate-400">of {formatBytes(quotaBytes)} quota</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase text-slate-500">Daily Pace</span>
            <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-400">Estimate</span>
          </div>
          <p className="mt-1.5 text-xl font-bold text-sky-400 tabular-nums">{formatBytes(projection.bytesPerDay)}/d</p>
          <p className="text-[11px] text-slate-400">over ~{projection.activeSpanDays} day window</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase text-slate-500">+90 Day Storage</span>
            <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-400">Estimate</span>
          </div>
          <p className="mt-1.5 text-xl font-bold text-indigo-400 tabular-nums">{formatBytes(projection.est90)}</p>
          <p className="text-[11px] text-slate-400">{Math.round((projection.est90 / quotaBytes) * 100)}% of 5 GB</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase text-slate-500">Days to Capacity</span>
            <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-400">Estimate</span>
          </div>
          <p className="mt-1.5 text-xl font-bold text-slate-900 dark:text-white tabular-nums">
            {projection.daysToFull && projection.daysToFull < 36500 ? `${projection.daysToFull} d` : 'Long runway'}
          </p>
          <p className="text-[11px] text-slate-400">at current linear rate</p>
        </div>
      </div>

      {/* Lightweight SVG Bar/Projection Chart */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-sky-400" />
            Linear Storage Projection (Confirmed vs Estimate)
          </h2>
        </div>
        <div className="grid grid-cols-4 gap-4 pt-4 items-end h-44">
          {chartPoints.map((pt) => {
            const pct = Math.max(8, Math.min(100, (pt.bytes / maxChart) * 100));
            return (
              <div key={pt.label} className="flex flex-col items-center gap-2 h-full justify-end">
                <span className="text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                  {formatBytes(pt.bytes)}
                </span>
                <div
                  className={`w-full max-w-[96px] rounded-t-xl transition-all ${
                    pt.estimate
                      ? 'bg-gradient-to-t from-sky-600/50 to-sky-400/70 border border-dashed border-sky-400'
                      : 'bg-gradient-to-t from-emerald-600 to-emerald-400'
                  }`}
                  style={{ height: `${pct}%` }}
                />
                <span className="text-xs text-slate-500">
                  {pt.label} {pt.estimate ? '(Est.)' : ''}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* AI Narrative */}
      {aiNarrative && (
        <div className="rounded-2xl border border-sky-500/30 bg-sky-500/10 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-sky-600 dark:text-sky-300 flex items-center gap-2">
              <Sparkles className="h-4 w-4" /> AI Forecast Analysis
            </h2>
            {aiRisk && (
              <span className="rounded-md bg-slate-900/20 px-2 py-0.5 text-xs font-semibold uppercase text-sky-200">
                Capacity Risk: {aiRisk}
              </span>
            )}
          </div>
          <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-100">{aiNarrative}</p>
          {aiRecommendations.length > 0 && (
            <ul className="list-disc pl-5 space-y-1 text-xs text-slate-700 dark:text-slate-200">
              {aiRecommendations.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Activity Anomalies */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] space-y-3">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-400" />
          Observed Activity Anomalies (Last 24h)
        </h2>
        {anomalies.length === 0 ? (
          <p className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <Info className="h-4 w-4 text-sky-400" />
            No unusual upload bursts, mass deletions, or high-velocity share spikes confirmed in the past 24 hours.
          </p>
        ) : (
          <div className="space-y-2">
            {anomalies.map((a, i) => (
              <div key={i} className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-500">{a.label}</span>
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                    Confirmed Event
                  </span>
                </div>
                <p className="mt-1 text-slate-600 dark:text-slate-300">{a.detail}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
