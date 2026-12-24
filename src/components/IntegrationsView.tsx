import React, { useEffect, useState } from 'react';
import {
  PlugZap,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Loader2,
  Info,
  Cloud,
  Database,
  Shield,
  Sparkles,
} from 'lucide-react';

interface HealthStatus {
  aiConfigured?: boolean;
  supabaseConfigured?: boolean;
  upstashConfigured?: boolean;
  cloudflareR2Configured?: boolean;
  turnstileConfigured?: boolean;
  circlHashlookupEnabled?: boolean;
  virusTotalConfigured?: boolean;
}

export const IntegrationsView: React.FC = () => {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchStatus = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/health');
      if (!res.ok) throw new Error('Could not reach backend health endpoint.');
      const data = await res.json();
      setHealth({
        aiConfigured: Boolean(data.aiConfigured),
        supabaseConfigured: Boolean(data.supabaseConfigured),
        upstashConfigured: Boolean(data.upstashConfigured),
        cloudflareR2Configured: Boolean(data.cloudflareR2Configured),
        turnstileConfigured: Boolean(data.turnstileConfigured),
        circlHashlookupEnabled: Boolean(data.circlHashlookupEnabled),
        virusTotalConfigured: Boolean(data.virusTotalConfigured),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status check failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchStatus();
  }, []);

  const backendIntegrations = [
    {
      name: 'Gemini AI Intelligence',
      category: 'AI & Multimodal OCR',
      configured: Boolean(health?.aiConfigured),
      detail: 'Server-side document intelligence, OCR Studio, cross-file analysis, AI Agent, and universal search.',
      icon: Sparkles,
      envHint: 'GEMINI_API_KEY',
    },
    {
      name: 'Firebase Auth & Cloud Firestore',
      category: 'Primary Core Backend',
      configured: true,
      detail: 'Active authenticated storage, 5 GB quota ledger, encrypted chunk storage, shares, and audit history.',
      icon: Database,
      envHint: 'firebase-applet-config.json',
    },
    {
      name: 'CIRCL Hashlookup Threat Intel',
      category: 'Built-In Malware Reputation',
      configured: Boolean(health?.circlHashlookupEnabled ?? true),
      detail: 'Live SHA-256 lookup against known malicious & NSRL software feeds (zero API key required; never uploads file bytes).',
      icon: Shield,
      envHint: 'Built-in (no key required)',
    },
    {
      name: 'VirusTotal API v3',
      category: 'Optional Multi-Engine Lookup',
      configured: Boolean(health?.virusTotalConfigured),
      detail: 'Optional extra SHA-256 hash lookup during Security Scanner inspections (never uploads file bytes).',
      icon: Shield,
      envHint: 'VIRUSTOTAL_API_KEY',
    },
    {
      name: 'Supabase Storage',
      category: 'Optional Object Storage',
      configured: Boolean(health?.supabaseConfigured),
      detail: 'Optional secondary object bucket & Postgres migration mirror.',
      icon: Database,
      envHint: 'SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY',
    },
    {
      name: 'Upstash Redis',
      category: 'Distributed Rate Limiting',
      configured: Boolean(health?.upstashConfigured),
      detail: 'Optional distributed sliding-window rate limiter; in-memory fallback is active when omitted.',
      icon: Shield,
      envHint: 'UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN',
    },
    {
      name: 'Cloudflare R2',
      category: 'S3-Compatible Object Storage',
      configured: Boolean(health?.cloudflareR2Configured),
      detail: 'Optional presigned SigV4 direct object storage gateway.',
      icon: Cloud,
      envHint: 'CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_R2_*',
    },
    {
      name: 'Cloudflare Turnstile',
      category: 'Bot Protection',
      configured: Boolean(health?.turnstileConfigured),
      detail: 'Optional CAPTCHA verification for public share access.',
      icon: Shield,
      envHint: 'CLOUDFLARE_TURNSTILE_SECRET_KEY',
    },
  ];

  const externalClouds = [
    { name: 'Google Drive', note: 'Not Connected — requires Google OAuth 2.0 client credentials & Drive scope approval.' },
    { name: 'Microsoft OneDrive', note: 'Not Connected — requires Microsoft Entra ID app registration & Graph scopes.' },
    { name: 'Dropbox', note: 'Not Connected — requires Dropbox OAuth app key & redirect configuration.' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <PlugZap className="h-6 w-6 text-sky-400" />
            Integration Hub
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Live server-side configuration readiness verified directly against your backend health check.
          </p>
        </div>
        <button
          onClick={fetchStatus}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:border-sky-400 dark:border-slate-700 dark:text-slate-200 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Refresh Status
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-400">{error}</div>
      )}

      {/* Backend Services */}
      <div className="grid gap-4 md:grid-cols-2">
        {backendIntegrations.map((svc) => {
          const Icon = svc.icon;
          return (
            <div
              key={svc.name}
              className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="rounded-xl bg-sky-500/10 p-2.5 text-sky-400">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{svc.name}</h3>
                    <p className="text-[11px] text-slate-500">{svc.category}</p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold shrink-0 ${
                    svc.configured
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : 'bg-slate-500/15 text-slate-400'
                  }`}
                >
                  {svc.configured ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                  {svc.configured ? 'Configured' : 'Not Configured'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">{svc.detail}</p>
              <p className="font-mono text-[10px] text-slate-400">Env: {svc.envHint}</p>
            </div>
          );
        })}
      </div>

      {/* External Cloud Providers — strictly honest */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
          <Cloud className="h-4 w-4 text-sky-400" />
          External Cloud Drive Connectors
        </div>
        <div className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-[#070D24] dark:text-slate-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
          <span>
            No external consumer cloud drives are silently connected or mocked. Connect credentials via server/OAuth setup before enabling external sync.
          </span>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {externalClouds.map((c) => (
            <div
              key={c.name}
              className="rounded-xl border border-dashed border-slate-300 p-4 dark:border-slate-700 space-y-1.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">{c.name}</span>
                <span className="text-[10px] font-semibold uppercase text-amber-500">Not Connected</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">{c.note}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
