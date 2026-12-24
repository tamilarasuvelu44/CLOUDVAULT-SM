import React, { useMemo, useState } from 'react';
import {
  Bot,
  Sparkles,
  Play,
  XCircle,
  CheckCircle2,
  ShieldAlert,
  Loader2,
  Trash2,
  FileSearch,
  FolderInput,
  Star,
  Archive,
  ShieldCheck,
  AlertTriangle,
  Clock,
} from 'lucide-react';
import type {
  AgentTaskRecord,
  AgentTaskStep,
  FolderRecord,
  SecurityScanRecord,
  VaultFileRecord,
} from '../lib/types';
import { authedFetch } from '../lib/apiClient';
import { createAgentTask, deleteAgentTask, updateAgentTask } from '../lib/platformService';
import {
  createFolder,
  moveFile,
  setFileTrashed,
  toggleStarFile,
} from '../lib/vaultService';
import {
  createFileBackup,
  runFileIntelligenceAnalysis,
  scanVaultFile,
} from '../lib/intelligenceService';
import { formatRelativeDate } from '../lib/validation';

interface AiAgentViewProps {
  files: VaultFileRecord[];
  folders: FolderRecord[];
  scans: SecurityScanRecord[];
  tasks: AgentTaskRecord[];
  aiConsent: boolean;
  onTaskCreated: (task: AgentTaskRecord) => void;
  onTaskUpdated: (id: string, updates: Partial<AgentTaskRecord>) => void;
  onTaskDeleted: (id: string) => void;
  onNavigateSettings: () => void;
  onRefreshWorkspace: () => void;
  onToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

const STARTER_GOALS = [
  'Audit my vault for large unencrypted files and create a summary report',
  'Scan my most recent files for security risks and highlight suspicious items',
  'Star my top PDF or document files and organize unfiled documents',
  'Create protected recovery backups for my most important starred files',
];

function stepIcon(actionType: AgentTaskStep['actionType']) {
  switch (actionType) {
    case 'discover':
      return FileSearch;
    case 'scan':
      return ShieldCheck;
    case 'backup':
      return Archive;
    case 'star':
      return Star;
    case 'trash':
      return Trash2;
    case 'move':
      return FolderInput;
    default:
      return Sparkles;
  }
}

export const AiAgentView: React.FC<AiAgentViewProps> = ({
  files,
  folders,
  scans,
  tasks,
  aiConsent,
  onTaskCreated,
  onTaskUpdated,
  onTaskDeleted,
  onNavigateSettings,
  onRefreshWorkspace,
  onToast,
}) => {
  const [goal, setGoal] = useState('');
  const [planning, setPlanning] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const activeFiles = useMemo(() => files.filter((f) => !f.isTrashed), [files]);
  const activeFolders = useMemo(() => folders.filter((d) => !d.isTrashed), [folders]);
  const fileById = useMemo(() => new Map(activeFiles.map((f) => [f.id, f])), [activeFiles]);

  const handlePlan = async (e?: React.FormEvent, presetGoal?: string) => {
    e?.preventDefault();
    const text = (presetGoal ?? goal).trim();
    if (!text) return;
    if (!aiConsent) {
      setError('Enable AI Document Analysis consent in Settings to run the AI Agent planner.');
      return;
    }
    setError('');
    setPlanning(true);
    try {
      const res = await authedFetch('/api/ai/agent', {
        method: 'POST',
        body: JSON.stringify({
          goal: text,
          files: activeFiles.slice(0, 40).map((f) => ({
            id: f.id,
            name: f.name,
            category: f.category,
            sizeBytes: f.sizeBytes,
            folderId: f.folderId,
            isStarred: f.isStarred,
            isEncrypted: f.isEncrypted,
            aiCategory: f.aiCategory,
          })),
          folders: activeFolders.slice(0, 30).map((d) => ({ id: d.id, name: d.name })),
          scans: scans.slice(0, 40).map((s) => ({
            fileId: s.fileId,
            status: s.status,
            riskScore: s.riskScore,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Agent planning failed.');

      const task = await createAgentTask({
        goal: text,
        planSummary: String(data.planSummary || ''),
        steps: Array.isArray(data.steps) ? data.steps : [],
      });
      onTaskCreated(task);
      setGoal('');
      onToast('Agent plan ready. Review steps and approve to execute.', 'info');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create agent plan.');
    } finally {
      setPlanning(false);
    }
  };

  const handleApproveAndRun = async (task: AgentTaskRecord) => {
    setExecutingId(task.id);
    const updatedSteps: AgentTaskStep[] = task.steps.map((s) => ({ ...s, status: 'approved' }));
    const logLines: string[] = [];
    let failedCount = 0;

    try {
      await updateAgentTask(task.id, { status: 'running', steps: updatedSteps, resultReport: '' });
      onTaskUpdated(task.id, { status: 'running', steps: updatedSteps });

      for (let i = 0; i < updatedSteps.length; i++) {
        const step = updatedSteps[i];
        const target = step.targetFileId ? fileById.get(step.targetFileId) : undefined;
        try {
          if (step.actionType === 'discover') {
            step.output = `Indexed ${activeFiles.length} active file(s), ${activeFolders.length} folder(s), and ${scans.length} scan report(s).`;
            step.status = 'completed';
          } else if (step.actionType === 'report') {
            const encrypted = activeFiles.filter((f) => f.isEncrypted).length;
            const highRisk = scans.filter((s) => s.status === 'high_risk' || s.status === 'quarantined').length;
            step.output = `Vault Snapshot: ${activeFiles.length} files (${encrypted} AES-256-GCM encrypted), ${highRisk} flagged security items.`;
            step.status = 'completed';
          } else if (step.actionType === 'star') {
            if (!target) throw new Error('Target file not found.');
            await toggleStarFile(target.id, true);
            step.output = `Starred "${target.name}".`;
            step.status = 'completed';
          } else if (step.actionType === 'trash') {
            if (!target) throw new Error('Target file not found.');
            await setFileTrashed(target, true);
            step.output = `Moved "${target.name}" to Trash.`;
            step.status = 'completed';
          } else if (step.actionType === 'backup') {
            if (!target) throw new Error('Target file not found.');
            await createFileBackup(target, 'AI Agent Snapshot', 90);
            step.output = `Created 90-day Recovery Vault backup for "${target.name}".`;
            step.status = 'completed';
          } else if (step.actionType === 'move') {
            if (!target) throw new Error('Target file not found.');
            const folderName = step.targetFolderName.trim() || 'Organized';
            let folder = activeFolders.find((d) => d.name.toLowerCase() === folderName.toLowerCase());
            if (!folder) {
              folder = await createFolder(folderName, 'root');
            }
            await moveFile(target.id, folder.id, target.name);
            step.output = `Moved "${target.name}" to folder "${folder.name}".`;
            step.status = 'completed';
          } else if (step.actionType === 'scan') {
            const targets = target ? [target] : activeFiles.filter((f) => !f.isEncrypted).slice(0, 3);
            if (targets.length === 0) throw new Error('No unencrypted files available to scan.');
            const outcomes: string[] = [];
            for (const f of targets) {
              const res = await scanVaultFile(f);
              outcomes.push(`${f.name}: ${res.status}`);
            }
            step.output = `Scanned ${targets.length} file(s): ${outcomes.join('; ')}`;
            step.status = 'completed';
          } else if (step.actionType === 'summarize') {
            if (!target) throw new Error('Target file not found.');
            if (target.isEncrypted) throw new Error('Cannot auto-summarize AES-encrypted file without passphrase.');
            const intel = await runFileIntelligenceAnalysis(target);
            step.output = `Analyzed "${target.name}" (${intel.documentType}): ${intel.summary.slice(0, 180)}`;
            step.status = 'completed';
          }
          logLines.push(`Step ${i + 1} [OK]: ${step.output}`);
        } catch (stepErr) {
          failedCount += 1;
          step.status = 'failed';
          step.output = stepErr instanceof Error ? stepErr.message : 'Step execution failed.';
          logLines.push(`Step ${i + 1} [FAILED]: ${step.output}`);
        }
      }

      const finalStatus = failedCount === updatedSteps.length && updatedSteps.length > 0 ? 'failed' : 'completed';
      const report = logLines.join('\n');
      await updateAgentTask(task.id, { status: finalStatus, steps: updatedSteps, resultReport: report });
      onTaskUpdated(task.id, { status: finalStatus, steps: updatedSteps, resultReport: report });
      onRefreshWorkspace();
      onToast(
        finalStatus === 'completed'
          ? `Agent task finished (${updatedSteps.length - failedCount}/${updatedSteps.length} steps succeeded).`
          : 'Agent task failed. Check step outputs below.',
        finalStatus === 'completed' ? 'success' : 'error',
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to execute agent task.', 'error');
    } finally {
      setExecutingId(null);
    }
  };

  const handleCancel = async (task: AgentTaskRecord) => {
    const skippedSteps: AgentTaskStep[] = task.steps.map((s) => ({ ...s, status: 'skipped' }));
    try {
      await updateAgentTask(task.id, {
        status: 'cancelled',
        steps: skippedSteps,
        resultReport: 'Cancelled by user before execution.',
      });
      onTaskUpdated(task.id, {
        status: 'cancelled',
        steps: skippedSteps,
        resultReport: 'Cancelled by user before execution.',
      });
      onToast('Agent plan cancelled.', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to cancel task.', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteAgentTask(id);
      onTaskDeleted(id);
      onToast('Task record deleted.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to delete task.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
          <Bot className="h-6 w-6 text-sky-400" />
          AI Agent
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Natural-language multi-step planning with a mandatory human approval gate for vault changes.
        </p>
      </div>

      {!aiConsent && (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-sm text-amber-800 dark:text-amber-200">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
            <span>AI Document Analysis consent is currently disabled. Enable it in Settings to plan tasks.</span>
          </div>
          <button
            onClick={onNavigateSettings}
            className="shrink-0 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
          >
            Open Settings
          </button>
        </div>
      )}

      {/* Goal Composer */}
      <form
        onSubmit={handlePlan}
        className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] space-y-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            maxLength={800}
            placeholder="Describe a cloud task (e.g., 'Scan recent uploads and back up my starred PDFs')..."
            className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-[#070D24] dark:text-white"
          />
          <button
            type="submit"
            disabled={planning || !goal.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 px-5 py-3 text-sm font-semibold text-white transition hover:bg-sky-400 disabled:opacity-50"
          >
            {planning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            Generate Plan
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {STARTER_GOALS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => handlePlan(undefined, preset)}
              disabled={planning}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600 transition hover:border-sky-400 hover:text-sky-500 dark:border-slate-700 dark:bg-[#070D24] dark:text-slate-300"
            >
              {preset}
            </button>
          ))}
        </div>
        {error && (
          <p className="text-xs font-medium text-rose-500 flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5" /> {error}
          </p>
        )}
      </form>

      {/* Tasks */}
      <div className="space-y-4">
        {tasks.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center dark:border-slate-700 dark:bg-[#0B122E]/60">
            <Bot className="mx-auto h-10 w-10 text-slate-400" />
            <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-300">No AI Agent plans yet.</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              No destructive or file-modifying step ever runs until you click Approve & Execute.
            </p>
          </div>
        ) : (
          tasks.map((task) => {
            const isRunning = executingId === task.id || task.status === 'running';
            return (
              <div
                key={task.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0B122E] space-y-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-semibold uppercase tracking-wide ${
                          task.status === 'completed'
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : task.status === 'awaiting_approval'
                              ? 'bg-amber-500/15 text-amber-500'
                              : task.status === 'running'
                                ? 'bg-sky-500/15 text-sky-400'
                                : task.status === 'cancelled'
                                  ? 'bg-slate-500/15 text-slate-400'
                                  : 'bg-rose-500/15 text-rose-500'
                        }`}
                      >
                        {task.status.replace('_', ' ')}
                      </span>
                      {task.createdAt && (
                        <span className="text-xs text-slate-400 inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" /> {formatRelativeDate(task.createdAt)}
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">{task.goal}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{task.planSummary}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {task.status === 'awaiting_approval' && (
                      <>
                        <button
                          onClick={() => handleApproveAndRun(task)}
                          disabled={isRunning}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                        >
                          {isRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                          Approve & Execute
                        </button>
                        <button
                          onClick={() => handleCancel(task)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Cancel
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => handleDelete(task.id)}
                      title="Delete task"
                      className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-rose-400 dark:hover:bg-slate-800"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Step Checklist */}
                <div className="space-y-2">
                  {task.steps.map((step, idx) => {
                    const Icon = stepIcon(step.actionType);
                    return (
                      <div
                        key={idx}
                        className="flex flex-col gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#070D24]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-sm text-slate-800 dark:text-slate-200">
                            <span className="font-mono text-xs text-slate-400">{idx + 1}.</span>
                            <Icon className="h-4 w-4 text-sky-400 shrink-0" />
                            <span>{step.label}</span>
                            {step.sensitive && (
                              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-500">
                                Approval Required
                              </span>
                            )}
                          </div>
                          <span className="text-xs font-medium capitalize shrink-0 flex items-center gap-1 text-slate-500 dark:text-slate-400">
                            {step.status === 'completed' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                            {step.status === 'failed' && <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />}
                            {step.status}
                          </span>
                        </div>
                        {step.output && (
                          <p className="pl-6 text-xs text-slate-600 dark:text-slate-400">{step.output}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
