import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Compass,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { api, ApiError } from '../api';
import type { CartView, OrderDetail, OrderPreview } from '../types';

interface Props {
  cart: CartView | null;
  onCartChange: (cart: CartView) => void;
  onOrderPlaced: (order: OrderDetail) => void;
  onBrowse?: () => void;
}

export function CartPanel({ cart, onCartChange, onOrderPlaced, onBrowse }: Props) {
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [reviewChecked, setReviewChecked] = useState(false);
  const [budgetChecked, setBudgetChecked] = useState(false);
  const [highValueChecked, setHighValueChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secsLeft, setSecsLeft] = useState<number>(0);

  useEffect(() => {
    if (preview && cart && preview.cartVersion !== cart.version) {
      setPreview(null);
      setReviewChecked(false);
      setBudgetChecked(false);
      setHighValueChecked(false);
    }
  }, [cart?.version, preview]);

  useEffect(() => {
    if (!preview) {
      setSecsLeft(0);
      return;
    }
    const tick = () => {
      const diff = Math.max(
        0,
        Math.floor((new Date(preview.expiresAt).getTime() - Date.now()) / 1000),
      );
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
      setError(err instanceof ApiError ? err.message : 'Could not update item.');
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
  const itemCount = cart?.items.reduce((sum, i) => sum + i.quantity, 0) ?? 0;

  return (
    <aside className="theme-sidebar border-l flex flex-col h-full min-w-0">
      <div className="h-[60px] px-5 border-b theme-border flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-brand" />
          <h2 className="font-display text-lg font-bold leading-none">Your Cart</h2>
          {itemCount > 0 && (
            <span className="text-[10.5px] font-mono font-bold px-1.5 py-0.5 rounded-sm btn-saffron tabular">
              {itemCount}
            </span>
          )}
        </div>
        {cart && cart.items.length > 0 && (
          <button
            onClick={handleClear}
            disabled={busy}
            title="Clear cart"
            className="p-1.5 rounded-sm theme-text-muted hover:text-brand transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
        {!cart || cart.items.length === 0 ? (
          <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-4 gap-3">
            <div className="w-12 h-12 rounded-sm btn-saffron-soft grid place-items-center">
              <ShoppingBag className="w-5 h-5 text-brand" />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold">Your cart is empty</div>
              <p className="text-xs theme-text-muted leading-relaxed">
                Once you add dishes, you&apos;ll see your subtotal, delivery fee, GST, and remaining
                budget here — nothing is ordered until you review and confirm.
              </p>
            </div>
            {onBrowse && (
              <button
                type="button"
                onClick={onBrowse}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm theme-btn-ghost text-xs font-semibold transition mt-1"
              >
                <Compass className="w-3.5 h-3.5 text-brand" />
                Browse restaurants
              </button>
            )}
          </div>
        ) : (
          <>
            {cart.restaurant && (
              <div className="rounded-sm border theme-card px-3 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">{cart.restaurant.name}</div>
                  <div className="text-[11px] theme-text-muted">{cart.restaurant.cuisine}</div>
                </div>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-sm theme-pill-saffron tabular shrink-0">
                  {cart.restaurant.etaMins}m
                </span>
              </div>
            )}

            <div className="space-y-3">
              {cart.items.map((item) => (
                <div
                  key={item.dishId}
                  className="flex items-start justify-between gap-3 pb-3 border-b border-dashed theme-border last:border-b-0"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium leading-snug">{item.name}</div>
                    <div className="flex items-center gap-1 mt-1 text-[11px] font-medium" style={{ color: 'var(--safe)' }}>
                      <CheckCircle2 className="w-3 h-3 shrink-0" />
                      <span className="capitalize">
                        {item.jainFriendly ? 'Jain' : item.vegType} · spice {item.spiceLevel}/5
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <div className="text-sm font-semibold tabular">₹{item.lineTotal}</div>
                    <div className="inline-flex items-center gap-1.5 border theme-card rounded-sm px-1.5 py-0.5">
                      <button
                        disabled={busy}
                        onClick={() => updateQty(item.dishId, item.quantity - 1)}
                        className="p-0.5 theme-text-muted hover:text-brand transition"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="text-xs font-mono font-bold w-4 text-center tabular">
                        {item.quantity}
                      </span>
                      <button
                        disabled={busy || item.quantity >= 20}
                        onClick={() => updateQty(item.dishId, item.quantity + 1)}
                        className="p-0.5 theme-text-muted hover:text-brand transition disabled:opacity-40"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Price Breakdown */}
            <div className="border-t border-b theme-border py-3 space-y-1.5 text-xs tabular">
              <div className="flex justify-between theme-text-muted">
                <span>Subtotal</span>
                <span>₹{cart.subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between theme-text-muted">
                <span>Delivery</span>
                <span>₹{cart.deliveryFee.toFixed(2)}</span>
              </div>
              <div className="flex justify-between theme-text-muted">
                <span>GST (5%)</span>
                <span>₹{cart.taxes.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold pt-1.5">
                <span>Total</span>
                <span className="text-brand">₹{cart.totalAmount.toFixed(2)}</span>
              </div>
              {cart.budgetStatus && (
                <div className="flex justify-between text-[11px] pt-1 theme-text-muted">
                  <span>
                    {cart.budgetStatus.exceedsBudget ? 'Over budget by' : 'Budget remaining'}
                  </span>
                  <span
                    className="font-semibold"
                    style={{
                      color: cart.budgetStatus.exceedsBudget ? 'var(--destructive)' : 'var(--safe)',
                    }}
                  >
                    ₹
                    {cart.budgetStatus.exceedsBudget
                      ? cart.budgetStatus.overageAmount.toFixed(2)
                      : Math.max(0, cart.budgetStatus.applicableBudget - cart.totalAmount).toFixed(2)}
                  </span>
                </div>
              )}
            </div>

            {/* Warnings */}
            {cart.warnings.length > 0 && (
              <div className="space-y-1.5">
                {cart.warnings.map((w, i) => (
                  <div key={i} className="flex gap-2 rounded-sm theme-warn px-3 py-2 text-[11.5px] leading-snug">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Review & Confirm Box */}
            {preview && (
              <div className="rounded-sm border theme-card p-3.5 space-y-3 animate-in">
                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span className="flex items-center gap-1 font-semibold" style={{ color: 'var(--safe)' }}>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Ready to place
                  </span>
                  <span className="flex items-center gap-1 theme-text-muted tabular">
                    <Clock className="w-3 h-3" />
                    {secsLeft > 0 ? fmtTime(secsLeft) : 'Expired'}
                  </span>
                </div>

                <label className="flex items-start gap-2 text-xs leading-snug cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reviewChecked}
                    onChange={(e) => setReviewChecked(e.target.checked)}
                    className="mt-0.5"
                    style={{ accentColor: 'var(--primary)' }}
                  />
                  <span>
                    I checked my items, total (<strong>₹{preview.breakdown.totalAmount.toFixed(2)}</strong>),
                    and delivery time ({preview.restaurant.etaMins} min).
                  </span>
                </label>

                {preview.requiresBudgetOverrideAck && (
                  <label className="flex items-start gap-2 text-xs leading-snug cursor-pointer">
                    <input
                      type="checkbox"
                      checked={budgetChecked}
                      onChange={(e) => setBudgetChecked(e.target.checked)}
                      className="mt-0.5"
                      style={{ accentColor: 'var(--primary)' }}
                    />
                    <span className="text-brand font-medium">
                      I approve going above my budget.
                    </span>
                  </label>
                )}

                {preview.requiresHighValueAck && (
                  <label className="flex items-start gap-2 text-xs leading-snug cursor-pointer">
                    <input
                      type="checkbox"
                      checked={highValueChecked}
                      onChange={(e) => setHighValueChecked(e.target.checked)}
                      className="mt-0.5"
                      style={{ accentColor: 'var(--primary)' }}
                    />
                    <span className="text-brand font-medium">
                      This order is over <strong>₹2,000</strong>. Confirm placing it.
                    </span>
                  </label>
                )}
              </div>
            )}
          </>
        )}

        {error && <div className="rounded-sm theme-danger px-3 py-2 text-xs">{error}</div>}
      </div>

      {cart && cart.items.length > 0 && (
        <div className="p-4 border-t theme-border theme-bg space-y-2 shrink-0">
          {!preview ? (
            <button
              disabled={busy}
              onClick={handlePreview}
              className="w-full rounded-sm btn-saffron font-semibold py-2.5 text-sm transition disabled:opacity-60"
            >
              {busy ? 'Checking…' : 'Review order'}
            </button>
          ) : (
            <button
              disabled={busy || !canPlace}
              onClick={handlePlaceOrder}
              className="w-full rounded-sm btn-saffron font-semibold py-2.5 text-sm transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {busy ? 'Placing order…' : 'Confirm & place order'}
            </button>
          )}
          <p className="text-[11px] text-center theme-text-muted">
            Nothing is ordered until you confirm above.
          </p>
        </div>
      )}
    </aside>
  );
}
