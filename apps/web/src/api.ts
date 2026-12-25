import type {
  CartView,
  ChatMessage,
  ChatSession,
  Diet,
  MenuResponse,
  OrderDetail,
  OrderPreview,
  OrderSummary,
  ProfileResponse,
  Restaurant,
  ToolTraceEntry,
} from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
const TOKEN_KEY = 'twiggy_genie_token';

export function getStoredToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, init: RequestInit = {}, auth = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (auth) {
    const token = getStoredToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (res.status === 204) return undefined as T;
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const err = (body as { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'REQUEST_FAILED', err?.message ?? `Request failed (${res.status})`, err?.details);
  }
  return body as T;
}

export const api = {
  async login(email: string, password: string) {
    return request<{ token: string } & ProfileResponse>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify({ email, password }) },
      false,
    );
  },

  async register(payload: {
    email: string;
    password: string;
    fullName: string;
    city: string;
    diet: Diet;
    allergens: string[];
    budget: number;
    deliveryAddress?: string;
  }) {
    return request<{ token: string } & ProfileResponse>(
      '/api/auth/register',
      { method: 'POST', body: JSON.stringify(payload) },
      false,
    );
  },

  async createDemoToken(payload: { diet: Diet; allergens: string[]; city: string; budget: number }) {
    return request<{ token: string }>(
      '/api/eval/token',
      { method: 'POST', body: JSON.stringify(payload) },
      false,
    );
  },

  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
  getProfile: () => request<ProfileResponse>('/api/profile'),
  updateProfile: (patch: Partial<{ city: string; deliveryAddress: string | null; diet: Diet; allergens: string[]; budget: number }>) =>
    request<ProfileResponse>('/api/profile', { method: 'PATCH', body: JSON.stringify(patch) }),

  searchRestaurants(params: {
    query?: string;
    city?: string;
    diet?: string;
    maxPrice?: number;
    openOnly?: boolean;
  }) {
    const q = new URLSearchParams();
    if (params.query) q.set('query', params.query);
    if (params.city) q.set('city', params.city);
    if (params.diet) q.set('diet', params.diet);
    if (params.maxPrice) q.set('maxPrice', String(params.maxPrice));
    if (params.openOnly) q.set('openOnly', 'true');
    q.set('limit', '30');
    return request<{ count: number; restaurants: Restaurant[] }>(`/api/restaurants?${q.toString()}`);
  },

  getMenu: (restaurantId: string, includeUnsafe = false) =>
    request<MenuResponse>(
      `/api/restaurants/${encodeURIComponent(restaurantId)}/menu${includeUnsafe ? '?includeUnsafe=true' : ''}`,
    ),

  getCart: () => request<CartView>('/api/cart'),
  addCartItem: (payload: {
    dishId: string;
    quantity: number;
    mode?: 'add' | 'set';
    replaceCart?: boolean;
    allowBudgetOverride?: boolean;
  }) => request<CartView>('/api/cart/items', { method: 'POST', body: JSON.stringify(payload) }),
  patchCartItem: (dishId: string, quantity: number, allowBudgetOverride = false) =>
    request<CartView>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity, allowBudgetOverride }),
    }),
  clearCart: () => request<CartView>('/api/cart', { method: 'DELETE' }),

  previewOrder: (requestBudget?: number) =>
    request<OrderPreview>('/api/orders/preview', {
      method: 'POST',
      body: JSON.stringify(requestBudget ? { requestBudget } : {}),
    }),
  placeOrder: (payload: {
    confirmationId: string;
    budgetOverrideConfirmed: boolean;
    highValueConfirmed: boolean;
  }) => request<OrderDetail>('/api/orders', { method: 'POST', body: JSON.stringify(payload) }),
  listOrders: () => request<{ orders: OrderSummary[] }>('/api/orders'),
  getOrder: (id: string) => request<OrderDetail>(`/api/orders/${encodeURIComponent(id)}`),
  cancelOrder: (id: string, reason = 'user_cancelled') =>
    request<OrderDetail>(`/api/orders/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  listSessions: () => request<{ sessions: ChatSession[] }>('/api/agent/sessions'),
  getSessionMessages: (sessionId: string) =>
    request<{ sessionId: string; messages: ChatMessage[] }>(
      `/api/agent/sessions/${encodeURIComponent(sessionId)}/messages`,
    ),
};

function parseSseBuffer(
  buffer: string,
  onEvent: (event: string, data: Record<string, unknown>) => void,
): string {
  const parts = buffer.split('\n\n');
  const remainder = parts.pop() ?? '';
  for (const block of parts) {
    if (!block.trim()) continue;
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (!dataLines.length) continue;
    try {
      onEvent(event, JSON.parse(dataLines.join('\n')) as Record<string, unknown>);
    } catch {
      // ignore malformed SSE chunk
    }
  }
  return remainder;
}

export async function streamGenieChat(
  payload: { message: string; sessionId: string | null },
  handlers: {
    onSession?: (sessionId: string) => void;
    onToolCall?: (tc: ToolTraceEntry) => void;
    onToolResult?: (tr: ToolTraceEntry) => void;
    onToken?: (text: string) => void;
    onDone?: (meta: {
      sessionId: string;
      model: string;
      toolCalls: number;
      inputTokens: number;
      outputTokens: number;
      estimatedCostUsd: number;
    }) => void;
    onError?: (msg: string) => void;
  },
  signal?: AbortSignal,
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}/api/agent/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!res.ok || !res.body) {
    let msg = `Genie request failed (${res.status})`;
    try {
      const err = (await res.json()) as { error?: { message?: string } };
      if (err?.error?.message) msg = err.error.message;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    buf = parseSseBuffer(buf, (ev, data) => {
      if (ev === 'session' && typeof data.sessionId === 'string') handlers.onSession?.(data.sessionId);
      else if (ev === 'tool_call') handlers.onToolCall?.(data as unknown as ToolTraceEntry);
      else if (ev === 'tool_result') handlers.onToolResult?.(data as unknown as ToolTraceEntry);
      else if (ev === 'token' && typeof data.text === 'string') handlers.onToken?.(data.text);
      else if (ev === 'done') handlers.onDone?.(data as never);
      else if (ev === 'error') handlers.onError?.(String(data.message ?? 'Genie encountered an error.'));
    });
  }
}

export async function streamOrderStatus(
  orderId: string,
  onStatus: (order: OrderDetail) => void,
  signal: AbortSignal,
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}/api/orders/${encodeURIComponent(orderId)}/stream`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal,
  });
  if (!res.ok || !res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    buf = parseSseBuffer(buf, (ev, data) => {
      if (ev === 'status') onStatus(data as unknown as OrderDetail);
    });
  }
}
