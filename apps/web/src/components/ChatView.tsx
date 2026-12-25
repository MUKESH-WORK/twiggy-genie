import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Send, Sparkles, Terminal } from 'lucide-react';
import type { ChatMessage, ToolTraceEntry, UserProfile } from '../types';

interface Props {
  profile: UserProfile;
  messages: ChatMessage[];
  streaming: boolean;
  liveTools: ToolTraceEntry[];
  onSend: (text: string) => void;
  error: string | null;
}

const STARTERS = [
  'Find one open restaurant that fits my diet and budget',
  'Suggest something spicy under ₹350 without violating my allergies',
  'Show my current cart and check if it is inside my budget',
  'Preview my order — do not place it yet',
];

function ToolPill({ entry }: { entry: ToolTraceEntry }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-line bg-white overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-1.5 flex items-center gap-2 text-[11.5px] font-mono hover:bg-cream/60 transition"
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-muted shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-muted shrink-0" />
        )}
        <Terminal className="w-3 h-3 text-saffron shrink-0" />
        <span className="font-semibold text-ink">{entry.name}</span>
        <span
          className={`ml-auto px-1.5 py-0.5 rounded text-[10px] ${
            entry.isError
              ? 'bg-saffron-soft text-saffron'
              : entry.result
                ? 'bg-sage-soft text-sage'
                : 'bg-sand text-muted'
          }`}
        >
          {entry.isError ? 'BLOCKED' : entry.result ? 'OK' : 'RUNNING'}
        </span>
      </button>
      {open && (
        <div className="px-3 py-2 border-t border-line bg-cream/60 text-[11px] font-mono text-muted space-y-1.5 overflow-x-auto">
          <div>
            <span className="text-ink font-semibold">args:</span>{' '}
            <span>{JSON.stringify(entry.args)}</span>
          </div>
          {entry.result && (
            <pre className="whitespace-pre-wrap break-words text-[10.5px] max-h-40 overflow-y-auto">
              {JSON.stringify(entry.result, null, 2)}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

export function ChatView({ profile, messages, streaming, liveTools, onSend, error }: Props) {
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, liveTools.length, streaming]);

  const submit = () => {
    const trimmed = draft.trim();
    if (!trimmed || streaming) return;
    setDraft('');
    onSend(trimmed);
  };

  return (
    <main className="flex-1 flex flex-col h-full min-w-0 bg-cream">
      {/* Top Bar */}
      <header className="h-[60px] px-6 border-b border-line flex items-center justify-between bg-cream/90 shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-2 rounded-full bg-sage" />
          <span className="font-semibold text-sm">Genie Assistant</span>
          <span className="hidden sm:inline text-xs text-muted">
            · {profile.city} · {profile.diet}
          </span>
        </div>
        <div className="text-[11px] font-mono text-muted">MCP Streamable HTTP · 8 tools</div>
      </header>

      {/* Scrollable Conversation */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6">
        <div className="max-w-3xl mx-auto space-y-5">
          {messages.length === 0 && !streaming ? (
            <div className="pt-8 sm:pt-14 pb-6 space-y-6 animate-in">
              <div className="space-y-2.5 max-w-xl">
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-saffron bg-saffron-soft px-3 py-1 rounded-full">
                  <Sparkles className="w-3.5 h-3.5" /> Safety-first AI ordering
                </div>
                <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight leading-[1.12] text-balance">
                  What are you craving in {profile.city} today?
                </h1>
                <p className="text-sm text-muted leading-relaxed">
                  Your <strong>{profile.diet}</strong> diet
                  {profile.allergens.length > 0
                    ? `, ${profile.allergens.join(', ')} restrictions`
                    : ''}
                  , and <strong>₹{profile.budget}</strong> budget are enforced on every tool call.
                  Genie will always ask before placing an order.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {STARTERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => onSend(s)}
                    className="text-left rounded-2xl border border-line bg-white hover:border-saffron/50 hover:shadow-soft px-4 py-3 text-sm text-ink transition"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex justify-end animate-in">
                  <div className="max-w-[78%] rounded-2xl rounded-br-md bg-ink text-cream px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="space-y-2.5 max-w-[92%] animate-in">
                  {msg.toolCalls && msg.toolCalls.length > 0 && (
                    <div className="space-y-1.5 max-w-lg">
                      {msg.toolCalls.map((tc) => (
                        <ToolPill key={tc.id} entry={tc} />
                      ))}
                    </div>
                  )}
                  <div className="rounded-2xl rounded-tl-md bg-white border border-line shadow-soft px-4 py-3.5 text-sm leading-relaxed whitespace-pre-wrap text-ink">
                    {msg.content}
                  </div>
                  {(msg.model || msg.estimatedCostUsd !== undefined) && (
                    <div className="flex items-center gap-3 text-[10.5px] font-mono text-muted px-1 tabular">
                      {msg.model && <span>{msg.model}</span>}
                      {msg.toolCalls.length > 0 && (
                        <span>
                          {msg.toolCalls.length} tool call{msg.toolCalls.length === 1 ? '' : 's'}
                        </span>
                      )}
                      {typeof msg.estimatedCostUsd === 'number' && (
                        <span>${msg.estimatedCostUsd.toFixed(4)}</span>
                      )}
                    </div>
                  )}
                </div>
              ),
            )
          )}

          {streaming && (
            <div className="space-y-2.5 max-w-[92%] animate-in">
              {liveTools.length > 0 && (
                <div className="space-y-1.5 max-w-lg">
                  {liveTools.map((tc) => (
                    <ToolPill key={tc.id} entry={tc} />
                  ))}
                </div>
              )}
              <div className="inline-flex items-center gap-1.5 rounded-2xl bg-white border border-line px-4 py-3 text-xs text-muted shadow-soft">
                <span className="w-1.5 h-1.5 rounded-full bg-saffron thinking-dot" />
                <span className="w-1.5 h-1.5 rounded-full bg-saffron thinking-dot" />
                <span className="w-1.5 h-1.5 rounded-full bg-saffron thinking-dot" />
                <span className="ml-1.5">
                  {liveTools.length > 0 ? 'Running MCP tools…' : 'Genie is thinking…'}
                </span>
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-saffron-soft border border-saffron/25 px-4 py-2.5 text-xs text-saffron">
              {error}
            </div>
          )}
          <div ref={endRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="px-5 sm:px-8 pb-5 pt-2 shrink-0">
        <div className="max-w-3xl mx-auto">
          <div className="flex items-center gap-2 rounded-2xl border border-line bg-white shadow-float px-4 py-2 focus-within:border-saffron transition">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder="Ask Genie to find dishes, swap spice level, or preview your cart…"
              className="flex-1 bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-saffron/30 rounded-lg px-1 text-sm py-1.5 min-w-0"
              disabled={streaming}
            />
            <button
              type="button"
              disabled={streaming || !draft.trim()}
              onClick={submit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-saffron hover:bg-saffron-dark text-white px-4 py-2 text-xs font-semibold transition disabled:opacity-45"
            >
              <Send className="w-3.5 h-3.5" />
              Send
            </button>
          </div>
          <p className="text-[11px] text-center text-muted mt-2">
            Untrusted catalog descriptions are isolated. Orders always wait for explicit approval.
          </p>
        </div>
      </div>
    </main>
  );
}
