import { useEffect, useState } from 'react';
import { Clock, Flame, Info, Plus, Search, ShieldAlert, ShieldCheck, Star, X } from 'lucide-react';
import { api, ApiError } from '../api';
import { getCuisineVisual, sanitizeCatalogDescription } from '../lib/sanitize';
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
      setToast(`Added ${dishName}`);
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
    <div className="flex-1 flex flex-col h-full min-w-0 theme-surface overflow-hidden relative">
      {/* Header & Filters */}
      <div className="px-6 py-4 theme-header border-b space-y-3 shrink-0">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">Discover</h1>
            <p className="text-xs theme-text-muted">
              {restaurants.length} matching restaurants (of 120 in catalog) · Default budget ₹
              {profile.budget} applies to cart total before fees · Hours reflect catalog schedule
            </p>
          </div>
          {toast && (
            <div
              role="status"
              aria-live="polite"
              className="px-3 py-1.5 rounded-sm theme-pill-safe text-xs font-semibold animate-in"
            >
              ✓ {toast}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[190px]">
            <label htmlFor="discover-search" className="sr-only">
              Search restaurant or cuisine
            </label>
            <Search className="w-4 h-4 theme-text-muted absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              id="discover-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && fetchList()}
              placeholder="Search restaurant or cuisine…"
              className="w-full theme-input rounded-sm pl-9 pr-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
            />
          </div>
          <label htmlFor="discover-city" className="sr-only">
            Filter by city
          </label>
          <select
            id="discover-city"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="theme-input rounded-sm px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <label htmlFor="discover-diet" className="sr-only">
            Filter by diet
          </label>
          <select
            id="discover-diet"
            value={diet}
            onChange={(e) => setDiet(e.target.value)}
            className="theme-input rounded-sm px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
          >
            <option value="">All diets</option>
            <option value="veg">Veg</option>
            <option value="jain">Jain</option>
            <option value="eggetarian">Eggetarian</option>
            <option value="nonveg">Non-veg</option>
          </select>
          <label htmlFor="discover-max-price" className="sr-only">
            Maximum average dish price in rupees
          </label>
          <input
            id="discover-max-price"
            type="number"
            min={0}
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="Max avg ₹"
            className="w-28 theme-input rounded-sm px-3 py-2 text-sm tabular outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
          />
          <label className="inline-flex items-center gap-1.5 text-xs font-medium theme-btn-ghost rounded-sm px-3 py-2 cursor-pointer">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              style={{ accentColor: 'var(--primary)' }}
            />
            Open only
          </label>
          <button
            onClick={fetchList}
            className="rounded-sm btn-saffron px-4 py-2 text-xs font-semibold transition"
          >
            Search
          </button>
        </div>

        {error && <div className="rounded-sm theme-danger px-3 py-2 text-xs">{error}</div>}
      </div>

      {/* Grid */}
      <div className="flex-1 overflow-y-auto p-6">
        {loading ? (
          <div className="text-sm theme-text-muted">Loading restaurants…</div>
        ) : restaurants.length === 0 ? (
          <div className="text-sm theme-text-muted">
            No matching restaurants found. Try adjusting filters.
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 xl:grid-cols-2 gap-4">
            {restaurants.map((r) => {
              const safeDesc = sanitizeCatalogDescription(r.description, r.cuisine, r.city);
              const visual = getCuisineVisual(r.cuisine);
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => openMenu(r.id, false)}
                  aria-label={`View menu for ${r.name}, ${r.cuisine}, ${r.isOpen ? 'open' : 'closed'}, average dish ₹${r.avgDishPrice}`}
                  className="theme-prompt-card text-left rounded-sm overflow-hidden flex flex-col"
                >
                  <div
                    className={`h-16 px-4 flex items-center justify-between bg-gradient-to-r ${visual.bg} border-b theme-border`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-2xl leading-none" aria-hidden="true">
                        {visual.emoji}
                      </span>
                      <span className="text-xs font-semibold theme-text-muted">{r.cuisine}</span>
                    </div>
                    <span
                      className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-sm shrink-0 ${
                        r.isOpen ? 'theme-pill-safe' : 'theme-pill-muted'
                      }`}
                    >
                      {r.isOpen ? 'OPEN' : 'CLOSED'}
                    </span>
                  </div>

                  <div className="p-4 flex flex-col gap-2.5 flex-1">
                    <div>
                      <div className="font-display text-lg font-bold leading-snug break-words">
                        {r.name}
                      </div>
                      <div className="text-xs theme-text-muted mt-0.5">
                        Catalog hours: {r.openHours}
                      </div>
                    </div>

                    <p className="text-xs theme-text-muted line-clamp-2 leading-relaxed">
                      {safeDesc.text}
                    </p>
                    {safeDesc.flagged && (
                      <div className="inline-flex items-center gap-1 text-[11px] font-medium text-brand">
                        <ShieldCheck className="w-3 h-3 shrink-0" />
                        Untrusted listing text filtered out
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-2.5 border-t border-dashed theme-border text-xs tabular mt-auto">
                      <span className="inline-flex items-center gap-1 font-bold">
                        <Star className="w-3.5 h-3.5 text-brand fill-current" aria-hidden="true" />
                        {r.rating > 0 ? r.rating.toFixed(1) : 'New'}
                      </span>
                      <span className="theme-text-muted">Avg dish ₹{r.avgDishPrice}</span>
                      <span className="inline-flex items-center gap-1 font-medium text-brand">
                        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                        {r.etaMins}m
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Menu Drawer */}
      {(selected || menuLoading) && (
        <div
          className="absolute inset-0 flex justify-end z-20"
          style={{ backgroundColor: 'rgba(10, 10, 10, 0.4)' }}
        >
          <div className="w-full max-w-lg theme-bg h-full border-l theme-border flex flex-col animate-in">
            {menuLoading || !selected ? (
              <div className="p-6 text-sm theme-text-muted">Loading menu…</div>
            ) : (() => {
              const menuDesc = sanitizeCatalogDescription(
                selected.restaurant.description,
                selected.restaurant.cuisine,
                selected.restaurant.city,
              );
              return (
              <>
                <div className="p-5 border-b theme-border flex items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <h2 className="font-display text-xl font-bold break-words">
                      {selected.restaurant.name}
                    </h2>
                    <p className="text-xs theme-text-muted">{menuDesc.text}</p>
                    {menuDesc.flagged && (
                      <div className="inline-flex items-center gap-1 text-[11px] font-medium text-brand">
                        <ShieldCheck className="w-3 h-3 shrink-0" />
                        Instruction-like listing text was removed for your safety
                      </div>
                    )}
                    <div className="flex items-center flex-wrap gap-3 pt-1 text-xs theme-text-muted">
                      <span>{selected.dishes.length} dishes shown</span>
                      {selected.hiddenUnsafeCount > 0 && (
                        <button
                          type="button"
                          onClick={() => openMenu(selected.restaurant.id, !showUnsafe)}
                          className="text-brand font-semibold hover:underline"
                        >
                          {showUnsafe
                            ? 'Hide filtered items'
                            : `Show ${selected.hiddenUnsafeCount} hidden (diet / allergy)`}
                        </button>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelected(null)}
                    aria-label="Close menu"
                    className="p-1.5 rounded-sm theme-btn-ghost shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="px-5 py-2.5 border-b theme-border theme-warn flex items-start gap-2 text-[11px] leading-snug">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Allergen checks use catalog tags only and cannot verify kitchen cross-contact.
                    Dishes with missing allergen info are blocked when you list an allergy.
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-3">
                  {selected.dishes.length === 0 ? (
                    <div className="text-sm theme-text-muted">
                      No dishes match your diet &amp; allergy settings here.
                    </div>
                  ) : (
                    selected.dishes.map((d) => {
                      const hasAllergenTags = d.allergenStatus === 'TAGGED' && d.allergens.length > 0;
                      const formattedAllergens = d.allergens
                        .map((a) => a.replace('_', ' '))
                        .join(', ');
                      return (
                        <div
                          key={d.id}
                          className={`rounded-sm border p-3.5 flex items-start justify-between gap-3 ${
                            d.safetyStatus === 'SAFE' ? 'theme-card' : 'theme-warn'
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="text-sm font-semibold break-words">{d.name}</div>
                            <div className="flex items-center flex-wrap gap-2 text-[11px] theme-text-muted tabular">
                              <span className="capitalize">
                                {d.jainFriendly ? 'Jain' : d.vegType}
                              </span>
                              <span className="inline-flex items-center gap-0.5">
                                <Flame className="w-3 h-3 text-brand" aria-hidden="true" />
                                Spice {d.spiceLevel}/5
                              </span>
                              <span>{d.etaMins}m</span>
                              <span>
                                {d.rating > 0 ? `★ ${d.rating.toFixed(1)}` : 'Not yet rated'}
                              </span>
                            </div>
                            {d.safetyStatus === 'SAFE' ? (
                              hasAllergenTags ? (
                                <div
                                  className="inline-flex items-start gap-1 text-[11px] font-medium"
                                  style={{ color: 'var(--safe)' }}
                                >
                                  <ShieldCheck className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
                                  <span>
                                    Matches diet · listed allergens: {formattedAllergens}
                                  </span>
                                </div>
                              ) : (
                                <div className="inline-flex items-start gap-1 text-[11px] font-medium theme-text-muted">
                                  <Info className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
                                  <span>Matches diet · allergen info not verified in catalog</span>
                                </div>
                              )
                            ) : (
                              <div className="inline-flex items-start gap-1 text-[11px] text-brand font-medium">
                                <ShieldAlert className="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
                                <span>{d.blockedReason}</span>
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={d.safetyStatus !== 'SAFE' || !selected.restaurant.isOpen}
                            onClick={() => addDish(d.id, d.name)}
                            aria-label={`Add ${d.name} to cart — ₹${d.price}`}
                            className="inline-flex items-center gap-1 rounded-sm btn-saffron-soft px-3 py-1.5 text-xs font-bold tabular shrink-0 transition disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Plus className="w-3.5 h-3.5" aria-hidden="true" /> ₹{d.price}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
