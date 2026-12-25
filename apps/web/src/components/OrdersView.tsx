import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, PackageCheck, Truck, XCircle } from 'lucide-react';
import { api, ApiError, streamOrderStatus } from '../api';
import type { OrderDetail, OrderSummary } from '../types';

const STEPS: Array<{ key: OrderSummary['status']; label: string }> = [
  { key: 'PLACED', label: 'Placed' },
  { key: 'ACCEPTED', label: 'Accepted' },
  { key: 'PREPARING', label: 'Preparing' },
  { key: 'OUT_FOR_DELIVERY', label: 'On the way' },
  { key: 'DELIVERED', label: 'Delivered' },
];

interface Props {
  initialOrderId?: string | null;
}

export function OrdersView({ initialOrderId }: Props) {
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [active, setActive] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadList = async () => {
    setLoading(true);
    try {
      const res = await api.listOrders();
      setOrders(res.orders);
      const targetId = initialOrderId ?? res.orders[0]?.id;
      if (targetId) setActive(await api.getOrder(targetId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load orders.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadList();
  }, [initialOrderId]);

  useEffect(() => {
    if (!active || active.status === 'DELIVERED' || active.status === 'CANCELLED') return;
    const ctrl = new AbortController();
    void streamOrderStatus(
      active.id,
      (updated) => {
        setActive(updated);
        setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      },
      ctrl.signal,
    );
    return () => ctrl.abort();
  }, [active?.id, active?.status]);

  const handleSelect = async (id: string) => {
    setError(null);
    try {
      setActive(await api.getOrder(id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not fetch order details.');
    }
  };

  const handleCancel = async () => {
    if (!active) return;
    setCancelling(true);
    setError(null);
    try {
      const updated = await api.cancelOrder(active.id, 'user_cancelled');
      setActive(updated);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Cannot cancel order.');
    } finally {
      setCancelling(false);
    }
  };

  const stepIndex = active ? STEPS.findIndex((s) => s.key === active.status) : -1;

  return (
    <div className="flex-1 grid lg:grid-cols-[300px_minmax(0,1fr)] h-full min-w-0 theme-surface overflow-hidden">
      <div className="border-r theme-sidebar flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b theme-border shrink-0">
          <h1 className="font-display text-2xl font-bold tracking-tight">Orders</h1>
          <p className="text-xs theme-text-muted">Live order updates</p>
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {loading ? (
            <div className="p-3 text-xs theme-text-muted">Loading orders…</div>
          ) : orders.length === 0 ? (
            <div className="p-3 text-xs theme-text-muted">No orders yet. Ask Genie to get started!</div>
          ) : (
            orders.map((o) => (
              <button
                key={o.id}
                onClick={() => handleSelect(o.id)}
                className={`w-full text-left rounded-sm p-3 border transition ${
                  active?.id === o.id ? 'theme-nav-active' : 'theme-card hover:opacity-90'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-bold">{o.orderNumber}</span>
                  <span
                    className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-sm ${
                      o.status === 'CANCELLED'
                        ? 'theme-danger'
                        : o.status === 'DELIVERED'
                          ? 'theme-pill-safe'
                          : 'theme-pill-saffron'
                    }`}
                  >
                    {o.status}
                  </span>
                </div>
                <div className="text-sm font-semibold mt-1 truncate">{o.restaurantName}</div>
                <div className="text-xs theme-text-muted tabular mt-0.5">
                  ₹{o.totalAmount.toFixed(2)}
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="p-6 lg:p-8 overflow-y-auto">
        {error && <div className="mb-4 rounded-sm theme-danger px-3.5 py-2.5 text-xs">{error}</div>}
        {!active ? (
          <div className="h-full flex flex-col items-center justify-center theme-text-muted text-sm gap-2">
            <PackageCheck className="w-8 h-8 opacity-60" />
            <span>Select an order to track it live.</span>
          </div>
        ) : (
          <div className="max-w-2xl space-y-5 animate-in">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <div className="text-xs font-mono theme-text-muted">{active.orderNumber}</div>
                <h2 className="font-display text-3xl font-bold tracking-tight mt-0.5">
                  {active.restaurantName}
                </h2>
                <div className="flex items-center gap-3 text-xs theme-text-muted mt-1 tabular">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-brand" /> ETA {active.estimatedEtaMins} mins
                  </span>
                  <span>Total ₹{active.totalAmount.toFixed(2)}</span>
                </div>
              </div>
              {active.canCancel && (
                <button
                  disabled={cancelling}
                  onClick={handleCancel}
                  className="rounded-sm theme-danger px-4 py-2 text-xs font-semibold transition disabled:opacity-50"
                >
                  {cancelling ? 'Cancelling…' : 'Cancel order'}
                </button>
              )}
            </div>

            <div className="theme-card border rounded-sm p-5">
              {active.status === 'CANCELLED' ? (
                <div className="flex items-center gap-3" style={{ color: 'var(--destructive)' }}>
                  <XCircle className="w-6 h-6 shrink-0" />
                  <div>
                    <div className="font-semibold text-sm">Order cancelled</div>
                    <div className="text-xs theme-text-muted">
                      Cancelled before preparation began.
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-5 gap-2">
                  {STEPS.map((s, idx) => {
                    const done = idx <= stepIndex;
                    return (
                      <div key={s.key} className="flex flex-col items-center text-center gap-2">
                        <div
                          className="w-9 h-9 rounded-full grid place-items-center transition"
                          style={{
                            backgroundColor: done ? 'var(--primary)' : 'var(--secondary)',
                            color: done ? 'var(--primary-foreground)' : 'var(--muted-foreground)',
                          }}
                        >
                          {s.key === 'OUT_FOR_DELIVERY' ? (
                            <Truck className="w-4 h-4" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                        </div>
                        <span
                          className={`text-[11px] font-semibold ${
                            done ? '' : 'theme-text-muted'
                          }`}
                        >
                          {s.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="theme-card border rounded-sm p-5 space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider theme-text-muted">
                Items
              </div>
              {active.items.map((item) => (
                <div key={item.dishId} className="flex justify-between text-sm tabular">
                  <span>
                    {item.quantity}× {item.dishName}
                  </span>
                  <span className="font-semibold">₹{item.lineTotal.toFixed(2)}</span>
                </div>
              ))}
              <div className="border-t theme-border pt-3 space-y-1 text-xs tabular theme-text-muted">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>₹{active.subtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery</span>
                  <span>₹{active.deliveryFee.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>GST</span>
                  <span>₹{active.taxes.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold pt-1">
                  <span style={{ color: 'var(--foreground)' }}>Total</span>
                  <span className="text-brand">₹{active.totalAmount.toFixed(2)}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
