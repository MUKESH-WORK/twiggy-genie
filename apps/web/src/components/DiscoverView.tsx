import { useEffect, useState } from 'react';
import { Clock, Flame, Plus, Search, ShieldAlert, ShieldCheck, Star, X } from 'lucide-react';
import { api, ApiError } from '../api';
import type { CartView, MenuResponse, Restaurant, UserProfile } from '../types';
import { CITIES } from '../types';

interface Props {
  profile: UserProfile;
  onCartChange: (cart: CartView) => void;
}

export function DiscoverView({ profile, onCartChange }: Props) {
  const [query, setQuery] = useState('');
  const [city, setCity] = useState(profile.city);
  const [diet, setDiet] = useState<string>(profile.diet);
  const [openOnly, setOpenOnly] = useState(true);
  const [maxPrice, setMaxPrice] = useState('');
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<MenuResponse | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [showUnsafe, setShowUnsafe] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const fetchList = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.searchRestaurants({
        query: query.trim() || undefined,
        city,
        diet: diet || undefined,
        maxPrice: maxPrice ? Number(maxPrice) : undefined,
        openOnly,
      });
      setRestaurants(res.restaurants);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load restaurants.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchList();
  }, [city, diet, openOnly]);

  const openMenu = async (rid: string, includeUnsafe = false) => {
    setMenuLoading(true);
    setError(null);
    try {
      const m = await api.getMenu(rid, includeUnsafe);
      setSelected(m);
      setShowUnsafe(includeUnsafe);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load menu.');
    } finally {
      setMenuLoading(false);
    }
  };

  const addDish = async (dishId: string, dishName: string) => {
    setError(null);
    try {
      const next = await api.addCartItem({ dishId, quantity: 1, mode: 'add' });
      onCartChange(next);
      setToast(`Added ${dishName} to cart`);
      setTimeout(() => setToast(null), 2200);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CROSS_RESTAURANT_CONFLICT') {
        if (window.confirm(`${err.message}\n\nReplace your current cart?`)) {
          const replaced = await api.addCartItem({
            dishId,
            quantity: 1,
            mode: 'add',
            replaceCart: true,
          });
          onCartChange(replaced);
          setToast(`Switched cart & added ${dishName}`);
          setTimeout(() => setToast(null), 2200);
        }
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Could not add dish.');
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-cream overflow-hidden relative">
      {/* Header & Filters */}
      <div className="px-6 py-4 bg-cream border-b border-line space-y-3">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight">Discover</h1>
            <p className="text-xs text-muted">
              Real catalog filtered by your safety rules · {restaurants.length} matches
            </p>
          </div>
          {toast && (
            <div className="px-3 py-1.5 rounded-full bg-sage-soft text-sage text-xs font-medium animate-in">
              ✓ {toast}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && fetchList()}
              placeholder="Search restaurant or cuisine…"
              className="w-full rounded-xl border border-line bg-white pl-9 pr-3 py-2 text-sm outline-none focus:border-saffron focus-visible:ring-2 focus-visible:ring-saffron/30"
            />
          </div>
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-saffron focus-visible:ring-2 focus-visible:ring-saffron/30"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={diet}
            onChange={(e) => setDiet(e.target.value)}
            className="rounded-xl border border-line bg-white px-3 py-2 text-sm outline-none focus:border-saffron focus-visible:ring-2 focus-visible:ring-saffron/30"
          >
            <option value="">All diets</option>
            <option value="veg">Veg</option>
            <option value="jain">Jain</option>
            <option value="eggetarian">Eggetarian</option>
            <option value="nonveg">Non-veg</option>
          </select>
          <input
            type="number"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="Max ₹"
            className="w-24 rounded-xl border border-line bg-white px-3 py-2 text-sm tabular outline-none focus:border-saffron focus-visible:ring-2 focus-visible:ring-saffron/30"
          />
          <label className="inline-flex items-center gap-1.5 text-xs font-medium bg-white border border-line rounded-xl px-3 py-2 cursor-pointer">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              className="accent-saffron"
            />
            Open only
          </label>
          <button
            onClick={fetchList}
            className="rounded-xl bg-ink text-cream px-4 py-2 text-xs font-semibold hover:bg-ink/90 transition"
          >
            Apply
          </button>
        </div>

        {error && (
          <div className="rounded-xl bg-saffron-soft border border-saffron/25 px-3 py-2 text-xs text-saffron">
            {error}
          </div>
        )}
      </div>

      {/* Grid */}
      <div className="flex-1 overflow-y-auto p-6">
        {loading ? (
          <div className="text-sm text-muted">Loading restaurants…</div>
        ) : restaurants.length === 0 ? (
          <div className="text-sm text-muted">No matching restaurants found. Try widening filters.</div>
        ) : (
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {restaurants.map((r) => (
              <button
                key={r.id}
                onClick={() => openMenu(r.id, false)}
                className="text-left bg-white border border-line hover:border-saffron/50 rounded-2xl p-4 shadow-soft hover:shadow-float transition flex flex-col gap-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-display text-lg font-semibold leading-snug truncate">
                      {r.name}
                    </div>
                    <div className="text-xs text-muted mt-0.5">
                      {r.cuisine} · {r.openHours}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-full shrink-0 ${
                      r.isOpen ? 'bg-sage-soft text-sage' : 'bg-sand text-muted'
                    }`}
                  >
                    {r.isOpen ? 'OPEN' : 'CLOSED'}
                  </span>
                </div>

                <p className="text-xs text-muted line-clamp-2 leading-relaxed">{r.description}</p>

                <div className="flex items-center justify-between pt-2 border-t border-dashed border-line text-xs tabular mt-auto">
                  <span className="inline-flex items-center gap-1 font-semibold">
                    <Star className="w-3.5 h-3.5 text-saffron fill-saffron" />
                    {r.rating.toFixed(1)}
                  </span>
                  <span className="text-muted">Avg ₹{r.avgDishPrice}</span>
                  <span className="inline-flex items-center gap-1 text-muted">
                    <Clock className="w-3.5 h-3.5" />
                    {r.etaMins}m
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Menu Drawer */}
      {(selected || menuLoading) && (
        <div className="absolute inset-0 bg-ink/30 backdrop-blur-[1px] flex justify-end z-20">
          <div className="w-full max-w-lg bg-white h-full border-l border-line shadow-float flex flex-col animate-in">
            {menuLoading || !selected ? (
              <div className="p-6 text-sm text-muted">Loading safe menu…</div>
            ) : (
              <>
                <div className="p-5 border-b border-line flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-display text-xl font-semibold">{selected.restaurant.name}</h2>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amberwarm-soft text-amberwarm">
                        untrusted_catalog
                      </span>
                    </div>
                    <p className="text-xs text-muted mt-1">{selected.restaurant.description}</p>
                    <div className="flex items-center gap-3 mt-2 text-[11px] font-mono text-muted">
                      <span>{selected.dishes.length} shown</span>
                      {selected.hiddenUnsafeCount > 0 && (
                        <button
                          onClick={() => openMenu(selected.restaurant.id, !showUnsafe)}
                          className="text-saffron underline"
                        >
                          {showUnsafe
                            ? 'Hide unsafe dishes'
                            : `${selected.hiddenUnsafeCount} unsafe hidden (show)`}
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={() => setSelected(null)}
                    className="p-1.5 rounded-lg hover:bg-sand text-muted"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-3">
                  {selected.dishes.length === 0 ? (
                    <div className="text-sm text-muted">
                      No dishes match your active safety profile here.
                    </div>
                  ) : (
                    selected.dishes.map((d) => (
                      <div
                        key={d.id}
                        className={`rounded-xl border p-3.5 flex items-start justify-between gap-3 ${
                          d.safetyStatus === 'SAFE'
                            ? 'border-line bg-cream/40'
                            : 'border-saffron/30 bg-saffron-soft/40'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm font-semibold">{d.name}</div>
                          <div className="flex items-center flex-wrap gap-2 text-[11px] text-muted tabular">
                            <span className="capitalize">{d.jainFriendly ? 'Jain' : d.vegType}</span>
                            <span className="inline-flex items-center gap-0.5">
                              <Flame className="w-3 h-3 text-saffron" />
                              {d.spiceLevel}/5
                            </span>
                            <span>{d.etaMins}m ETA</span>
                            <span>
                              {d.allergenStatus === 'UNKNOWN'
                                ? 'Allergens: unknown'
                                : `Allergens: ${d.allergens.join(', ')}`}
                            </span>
                          </div>
                          {d.safetyStatus === 'SAFE' ? (
                            <div className="inline-flex items-center gap-1 text-[11px] text-sage font-medium">
                              <ShieldCheck className="w-3 h-3" /> Safe for your profile
                            </div>
                          ) : (
                            <div className="inline-flex items-start gap-1 text-[11px] text-saffron font-medium">
                              <ShieldAlert className="w-3 h-3 mt-0.5 shrink-0" />
                              <span>{d.blockedReason}</span>
                            </div>
                          )}
                        </div>
                        <button
                          disabled={d.safetyStatus !== 'SAFE' || !selected.restaurant.isOpen}
                          onClick={() => addDish(d.id, d.name)}
                          className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold tabular shrink-0 bg-saffron-soft text-saffron border border-saffron/20 hover:bg-saffron hover:text-white transition disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Plus className="w-3.5 h-3.5" /> ₹{d.price}
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
