import { useCallback, useEffect, useState } from 'react';
import { Compass, LogOut, MessageSquare, Moon, PackageCheck, Plus, Sun, User } from 'lucide-react';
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
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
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

  const handleSendChat = async (text: string) => {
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
          },
          onToken: (t) => {
            replyText = t;
          },
          onDone: (meta) => {
            doneMeta = meta;
          },
          onError: (msg) => {
            setChatError(msg);
          },
        },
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
      }
      if (sid) setActiveSessionId(sid);
      await refreshWorkspace();
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to reach Genie.');
    } finally {
      setStreaming(false);
      setLiveTools([]);
    }
  };

  const handleOrderPlaced = (order: OrderDetail) => {
    setSelectedOrderId(order.id);
    setTab('orders');
  };

  if (booting) {
    return (
      <div className="h-screen bg-cream grid place-items-center text-sm text-muted">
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

  return (
    <div className="h-screen bg-cream grid grid-cols-[248px_minmax(0,1fr)] lg:grid-cols-[248px_minmax(0,1fr)_340px] overflow-hidden">
      {/* Left Navigation Rail */}
      <aside className="bg-sand border-r border-line p-4 flex flex-col gap-5 min-w-0">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 min-w-0">
            <BrandLogo size={32} />
            <div className="min-w-0">
              <div className="font-display text-lg font-semibold leading-none tracking-tight">
                Twiggy Genie
              </div>
              <div className="text-[10.5px] font-mono text-muted mt-0.5">MCP · 8 tools live</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            title={dark ? 'Switch to Saffron Light' : 'Switch to Saffron Dark'}
            aria-label="Toggle color theme"
            className="p-1.5 rounded-lg border border-line hover:bg-white text-muted hover:text-ink transition shrink-0"
          >
            {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
        </div>

        <nav className="space-y-1">
          {[
            { id: 'chat' as Tab, label: 'Genie Chat', icon: MessageSquare, pill: 'LIVE' },
            { id: 'discover' as Tab, label: 'Discover', icon: Compass, pill: '120' },
            { id: 'orders' as Tab, label: 'Orders', icon: PackageCheck, pill: 'SSE' },
            { id: 'profile' as Tab, label: 'Profile', icon: User, pill: authData.profile.diet },
          ].map(({ id, label, icon: Icon, pill }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-sm transition ${
                tab === id
                  ? 'bg-white border border-line text-saffron font-semibold shadow-sm'
                  : 'text-ink hover:bg-white/50 font-medium border border-transparent'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                <Icon className="w-4 h-4" />
                {label}
              </span>
              <span className="text-[10px] font-mono text-muted uppercase">{pill}</span>
            </button>
          ))}
        </nav>

        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex items-center justify-between px-1 mb-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-muted">
              Recent Chats
            </span>
            <button
              onClick={startNewChat}
              title="New chat"
              className="p-1 rounded-lg hover:bg-white text-muted hover:text-saffron transition"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto space-y-1 pr-1">
            {sessions.length === 0 ? (
              <div className="text-xs text-muted px-2 py-1">No chats yet</div>
            ) : (
              sessions.map((s) => (
                <button
                  key={s.id}
                  onClick={() => loadSession(s.id)}
                  className={`w-full text-left px-2.5 py-2 rounded-lg text-xs truncate transition ${
                    tab === 'chat' && activeSessionId === s.id
                      ? 'bg-saffron-soft text-saffron font-medium'
                      : 'text-ink hover:bg-white/60'
                  }`}
                >
                  {s.title}
                </button>
              ))
            )}
          </div>
        </div>

        {/* Active Safety Profile Card */}
        <div className="rounded-xl bg-white border border-line p-3 space-y-2 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">Safety Profile</span>
            <button
              onClick={() => setTab('profile')}
              className="text-[11px] font-semibold text-saffron hover:underline"
            >
              Edit
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-saffron-soft text-saffron font-medium">
              {authData.profile.city}
            </span>
            <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-sage-soft text-sage font-medium">
              {authData.profile.diet}
            </span>
            {authData.profile.allergens.map((a) => (
              <span
                key={a}
                className="text-[10.5px] px-2 py-0.5 rounded-full bg-sage-soft text-sage font-medium"
              >
                no {a.replace('_', ' ')}
              </span>
            ))}
            <span className="text-[10.5px] font-mono px-2 py-0.5 rounded-full bg-sand text-ink tabular">
              ₹{authData.profile.budget}
            </span>
          </div>
          <button
            onClick={handleLogout}
            className="w-full pt-1.5 border-t border-line flex items-center justify-center gap-1.5 text-[11px] text-muted hover:text-saffron transition"
          >
            <LogOut className="w-3 h-3" /> Sign out ({cartCount > 0 ? `${cartCount} in cart` : authData.user.fullName.split(' ')[0]})
          </button>
        </div>
      </aside>

      {/* Center Pane */}
      <div className="min-w-0 h-full overflow-hidden flex flex-col">
        {tab === 'chat' && (
          <ChatView
            profile={authData.profile}
            messages={messages}
            streaming={streaming}
            liveTools={liveTools}
            onSend={handleSendChat}
            error={chatError}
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

      {/* Right Pinned Cart & Two-Stage Preview Gate (desktop lg+) */}
      <div className="hidden lg:block h-full overflow-hidden">
        <CartPanel
          cart={cart}
          onCartChange={setCart}
          onOrderPlaced={handleOrderPlaced}
        />
      </div>
    </div>
  );
}
