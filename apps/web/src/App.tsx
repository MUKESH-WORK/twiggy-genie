import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Compass,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  PackageCheck,
  Plus,
  ShoppingBag,
  Sun,
  User,
  X,
} from 'lucide-react';
import { api, getStoredToken, setStoredToken, streamGenieChat } from './api';
import { AuthScreen } from './components/AuthScreen';
import { BrandLogo } from './components/BrandLogo';
import { CartPanel } from './components/CartPanel';
import { ChatView } from './components/ChatView';
import { DiscoverView } from './components/DiscoverView';
import { LandingPage } from './components/LandingPage';
import { OrdersView } from './components/OrdersView';
import { ProfileView } from './components/ProfileView';
import type {
  CartView,
  ChatMessage,
  ChatSession,
  OrderDetail,
  ProfileResponse,
  ToolTraceEntry,
} from './types';

type Tab = 'chat' | 'discover' | 'orders' | 'profile';

export default function App() {
  const [authData, setAuthData] = useState<ProfileResponse | null>(null);
  const [booting, setBooting] = useState(true);
  const [unauthView, setUnauthView] = useState<'landing' | 'login' | 'register'>('landing');
  const [tab, setTab] = useState<Tab>('chat');

  const [cart, setCart] = useState<CartView | null>(null);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [liveTools, setLiveTools] = useState<ToolTraceEntry[]>([]);
  const [chatError, setChatError] = useState<string | null>(null);
  const [lastPrompt, setLastPrompt] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const chatAbortRef = useRef<AbortController | null>(null);
  const chatTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('twiggy_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (dark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('twiggy_theme', dark ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [dark]);

  const refreshWorkspace = useCallback(async () => {
    const [c, s] = await Promise.all([api.getCart(), api.listSessions()]);
    setCart(c);
    setSessions(s.sessions);
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBooting(false);
      return;
    }
    api
      .getProfile()
      .then(async (prof) => {
        setAuthData(prof);
        await refreshWorkspace();
      })
      .catch(() => setStoredToken(null))
      .finally(() => setBooting(false));
  }, [refreshWorkspace]);

  const handleAuthenticated = async (data: ProfileResponse) => {
    setAuthData(data);
    setTab('chat');
    setActiveSessionId(null);
    setMessages([]);
    await refreshWorkspace();
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore logout errors
    }
    setStoredToken(null);
    setAuthData(null);
    setCart(null);
    setSessions([]);
    setMessages([]);
    setActiveSessionId(null);
    setUnauthView('landing');
  };

  const loadSession = async (sessionId: string) => {
    setTab('chat');
    setChatError(null);
    setActiveSessionId(sessionId);
    try {
      const res = await api.getSessionMessages(sessionId);
      setMessages(res.messages);
    } catch {
      setChatError('Could not load conversation history.');
    }
  };

  const startNewChat = () => {
    setTab('chat');
    setActiveSessionId(null);
    setMessages([]);
    setLiveTools([]);
    setChatError(null);
  };

  const cancelActiveChat = () => {
    if (chatTimeoutRef.current) {
      clearTimeout(chatTimeoutRef.current);
      chatTimeoutRef.current = null;
    }
    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
      chatAbortRef.current = null;
    }
    setStreaming(false);
    setLiveTools([]);
    setChatError('Request cancelled. You can retry or send a new message.');
  };

  const handleSendChat = async (text: string) => {
    if (chatAbortRef.current) {
      chatAbortRef.current.abort();
    }
    if (chatTimeoutRef.current) {
      clearTimeout(chatTimeoutRef.current);
    }

    const ctrl = new AbortController();
    chatAbortRef.current = ctrl;
    let timedOut = false;
    chatTimeoutRef.current = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, 45000);

    setLastPrompt(text);
    setChatError(null);
    setStreaming(true);
    setLiveTools([]);
    const userMsg: ChatMessage = {
      id: `local-u-${Date.now()}`,
      role: 'user',
      content: text,
      toolCalls: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);

    let sid = activeSessionId;
    const collectedTools: ToolTraceEntry[] = [];
    let replyText = '';
    let streamError: string | null = null;
    let doneMeta: {
      model?: string;
      estimatedCostUsd?: number;
      inputTokens?: number;
      outputTokens?: number;
    } = {};

    try {
      await streamGenieChat(
        { message: text, sessionId: activeSessionId },
        {
          onSession: (nextSid) => {
            sid = nextSid;
            setActiveSessionId(nextSid);
          },
          onToolCall: (tc) => {
            collectedTools.push(tc);
            setLiveTools([...collectedTools]);
          },
          onToolResult: (tr) => {
            const idx = collectedTools.findIndex((x) => x.id === tr.id);
            if (idx >= 0) collectedTools[idx] = tr;
            else collectedTools.push(tr);
            setLiveTools([...collectedTools]);
            if (tr.name === 'add_to_cart' || tr.name === 'place_order' || tr.name === 'cancel_order') {
              void api.getCart().then(setCart).catch(() => {});
            }
          },
          onToken: (t) => {
            replyText = t;
          },
          onDone: (meta) => {
            doneMeta = meta;
          },
          onError: (msg) => {
            streamError = msg;
            setChatError(msg);
          },
        },
        ctrl.signal,
      );

      if (replyText) {
        setMessages((prev) => [
          ...prev,
          {
            id: `local-a-${Date.now()}`,
            role: 'assistant',
            content: replyText,
            toolCalls: [...collectedTools],
            model: doneMeta.model,
            estimatedCostUsd: doneMeta.estimatedCostUsd,
            inputTokens: doneMeta.inputTokens,
            outputTokens: doneMeta.outputTokens,
            createdAt: new Date().toISOString(),
          },
        ]);
      } else if (!streamError && !ctrl.signal.aborted) {
        setChatError('Genie returned an empty response. Please retry.');
      }
      if (sid) setActiveSessionId(sid);
      await refreshWorkspace();
    } catch (err) {
      if (timedOut) {
        setChatError('Genie took too long to respond (timed out after 45s). Please retry.');
      } else if (err instanceof DOMException && err.name === 'AbortError') {
        // cancelled by user; message set by cancelActiveChat
      } else {
        setChatError(err instanceof Error ? err.message : 'Unable to reach Genie.');
      }
    } finally {
      if (chatTimeoutRef.current) {
        clearTimeout(chatTimeoutRef.current);
        chatTimeoutRef.current = null;
      }
      if (chatAbortRef.current === ctrl) {
        chatAbortRef.current = null;
      }
      setStreaming(false);
      setLiveTools([]);
    }
  };

  const handleOrderPlaced = (order: OrderDetail) => {
    setSelectedOrderId(order.id);
    setMobileCartOpen(false);
    setTab('orders');
  };

  if (booting) {
    return (
      <div className="h-screen theme-bg grid place-items-center text-sm theme-text-muted">
        Loading Twiggy Genie…
      </div>
    );
  }

  if (!authData) {
    if (unauthView === 'landing') {
      return (
        <LandingPage
          dark={dark}
          onToggleTheme={() => setDark((d) => !d)}
          onGetStarted={(mode) => setUnauthView(mode)}
        />
      );
    }
    return (
      <AuthScreen
        initialMode={unauthView}
        dark={dark}
        onToggleTheme={() => setDark((d) => !d)}
        onBack={() => setUnauthView('landing')}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const cartCount = cart?.items.reduce((sum, i) => sum + i.quantity, 0) ?? 0;
  const displayName = authData.user.isEvalUser
    ? 'Guest'
    : authData.user.fullName.split(' ')[0];

  const selectTab = (next: Tab) => {
    setTab(next);
    setMobileMenuOpen(false);
  };

  return (
    <div className="h-[100dvh] theme-bg flex flex-col lg:grid lg:grid-cols-[256px_minmax(0,1fr)_352px] overflow-hidden transition-colors duration-200 relative">
      {/* Mobile / Tablet Top Header */}
      <header className="lg:hidden h-14 px-3 border-b theme-header flex items-center justify-between gap-2 shrink-0 z-30">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-label="Open navigation menu"
          className="p-2 rounded-sm theme-btn-ghost shrink-0"
        >
          <Menu className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 min-w-0">
          <BrandLogo size={28} />
          <span className="font-display text-base font-bold tracking-tight truncate">
            Twiggy Genie
          </span>
        </div>

        <button
          type="button"
          onClick={() => setMobileCartOpen(true)}
          aria-label={`Open cart (${cartCount} items)`}
          className="relative p-2 rounded-sm theme-btn-ghost shrink-0"
        >
          <ShoppingBag className="w-4 h-4 text-brand" />
          {cartCount > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-sm btn-saffron text-[10px] font-mono font-bold grid place-items-center tabular">
              {cartCount}
            </span>
          )}
        </button>
      </header>

      {/* Mobile Backdrop */}
      {(mobileMenuOpen || mobileCartOpen) && (
        <div
          className="lg:hidden fixed inset-0 z-40"
          style={{ backgroundColor: 'rgba(10, 10, 10, 0.45)' }}
          onClick={() => {
            setMobileMenuOpen(false);
            setMobileCartOpen(false);
          }}
        />
      )}

      {/* Left Navigation Rail (drawer on mobile, fixed rail on desktop) */}
      <aside
        className={`theme-sidebar border-r p-4 flex flex-col gap-5 min-w-0 fixed inset-y-0 left-0 z-50 w-[268px] lg:w-auto lg:static lg:z-auto transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand + Theme Toggle */}
        <div className="flex items-center justify-between gap-2 px-1 pt-0.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandLogo size={36} />
            <div className="min-w-0">
              <div className="font-display text-lg font-bold leading-none tracking-tight truncate">
                Twiggy Genie
              </div>
              <div className="text-[11px] theme-text-muted mt-1">{authData.profile.city}</div>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle color theme"
              className="p-1.5 theme-btn-ghost transition rounded-sm shrink-0"
            >
              {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="lg:hidden p-1.5 theme-btn-ghost transition rounded-sm shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* New Chat Action */}
        <button
          type="button"
          onClick={() => {
            startNewChat();
            setMobileMenuOpen(false);
          }}
          className="w-full flex items-center justify-center gap-2 btn-saffron py-2 px-3 text-sm font-semibold rounded-sm transition"
        >
          <Plus className="w-4 h-4" />
          New chat
        </button>

        {/* Primary Nav */}
        <nav className="space-y-1">
          {[
            { id: 'chat' as Tab, label: 'Genie Chat', icon: MessageSquare, pill: 'Live' },
            { id: 'discover' as Tab, label: 'Discover', icon: Compass, pill: '120 total' },
            { id: 'orders' as Tab, label: 'Orders', icon: PackageCheck, pill: 'Track' },
            { id: 'profile' as Tab, label: 'Preferences', icon: User, pill: authData.profile.diet },
          ].map(({ id, label, icon: Icon, pill }) => (
            <button
              key={id}
              onClick={() => selectTab(id)}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-sm text-sm transition ${
                tab === id ? 'theme-nav-active' : 'theme-nav-idle font-medium'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Icon className="w-4 h-4" />
                {label}
              </span>
              <span
                className={`text-[10.5px] font-mono ${
                  tab === id ? 'text-brand' : 'theme-text-muted'
                }`}
              >
                {pill}
              </span>
            </button>
          ))}
        </nav>

        {/* Recent Chats */}
        <div className="flex-1 flex flex-col min-h-0">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider theme-text-muted px-1 mb-2">
            Recent chats
          </div>
          <div className="flex-1 overflow-y-auto space-y-1 pr-0.5">
            {sessions.length === 0 ? (
              <div className="text-xs theme-text-muted px-2 py-1.5">Start a chat with Genie</div>
            ) : (
              sessions.map((s) => (
                <button
                  key={s.id}
                  onClick={() => {
                    void loadSession(s.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-sm text-xs truncate transition ${
                    tab === 'chat' && activeSessionId === s.id
                      ? 'theme-nav-active'
                      : 'theme-nav-idle'
                  }`}
                >
                  {s.title}
                </button>
              ))
            )}
          </div>
        </div>

        {/* Active Taste & Safety Card */}
        <div className="border theme-card p-3 space-y-2.5 rounded-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">Your preferences</span>
            <button
              onClick={() => selectTab('profile')}
              className="text-[11px] font-semibold text-brand hover:underline"
            >
              Edit
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className="text-[11px] px-2 py-0.5 rounded-sm theme-pill-saffron font-medium">
              {authData.profile.city}
            </span>
            <span className="text-[11px] px-2 py-0.5 rounded-sm theme-pill-safe font-medium capitalize">
              {authData.profile.diet}
            </span>
            {authData.profile.allergens.map((a) => (
              <span
                key={a}
                className="text-[11px] px-2 py-0.5 rounded-sm theme-pill-safe font-medium"
              >
                No {a.replace('_', ' ')}
              </span>
            ))}
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-sm theme-pill-muted tabular">
              ₹{authData.profile.budget}
            </span>
          </div>
          <p className="text-[11px] theme-text-muted leading-snug">
            {authData.user.isEvalUser
              ? 'Guest session: preferences and cart stay in this browser session only.'
              : 'Account session: saved across visits.'}
          </p>
          <button
            onClick={handleLogout}
            className="w-full pt-2 border-t theme-border flex items-center justify-center gap-1.5 text-[11.5px] theme-text-muted hover:text-brand transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out ({displayName}
            {cartCount > 0 ? ` · ${cartCount} in cart` : ''})
          </button>
        </div>
      </aside>

      {/* Center Workspace */}
      <div className="flex-1 min-w-0 min-h-0 h-full overflow-hidden flex flex-col">
        {tab === 'chat' && (
          <ChatView
            profile={authData.profile}
            messages={messages}
            streaming={streaming}
            liveTools={liveTools}
            onSend={handleSendChat}
            onCancel={cancelActiveChat}
            onRetry={lastPrompt ? () => void handleSendChat(lastPrompt) : undefined}
            onDismissError={() => setChatError(null)}
            error={chatError}
            isGuest={authData.user.isEvalUser}
          />
        )}
        {tab === 'discover' && (
          <DiscoverView profile={authData.profile} onCartChange={setCart} />
        )}
        {tab === 'orders' && <OrdersView initialOrderId={selectedOrderId} />}
        {tab === 'profile' && (
          <ProfileView
            data={authData}
            onUpdated={(next) => {
              setAuthData(next);
              void refreshWorkspace();
            }}
          />
        )}
      </div>

      {/* Right Pinned Cart (slide-over drawer on mobile, fixed rail on desktop) */}
      <div
        className={`h-full overflow-hidden fixed inset-y-0 right-0 z-50 w-[min(352px,92vw)] lg:w-auto lg:static lg:z-auto transition-transform duration-200 ${
          mobileCartOpen ? 'translate-x-0' : 'translate-x-full lg:translate-x-0'
        }`}
      >
        {mobileCartOpen && (
          <button
            type="button"
            onClick={() => setMobileCartOpen(false)}
            aria-label="Close cart"
            className="lg:hidden absolute top-3.5 right-3.5 z-10 p-1.5 rounded-sm theme-btn-ghost"
          >
            <X className="w-4 h-4" />
          </button>
        )}
        <CartPanel
          cart={cart}
          onCartChange={setCart}
          onOrderPlaced={handleOrderPlaced}
          onBrowse={() => {
            setMobileCartOpen(false);
            setTab('discover');
          }}
        />
      </div>
    </div>
  );
}
