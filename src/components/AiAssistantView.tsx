import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Send, Trash2, FileText, MessageSquare } from 'lucide-react';
import type { AiChatMessage } from '../types/vault.ts';
import { authFetch } from '../lib/firebase.ts';
import { formatBytes, formatRelativeTime } from '../lib/format.ts';

interface AiAssistantViewProps {
  aiConsentGranted: boolean;
  onGrantAiConsent: () => Promise<void>;
  onSelectFile: (fileId: number) => void;
  onNotify: (kind: 'success' | 'error' | 'info', title: string) => void;
}

const SUGGESTED_QUESTIONS = [
  'How much storage have I used?',
  'Find my recently uploaded files',
  'Summarize the main types of documents in my vault',
  'How should I organize my folders?',
];

export function AiAssistantView({
  aiConsentGranted,
  onGrantAiConsent,
  onSelectFile,
  onNotify,
}: AiAssistantViewProps) {
  const [messages, setMessages] = useState<AiChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await authFetch('/api/ai/chat');
        const data = await res.json();
        if (active && res.ok) setMessages(data.messages || []);
      } catch {
        // Ignore silent load error
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setInput('');
    setSending(true);
    try {
      const res = await authFetch('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ message: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Assistant request failed.');
      setMessages((prev) => [...prev, data.userMessage, data.assistantMessage]);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleClear = async () => {
    try {
      const res = await authFetch('/api/ai/chat', { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed');
      setMessages([]);
      onNotify('info', 'Conversation cleared.');
    } catch {
      onNotify('error', 'Unable to clear conversation.');
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-140px)] min-h-[520px] rounded-xl bg-white dark:bg-[#111827] border border-[#E5E8EE] dark:border-[#1F2937] overflow-hidden">
      {/* Header */}
      <div className="px-6 py-4 border-b border-[#E5E8EE] dark:border-[#1F2937] flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-semibold">CLOUDVAULT assistant</h1>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            Private to your account · Answers questions using only your vault metadata and indexed documents
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={() => void handleClear()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] text-xs text-[#475569] dark:text-[#CBD5E1] hover:text-[#DC2626] whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear chat</span>
          </button>
        )}
      </div>

      {/* Consent Gate */}
      {!aiConsentGranted ? (
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="max-w-md text-center space-y-4">
            <MessageSquare className="w-8 h-8 text-[#2B50EC] dark:text-[#5B7CFA] mx-auto" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold">Enable AI assistant access</h2>
            <p className="text-sm text-[#64748B] dark:text-[#94A3B8] leading-relaxed">
              Before chatting, grant permission for CLOUDVAULT SM to send your storage summary and non-encrypted indexed metadata to our server-side AI service. End-to-end encrypted file contents are never shared.
            </p>
            <button
              type="button"
              onClick={() => void onGrantAiConsent()}
              className="px-5 py-2.5 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-sm font-medium"
            >
              Enable AI assistant
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Message Stream */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {loading ? (
              <div className="space-y-3 animate-pulse">
                <div className="h-12 w-2/3 rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B]" />
                <div className="h-12 w-1/2 ml-auto rounded-lg bg-[#F1F5F9] dark:bg-[#1E293B]" />
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto space-y-5">
                <div className="space-y-1.5">
                  <h2 className="font-display text-lg font-semibold">Ask about your vault</h2>
                  <p className="text-sm text-[#64748B] dark:text-[#94A3B8]">
                    Locate files, inspect storage usage, or get recommendations for organizing your folders.
                  </p>
                </div>
                <div className="grid sm:grid-cols-2 gap-2.5 w-full">
                  {SUGGESTED_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendMessage(q)}
                      className="p-3 rounded-lg border border-[#E5E8EE] dark:border-[#1F2937] bg-[#F8FAFC] dark:bg-[#0D131F] hover:border-[#2B50EC] text-left text-xs text-[#334155] dark:text-[#CBD5E1] transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-2xl rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-[#2B50EC] text-white'
                        : 'bg-[#F4F6F9] dark:bg-[#1A2232] text-[#0F172A] dark:text-[#F1F5F9]'
                    }`}
                  >
                    {msg.content}
                  </div>
                  {msg.referencedFiles.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2 max-w-2xl">
                      {msg.referencedFiles.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => onSelectFile(f.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#E2E6EC] dark:border-[#2A3444] bg-white dark:bg-[#0D131F] hover:border-[#2B50EC] text-xs text-[#334155] dark:text-[#CBD5E1]"
                        >
                          <FileText className="w-3 h-3 text-[#2B50EC] dark:text-[#5B7CFA]" aria-hidden="true" />
                          <span className="max-w-[200px] truncate">{f.originalName}</span>
                          <span className="font-mono text-[10px] text-[#64748B]">
                            {formatBytes(f.sizeBytes)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <span className="mt-1 text-[10px] font-mono text-[#94A3B8]">
                    {formatRelativeTime(msg.createdAt)}
                  </span>
                </div>
              ))
            )}

            {sending && (
              <div className="flex items-start">
                <div className="px-4 py-3 rounded-xl bg-[#F4F6F9] dark:bg-[#1A2232] text-xs text-[#64748B] dark:text-[#94A3B8]">
                  Thinking…
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="p-4 border-t border-[#E5E8EE] dark:border-[#1F2937] bg-[#F8FAFC] dark:bg-[#0D131F] flex gap-2.5"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about your files, storage usage, or organization…"
              className="flex-1 px-4 py-2.5 rounded-lg border border-[#D8DDE6] dark:border-[#2A3444] bg-white dark:bg-[#111827] text-sm focus:outline-none focus:ring-2 focus:ring-[#2B50EC]/25 focus:border-[#2B50EC]"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#2B50EC] hover:bg-[#2342C7] text-white text-sm font-medium disabled:opacity-50 whitespace-nowrap"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>Send</span>
            </button>
          </form>
        </>
      )}
    </div>
  );
}
