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
      if (targetId) {
        const d = await api.getOrder(targetId);
        setActive(d);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load orders.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadList();
  }, [initialOrderId]);

  // Live SSE updates for the active non-terminal order.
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
    <div className="flex-1 grid lg:grid-cols-[320px_minmax(0,1fr)] h-full min-w-0 bg-cream overflow-hidden">
      <div className="border-r border-line flex flex-col overflow-hidden bg-sand/40">
        <div className="px-5 py-4 border-b border-line">
          <h1 className="font-display text-2xl font-semibold tracking-tight">Orders</h1>
          <p className="text-xs text-muted">Live status synced over SSE</p>
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {loading ? (
            <div className="p-3 text-xs text-muted">Loading orders…</div>
          ) : orders.length === 0 ? (
            <div className="p-3 text-xs text-muted">No orders yet. Place one with Genie!</div>
          ) : (
            orders.map((o) => (
              <button
                key={o.id}
                onClick={() => handleSelect(o.id)}
                className={`w-full text-left rounded-xl p-3 border transition ${
                  active?.id === o.id
                    ? 'bg-white border-saffron shadow-soft'
                    : 'bg-white/60 border-line hover:bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-semibold">{o.orderNumber}</span>
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                      o.status === 'CANCELLED'
                        ? 'bg-saffron-soft text-saffron'
                        : o.status === 'DELIVERED'
                          ? 'bg-sage-soft text-sage'
                          : 'bg-amberwarm-soft text-amberwarm'
                    }`}
                  >
                    {o.status}
                  </span>
                </div>
                <div className="text-sm font-medium mt-1 truncate">{o.restaurantName}</div>
                <div className="text-xs text-muted tabular mt-0.5">₹{o.totalAmount.toFixed(2)}</div>
              </button>
            ))
          )}
        </div>
      </div>

      <div className="p-6 lg:p-8 overflow-y-auto">
        {error && (
          <div className="mb-4 rounded-xl bg-saffron-soft border border-saffron/25 px-3.5 py-2.5 text-xs text-saffron">
            {error}
          </div>
        )}
        {!active ? (
          <div className="h-full flex flex-col items-center justify-center text-muted text-sm gap-2">
            <PackageCheck className="w-8 h-8 text-muted/60" />
            <span>Select an order to track it live.</span>
          </div>
        ) : (
          <div className="max-w-2xl space-y-6 animate-in">
            <div className="flex items-start justify-between gap-4 flex-wrap">
              <div>
                <div className="text-xs font-mono text-muted">{active.orderNumber}</div>
                <h2 className="font-display text-3xl font-semibold tracking-tight mt-0.5">
                  {active.restaurantName}
                </h2>
                <div className="flex items-center gap-3 text-xs text-muted mt-1 tabular">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> ETA {active.estimatedEtaMins} mins
                  </span>
                  <span>Total ₹{active.totalAmount.toFixed(2)}</span>
                </div>
              </div>
              {active.canCancel && (
                <button
                  disabled={cancelling}
                  onClick={handleCancel}
                  className="rounded-xl border border-saffron/30 bg-saffron-soft text-saffron hover:bg-saffron hover:text-white px-4 py-2 text-xs font-semibold transition disabled:opacity-50"
                >
                  {cancelling ? 'Cancelling…' : 'Cancel Order'}
                </button>
              )}
            </div>

            {/* Live Lifecycle Stepper */}
            <div className="bg-white border border-line rounded-2xl p-5 shadow-soft">
              {active.status === 'CANCELLED' ? (
                <div className="flex items-center gap-3 text-saffron">
                  <XCircle className="w-6 h-6 shrink-0" />
                  <div>
                    <div className="font-semibold text-sm">Order Cancelled</div>
                    <div className="text-xs text-muted">
                      This order was cancelled before preparation started.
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
                          className={`w-9 h-9 rounded-full grid place-items-center transition ${
                            done ? 'bg-sage text-white' : 'bg-sand text-muted'
                          }`}
                        >
                          {s.key === 'OUT_FOR_DELIVERY' ? (
                            <Truck className="w-4 h-4" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                        </div>
                        <span className={`text-[11px] font-medium ${done ? 'text-ink' : 'text-muted'}`}>
                          {s.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Items */}
            <div className="bg-white border border-line rounded-2xl p-5 shadow-soft space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                Order Items
              </div>
              {active.items.map((item) => (
                <div key={item.dishId} className="flex justify-between text-sm tabular">
                  <span>
                    {item.quantity}× {item.dishName}
                  </span>
                  <span className="font-medium">₹{item.lineTotal.toFixed(2)}</span>
                </div>
              ))}
              <div className="border-t border-line pt-3 space-y-1 text-xs tabular text-muted">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>₹{active.subtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery fee</span>
                  <span>₹{active.deliveryFee.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>GST</span>
                  <span>₹{active.taxes.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-sm font-semibold text-ink pt-1">
                  <span>Total paid</span>
                  <span>₹{active.totalAmount.toFixed(2)}</span>
                </div>
              </div>
            </div>

            {/* Timeline */}
            <div className="bg-white border border-line rounded-2xl p-5 shadow-soft space-y-2.5">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted">
                Audit Timeline
              </div>
              {active.timeline.map((ev, i) => (
                <div key={i} className="flex items-center justify-between text-xs font-mono">
                  <span>
                    {ev.fromStatus ? `${ev.fromStatus} → ` : ''}
                    <strong>{ev.toStatus}</strong>
                  </span>
                  <span className="text-muted">
                    {new Date(ev.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
