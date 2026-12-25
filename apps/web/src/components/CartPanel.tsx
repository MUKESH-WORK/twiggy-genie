import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Minus, Plus, ShieldCheck, ShoppingBag, Trash2 } from 'lucide-react';
import { api, ApiError } from '../api';
import type { CartView, OrderDetail, OrderPreview } from '../types';

interface Props {
  cart: CartView | null;
  onCartChange: (cart: CartView) => void;
  onOrderPlaced: (order: OrderDetail) => void;
}

export function CartPanel({ cart, onCartChange, onOrderPlaced }: Props) {
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [reviewChecked, setReviewChecked] = useState(false);
  const [budgetChecked, setBudgetChecked] = useState(false);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secsLeft, setSecsLeft] = useState<number>(0);

  // Reset preview whenever cart version changes.
  useEffect(() => {
    if (preview && cart && preview.cartVersion !== cart.version) {
      setPreview(null);
      setReviewChecked(false);
      setBudgetChecked(false);
      setHighValueChecked(false);
    }
  }, [cart?.version, preview]);

  // Live expiry countdown for preview token.
  useEffect(() => {
    if (!preview) {
      setSecsLeft(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.floor((new Date(preview.expiresAt).getTime() - Date.now()) / 1000));
      setSecsLeft(diff);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [preview]);

  const updateQty = async (dishId: string, qty: number) => {
    setError(null);
    setBusy(true);
    try {
      const next = await api.patchCartItem(dishId, Math.max(0, qty), false);
      onCartChange(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update cart item.');
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setError(null);
    setBusy(true);
    try {
      const next = await api.clearCart();
      onCartChange(next);
      setPreview(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not clear cart.');
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    setError(null);
    setBusy(true);
    try {
      const p = await api.previewOrder();
      setPreview(p);
      setReviewChecked(false);
      setBudgetChecked(false);
      setHighValueChecked(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Preview failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!preview) return;
    setError(null);
    setBusy(true);
    try {
      const order = await api.placeOrder({
        confirmationId: preview.confirmationId,
        budgetOverrideConfirmed: preview.requiresBudgetOverrideAck ? budgetChecked : false,
        highValueConfirmed: preview.requiresHighValueAck ? highValueChecked : false,
      });
      setPreview(null);
      setReviewChecked(false);
      setBudgetChecked(false);
      setHighValueChecked(false);
      const empty = await api.getCart();
      onCartChange(empty);
      onOrderPlaced(order);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not place order.');
    } finally {
      setBusy(false);
    }
  };

  const canPlace =
    !!preview &&
    secsLeft > 0 &&
    reviewChecked &&
    (!preview.requiresBudgetOverrideAck || budgetChecked) &&
    (!preview.requiresHighValueAck || highValueChecked);

  const fmtTime = (s: number) => `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;

  return (
    <aside className="bg-white border-l border-line flex flex-col h-full min-w-0">
      <div className="px-5 py-4 border-b border-line flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-saffron" />
          <h2 className="font-display text-lg font-semibold leading-none">Live Cart</h2>
        </div>
        <div className="flex items-center gap-2">
          {cart && (
            <span className="text-[11px] font-mono text-muted bg-sand px-2 py-0.5 rounded-full">
              v{cart.version}
            </span>
          )}
          {cart && cart.items.length > 0 && (
            <button
              onClick={handleClear}
              disabled={busy}
              title="Clear cart"
              className="p-1.5 rounded-lg text-muted hover:text-saffron hover:bg-saffron-soft transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {!cart || cart.items.length === 0 ? (
          <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center px-4 text-muted gap-2">
            <div className="w-11 h-11 rounded-2xl bg-sand grid place-items-center mb-1">
              <ShoppingBag className="w-5 h-5 text-muted" />
            </div>
            <div className="text-sm font-medium text-ink">Your cart is empty</div>
            <p className="text-xs leading-relaxed">
              Ask Genie to recommend safe dishes or add items directly from Discover.
            </p>
          </div>
        ) : (
          <>
            {cart.restaurant && (
              <div className="rounded-xl bg-cream border border-line px-3 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{cart.restaurant.name}</div>
                  <div className="text-[11px] text-muted">{cart.restaurant.cuisine}</div>
                </div>
                <span className="text-[11px] font-mono text-ink bg-white border border-line px-2 py-0.5 rounded-md tabular shrink-0">
                  {cart.restaurant.etaMins}m ETA
                </span>
              </div>
            )}

            <div className="space-y-3">
              {cart.items.map((item) => (
                <div
                  key={item.dishId}
                  className="flex items-start justify-between gap-3 pb-3 border-b border-dashed border-line last:border-b-0"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium leading-snug">{item.name}</div>
                    <div className="flex items-center gap-1.5 mt-1 text-[11px] text-sage font-medium">
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      <span>
                        {item.jainFriendly ? 'Jain' : item.vegType} · spice {item.spiceLevel}/5
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <div className="text-sm font-semibold tabular">₹{item.lineTotal}</div>
                    <div className="inline-flex items-center gap-1.5 border border-line rounded-lg px-1.5 py-0.5 bg-cream">
                      <button
                        disabled={busy}
                        onClick={() => updateQty(item.dishId, item.quantity - 1)}
                        className="p-0.5 text-muted hover:text-ink"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="text-xs font-mono font-semibold w-4 text-center tabular">
                        {item.quantity}
                      </span>
                      <button
                        disabled={busy || item.quantity >= 20}
                        onClick={() => updateQty(item.dishId, item.quantity + 1)}
                        className="p-0.5 text-muted hover:text-ink disabled:opacity-40"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Price breakdown */}
            <div className="border-t border-b border-line py-3 space-y-1.5 text-xs tabular">
              <div className="flex justify-between text-muted">
                <span>Subtotal</span>
                <span>₹{cart.subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-muted">
                <span>Delivery fee</span>
                <span>₹{cart.deliveryFee.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-muted">
                <span>GST (5%)</span>
                <span>₹{cart.taxes.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm font-semibold text-ink pt-1.5">
                <span>Total</span>
                <span>₹{cart.totalAmount.toFixed(2)}</span>
              </div>
            </div>

            {/* Warnings */}
            {cart.warnings.length > 0 && (
              <div className="space-y-1.5">
                {cart.warnings.map((w, i) => (
                  <div
                    key={i}
                    className="flex gap-2 rounded-xl bg-amberwarm-soft border border-amberwarm/20 px-3 py-2 text-[11.5px] text-amberwarm leading-snug"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Two-Stage Preview Gate */}
            {preview && (
              <div className="rounded-xl bg-cream border border-line p-3.5 space-y-3 animate-in">
                <div className="flex items-center justify-between text-[11px] font-mono text-muted">
                  <span className="flex items-center gap-1 text-sage font-medium">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {preview.confirmationId.slice(0, 8)}…{preview.confirmationId.slice(-4)}
                  </span>
                  <span className="flex items-center gap-1 tabular">
                    <Clock className="w-3 h-3" />
                    {secsLeft > 0 ? fmtTime(secsLeft) : 'Expired'}
                  </span>
                </div>

                <label className="flex items-start gap-2 text-xs leading-snug cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reviewChecked}
                    onChange={(e) => setReviewChecked(e.target.checked)}
                    className="mt-0.5 accent-saffron"
                  />
                  <span>
                    I reviewed my items, total (<strong>₹{preview.breakdown.totalAmount.toFixed(2)}</strong>),
                    and ETA ({preview.restaurant.etaMins} min).
                  </span>
                </label>

                {preview.requiresBudgetOverrideAck && (
                  <label className="flex items-start gap-2 text-xs leading-snug cursor-pointer text-amberwarm">
                    <input
                      type="checkbox"
                      checked={budgetChecked}
                      onChange={(e) => setBudgetChecked(e.target.checked)}
                      className="mt-0.5 accent-saffron"
                    />
                    <span>
                      I explicitly approve exceeding my budget (reason: {preview.budgetOverrideReason}).
                    </span>
                  </label>
                )}

                {preview.requiresHighValueAck && (
                  <label className="flex items-start gap-2 text-xs leading-snug cursor-pointer text-saffron">
                    <input
                      type="checkbox"
                      checked={highValueChecked}
                      onChange={(e) => setHighValueChecked(e.target.checked)}
                      className="mt-0.5 accent-saffron"
                    />
                    <span>
                      This order exceeds <strong>₹2,000</strong>. I confirm placing a high-value order.
                    </span>
                  </label>
                )}
              </div>
            )}
          </>
        )}

        {error && (
          <div className="rounded-xl bg-saffron-soft border border-saffron/25 px-3 py-2 text-xs text-saffron">
            {error}
          </div>
        )}
      </div>

      {/* Footer CTAs */}
      {cart && cart.items.length > 0 && (
        <div className="p-4 border-t border-line bg-cream/60 space-y-2">
          {!preview ? (
            <button
              disabled={busy}
              onClick={handlePreview}
              className="w-full rounded-xl bg-ink hover:bg-ink/90 text-cream font-semibold py-2.5 text-sm transition disabled:opacity-60"
            >
              {busy ? 'Validating…' : 'Preview Order (Stage 1)'}
            </button>
          ) : (
            <button
              disabled={busy || !canPlace}
              onClick={handlePlaceOrder}
              className="w-full rounded-xl bg-saffron hover:bg-saffron-dark text-white font-semibold py-2.5 text-sm transition disabled:bg-line disabled:text-muted disabled:cursor-not-allowed"
            >
              {busy ? 'Placing order…' : 'Confirm & Place Order (Stage 2)'}
            </button>
          )}
          <p className="text-[11px] text-center text-muted leading-snug">
            Orders are locked until backend confirms your single-use token.
          </p>
        </div>
      )}
    </aside>
  );
}
