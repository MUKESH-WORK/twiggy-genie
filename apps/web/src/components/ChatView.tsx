import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Flame,
  RotateCcw,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Square,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import type { ChatMessage, ToolTraceEntry, UserProfile } from '../types';

interface Props {
  profile: UserProfile;
  messages: ChatMessage[];
  streaming: boolean;
  liveTools: ToolTraceEntry[];
  onSend: (text: string) => void;
  onCancel?: () => void;
  onRetry?: () => void;
  onDismissError?: () => void;
  error: string | null;
  isGuest?: boolean;
}

const STARTERS = [
  {
    icon: UtensilsCrossed,
    title: 'Find a safe spot',
    prompt: 'Find one open restaurant that fits my diet and budget',
  },
  {
    icon: Flame,
    title: 'Something spicy',
    prompt: 'Suggest something spicy under ₹350 that fits my diet',
  },
  {
    icon: Clock,
    title: 'Quick delivery',
    prompt: 'What can arrive fastest within my budget right now?',
  },
  {
    icon: ShoppingBag,
    title: 'Check my cart',
    prompt: 'Show my current cart and check if it is inside my budget',
  },
];

function ToolPill({ entry }: { entry: ToolTraceEntry }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-sm border theme-card overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-1.5 flex items-center gap-2 text-[11.5px] font-mono hover:opacity-85 transition"
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 theme-text-muted shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 theme-text-muted shrink-0" />
        )}
        <Sparkles className="w-3 h-3 text-brand shrink-0" />
        <span className="font-bold">{entry.name}</span>
        <span
          className={`ml-auto px-1.5 py-0.5 rounded-sm text-[10px] font-semibold ${
            entry.isError
              ? 'theme-danger'
              : entry.result
                ? 'theme-pill-safe'
                : 'theme-pill-muted'
          }`}
        >
          {entry.isError ? 'Blocked' : entry.result ? 'Done' : 'Working'}
        </span>
      </button>
      {open && (
        <div className="px-3 py-2 border-t theme-border theme-bg text-[11px] font-mono theme-text-muted space-y-1.5 overflow-x-auto">
          <div>
            <span className="font-bold">input:</span> <span>{JSON.stringify(entry.args)}</span>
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

export function ChatView({
  profile,
  messages,
  streaming,
  liveTools,
  onSend,
  onCancel,
  onRetry,
  onDismissError,
  error,
  isGuest,
}: Props) {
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
    <main className="flex-1 flex flex-col h-full min-w-0 theme-surface relative">
      {/* Crisp Top Bar */}
      <header className="h-[60px] px-6 border-b theme-header flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--safe)' }} />
          <span className="font-semibold text-sm">Genie Assistant</span>
          <span className="hidden sm:inline text-xs theme-text-muted">
            · {profile.city} · <span className="capitalize">{profile.diet}</span> · ₹{profile.budget}
          </span>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-sm theme-pill-safe">
          <ShieldCheck className="w-3.5 h-3.5" />
          {isGuest ? 'Guest · protected' : 'Protected'}
        </span>
      </header>

      {/* Conversation Area */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6 theme-hero-glow">
        <div className="max-w-3xl mx-auto space-y-5 h-full">
          {messages.length === 0 && !streaming ? (
            <div className="min-h-full flex flex-col justify-center py-6 space-y-8 animate-in">
              <div className="space-y-3 max-w-xl">
                <div className="flex items-center gap-3">
                  <BrandLogo size={46} />
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-sm theme-pill-saffron">
                    <Sparkles className="w-3.5 h-3.5" />
                    Your personal food assistant
                  </span>
                </div>
                <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight leading-[1.06] text-balance">
                  What are you craving in{' '}
                  <span className="text-brand">{profile.city}</span> today?
                </h1>
                <p className="text-sm sm:text-base theme-text-muted leading-relaxed">
                  Genie picks dishes matching your{' '}
                  <strong className="capitalize">{profile.diet}</strong> preference
                  {profile.allergens.length > 0
                    ? `, skips ${profile.allergens.map((a) => a.replace('_', ' ')).join(', ')}`
                    : ''}
                  , keeps your <strong>₹{profile.budget}</strong> budget, and always asks before
                  placing an order.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                {STARTERS.map(({ icon: Icon, title, prompt }) => (
                  <button
                    key={title}
                    type="button"
                    onClick={() => onSend(prompt)}
                    className="theme-prompt-card text-left rounded-sm p-4 flex items-start gap-3"
                  >
                    <div className="w-8 h-8 rounded-sm btn-saffron-soft grid place-items-center shrink-0 mt-0.5">
                      <Icon className="w-4 h-4 text-brand" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm font-semibold">{title}</div>
                      <div className="text-xs theme-text-muted leading-snug">{prompt}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex justify-end animate-in">
                  <div className="max-w-[78%] rounded-sm theme-bubble-user px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap font-medium">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="space-y-2 max-w-[92%] animate-in">
                  {msg.toolCalls && msg.toolCalls.length > 0 && (
                    <div className="space-y-1.5 max-w-lg">
                      {msg.toolCalls.map((tc) => (
                        <ToolPill key={tc.id} entry={tc} />
                      ))}
                    </div>
                  )}
                  <div className="rounded-sm theme-bubble-ai px-4 py-3.5 text-sm leading-relaxed whitespace-pre-wrap">
                    {msg.content}
                  </div>
                </div>
              ),
            )
          )}

          {streaming && (
            <div className="space-y-2 max-w-[92%] animate-in" role="status" aria-live="polite">
              {liveTools.length > 0 && (
                <div className="space-y-1.5 max-w-lg">
                  {liveTools.map((tc) => (
                    <ToolPill key={tc.id} entry={tc} />
                  ))}
                </div>
              )}
              <div className="inline-flex items-center gap-2 rounded-sm border theme-card px-4 py-2.5 text-xs theme-text-muted">
                <span className="inline-flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full logo-saffron thinking-dot" />
                  <span className="w-1.5 h-1.5 rounded-full logo-saffron thinking-dot" />
                  <span className="w-1.5 h-1.5 rounded-full logo-saffron thinking-dot" />
                </span>
                <span>
                  {liveTools.length > 0 ? 'Checking catalog & safety rules…' : 'Genie is thinking…'}
                </span>
                {onCancel && (
                  <button
                    type="button"
                    onClick={onCancel}
                    className="ml-2 inline-flex items-center gap-1 px-2 py-1 rounded-sm theme-btn-ghost text-[11px] font-semibold"
                    aria-label="Cancel current Genie request"
                  >
                    <Square className="w-3 h-3" />
                    Cancel
                  </button>
                )}
              </div>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-sm theme-danger px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2"
            >
              <span>{error}</span>
              <div className="flex items-center gap-2 shrink-0">
                {onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm bg-background border border-border text-foreground font-semibold hover:bg-secondary transition"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Retry
                  </button>
                )}
                {onDismissError && (
                  <button
                    type="button"
                    onClick={onDismissError}
                    aria-label="Dismiss error"
                    className="p-1 rounded-sm hover:opacity-75 transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>
      </div>

      {/* Crisp Composer */}
      <div className="px-5 sm:px-8 pb-5 pt-3 border-t theme-border theme-bg shrink-0">
        <div className="max-w-3xl mx-auto">
          <div className="theme-composer flex items-center gap-2 rounded-sm px-3.5 py-2">
            <label htmlFor="genie-chat-input" className="sr-only">
              Message Genie
            </label>
            <input
              id="genie-chat-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submit();
                }
              }}
              placeholder="Ask Genie for dishes, adjust spice, or preview your cart…"
              className="flex-1 bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-ring/30 rounded-sm px-1 text-sm py-1.5 min-w-0"
              style={{ color: 'var(--foreground)' }}
              disabled={streaming}
            />
            {streaming && onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex items-center gap-1.5 rounded-sm theme-btn-ghost px-3.5 py-2 text-xs font-semibold transition"
              >
                <Square className="w-3.5 h-3.5" />
                Stop
              </button>
            ) : (
              <button
                type="button"
                disabled={streaming || !draft.trim()}
                onClick={submit}
                className="inline-flex items-center gap-1.5 rounded-sm btn-saffron px-4 py-2 text-xs font-semibold transition disabled:opacity-45"
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            )}
          </div>
          <p className="text-[11px] text-center theme-text-muted mt-2">
            Genie always shows your full order and asks before placing anything.
          </p>
        </div>
      </div>
    </main>
  );
}
