import React, { useMemo, useState } from 'react';
import {
  Workflow,
  Plus,
  Play,
  Pause,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  RotateCw,
  Clock,
} from 'lucide-react';
import type {
  AutomationActionType,
  AutomationExecutionRecord,
  AutomationRuleRecord,
  AutomationTrigger,
  FolderRecord,
  VaultFileRecord,
} from '../lib/types';
import {
  createAutomationRule,
  deleteAutomationRule,
  executeAutomationRule,
  toggleAutomationRule,
} from '../lib/intelligenceService';
import { formatRelativeDate } from '../lib/validation';

interface AutomationsViewProps {
  files: VaultFileRecord[];
  folders: FolderRecord[];
  rules: AutomationRuleRecord[];
  executions: AutomationExecutionRecord[];
  aiConsent: boolean;
  onRefreshWorkspace: () => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const TRIGGER_LABELS: Record<AutomationTrigger, string> = {
  on_upload: 'When any file is uploaded',
  on_pdf_upload: 'When a PDF is uploaded',
  on_image_upload: 'When an image is uploaded',
  manual: 'Manual trigger only',
};

const ACTION_OPTIONS: Array<{ value: AutomationActionType; label: string }> = [
  { value: 'security_scan', label: 'Run Security Scan' },
  { value: 'extract_ocr', label: 'Extract OCR Text' },
  { value: 'ai_summarize', label: 'AI Summarize & Classify' },
  { value: 'auto_tag', label: 'Auto-Tag Document' },
  { value: 'auto_organize_folder', label: 'Move to Folder' },
  { value: 'create_backup', label: 'Create Backup Snapshot' },
  { value: 'notify', label: 'Send Notification' },
];

export const AutomationsView: React.FC<AutomationsViewProps> = ({
  files,
  folders,
  rules,
  executions,
  aiConsent,
  onRefreshWorkspace,
  onToast,
}) => {
  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const activeFolders = useMemo(() => folders.filter((f) => !f.isTrashed), [folders]);

  const [showBuilder, setShowBuilder] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [trigger, setTrigger] = useState<AutomationTrigger>('on_pdf_upload');
  const [selectedActions, setSelectedActions] = useState<AutomationActionType[]>([
    'security_scan',
    'ai_summarize',
    'notify',
  ]);
  const [targetFolderId, setTargetFolderId] = useState('');
  const [saving, setSaving] = useState(false);
  const [runFileId, setRunFileId] = useState<string>(activeFiles[0]?.id || '');
  const [runningRuleId, setRunningRuleId] = useState<string | null>(null);

  const toggleAction = (action: AutomationActionType) => {
    setSelectedActions((prev) =>
      prev.includes(action) ? prev.filter((a) => a !== action) : [...prev, action],
    );
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      onToast('Rule name is required.', 'error');
      return;
    }
    if (selectedActions.length === 0) {
      onToast('Select at least one action.', 'error');
      return;
    }
    setSaving(true);
    try {
      await createAutomationRule({
        name,
        description,
        trigger,
        actions: selectedActions,
        targetFolderId: selectedActions.includes('auto_organize_folder') ? targetFolderId : '',
      });
      setName('');
      setDescription('');
      setShowBuilder(false);
      onRefreshWorkspace();
      onToast('Automation rule created.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to create rule.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (rule: AutomationRuleRecord) => {
    try {
      await toggleAutomationRule(rule.id, !rule.enabled);
      onRefreshWorkspace();
      onToast(`Rule "${rule.name}" ${rule.enabled ? 'paused' : 'resumed'}.`, 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update rule.', 'error');
    }
  };

  const handleDelete = async (ruleId: string) => {
    try {
      await deleteAutomationRule(ruleId);
      onRefreshWorkspace();
      onToast('Automation rule deleted.', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete rule.', 'error');
    }
  };

  const handleRunNow = async (rule: AutomationRuleRecord, fileId?: string) => {
    const file = activeFiles.find((f) => f.id === (fileId || runFileId));
    if (!file) {
      onToast('Select a file to run this workflow on.', 'info');
      return;
    }
    setRunningRuleId(rule.id);
    try {
      const exec = await executeAutomationRule(rule, file, aiConsent);
      onRefreshWorkspace();
      onToast(
        `Workflow "${rule.name}" finished (${exec.status}) on "${file.name}".`,
        exec.status === 'failed' ? 'error' : 'success',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Execution failed.', 'error');
    } finally {
      setRunningRuleId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Workflow className="h-6 w-6 text-sky-400" />
            AI Workflow Automation
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Chain security scanning, OCR extraction, AI summarization, auto-tagging, backups, and notifications automatically when files arrive or on demand.
          </p>
        </div>
        <button
          onClick={() => setShowBuilder((v) => !v)}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
        >
          <Plus className="h-3.5 w-3.5" /> New Rule
        </button>
      </div>

      {/* Rule Builder */}
      {showBuilder && (
        <form
          onSubmit={handleCreate}
          className="space-y-4 rounded-2xl border border-sky-500/40 bg-white p-5 dark:bg-[#0B122E]"
        >
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">Create Automation Rule</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Rule name (e.g., PDF Security & Summary)"
              className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
            />
            <select
              value={trigger}
              onChange={(e) => setTrigger(e.target.value as AutomationTrigger)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
            >
              {(Object.keys(TRIGGER_LABELS) as AutomationTrigger[]).map((t) => (
                <option key={t} value={t}>{TRIGGER_LABELS[t]}</option>
              ))}
            </select>
          </div>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional description..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
          />

          <div>
            <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
              Actions to Execute
            </div>
            <div className="flex flex-wrap gap-2">
              {ACTION_OPTIONS.map((opt) => {
                const active = selectedActions.includes(opt.value);
                return (
                  <button
                    type="button"
                    key={opt.value}
                    onClick={() => toggleAction(opt.value)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                      active
                        ? 'border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300'
                        : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {selectedActions.includes('auto_organize_folder') && (
            <select
              value={targetFolderId}
              onChange={(e) => setTargetFolderId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
            >
              <option value="">Choose destination folder...</option>
              {activeFolders.map((fld) => (
                <option key={fld.id} value={fld.id}>{fld.name}</option>
              ))}
            </select>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowBuilder(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Rule
            </button>
          </div>
        </form>
      )}

      {/* Manual target file selector */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0B122E]">
        <span className="text-xs font-semibold text-slate-500">Target file for manual run:</span>
        <select
          value={runFileId}
          onChange={(e) => setRunFileId(e.target.value)}
          className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm text-slate-900 dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
        >
          {activeFiles.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </div>

      {/* Rules list */}
      <div className="grid gap-4 lg:grid-cols-2">
        {rules.length === 0 ? (
          <div className="col-span-full flex h-44 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white text-center dark:border-slate-700 dark:bg-[#0B122E]">
            <Workflow className="h-9 w-9 text-slate-400" />
            <p className="mt-2.5 text-sm text-slate-500">No automation rules yet. Create one to automate file security and AI processing.</p>
          </div>
        ) : (
          rules.map((rule) => (
            <div
              key={rule.id}
              className={`rounded-2xl border bg-white p-5 dark:bg-[#0B122E] ${
                rule.enabled ? 'border-slate-200 dark:border-slate-800' : 'border-slate-200/70 opacity-70 dark:border-slate-800/70'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">{rule.name}</h3>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                        rule.enabled
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {rule.enabled ? 'Active' : 'Paused'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-sky-600 dark:text-sky-400">{TRIGGER_LABELS[rule.trigger]}</p>
                  {rule.description && (
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{rule.description}</p>
                  )}
                </div>
                <span className="shrink-0 text-[11px] tabular-nums text-slate-500">
                  {rule.runCount} run(s)
                </span>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {rule.actions.map((a) => (
                  <span key={a} className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {ACTION_OPTIONS.find((o) => o.value === a)?.label || a}
                  </span>
                ))}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <button
                  onClick={() => handleRunNow(rule)}
                  disabled={runningRuleId === rule.id || !runFileId}
                  className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
                >
                  {runningRuleId === rule.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
                  Run Now
                </button>
                <button
                  onClick={() => handleToggle(rule)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {rule.enabled ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {rule.enabled ? 'Pause' : 'Resume'}
                </button>
                <button
                  onClick={() => handleDelete(rule.id)}
                  className="ml-auto rounded-xl border border-slate-200 p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:hover:bg-rose-500/10"
                  aria-label="Delete rule"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Execution History */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E]">
        <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
          Execution History ({executions.length})
        </h2>
        {executions.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500">No workflow runs recorded yet.</p>
        ) : (
          <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
            {executions.map((ex) => {
              const matchingRule = rules.find((r) => r.id === ex.ruleId);
              return (
                <div key={ex.id} className="rounded-xl border border-slate-200 p-3 text-xs dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {ex.status === 'completed' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      ) : (
                        <AlertCircle className={`h-4 w-4 ${ex.status === 'failed' ? 'text-rose-500' : 'text-amber-500'}`} />
                      )}
                      <span className="font-semibold text-slate-900 dark:text-white">{ex.ruleName}</span>
                      <span className="text-slate-500">on {ex.filename}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-[10px] text-slate-500">
                        <Clock className="h-3 w-3" /> {formatRelativeDate(ex.createdAt)}
                      </span>
                      {ex.status !== 'completed' && matchingRule && (
                        <button
                          onClick={() => handleRunNow(matchingRule, ex.fileId)}
                          className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300"
                        >
                          <RotateCw className="h-2.5 w-2.5" /> Retry
                        </button>
                      )}
                    </div>
                  </div>
                  <ul className="mt-2 space-y-0.5 pl-6 text-[11px] text-slate-600 dark:text-slate-400">
                    {ex.stepsLog.map((step, i) => (
                      <li key={i}>• {step}</li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
