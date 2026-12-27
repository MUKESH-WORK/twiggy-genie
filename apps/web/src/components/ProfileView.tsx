import { useMemo, useState } from 'react';
import {
  Check,
  IndianRupee,
  Leaf,
  MapPin,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sprout,
  Egg,
  UtensilsCrossed,
} from 'lucide-react';
import { api, ApiError } from '../api';
import { CITIES, TRACKED_ALLERGENS, type Diet, type ProfileResponse } from '../types';

interface Props {
  data: ProfileResponse;
  onUpdated: (next: ProfileResponse) => void;
}

const DIET_OPTIONS: Array<{
  value: Diet;
  label: string;
  desc: string;
  icon: typeof Leaf;
}> = [
  { value: 'veg', label: 'Vegetarian', desc: 'Plant-based & dairy', icon: Leaf },
  { value: 'jain', label: 'Jain', desc: 'Strictly Jain-friendly', icon: Sprout },
  { value: 'eggetarian', label: 'Eggetarian', desc: 'Veg plus egg dishes', icon: Egg },
  { value: 'nonveg', label: 'Non-veg', desc: 'All menu categories', icon: UtensilsCrossed },
];

const BUDGET_PRESETS = [300, 500, 800, 1200];

export function ProfileView({ data, onUpdated }: Props) {
  const [city, setCity] = useState(data.profile.city);
  const [diet, setDiet] = useState<Diet>(data.profile.diet);
  const [allergens, setAllergens] = useState<string[]>(data.profile.allergens);
  const [budget, setBudget] = useState(String(data.profile.budget));
  const [address, setAddress] = useState(data.profile.deliveryAddress ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const initials = useMemo(() => {
    const raw = data.user.isEvalUser ? 'G' : data.user.fullName.trim();
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'U';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }, [data.user.fullName, data.user.isEvalUser]);

  const isDirty = useMemo(() => {
    const savedAllergens = [...data.profile.allergens].sort().join(',');
    const curAllergens = [...allergens].sort().join(',');
    return (
      city !== data.profile.city ||
      diet !== data.profile.diet ||
      Number(budget || 0) !== Number(data.profile.budget) ||
      (address.trim() || '') !== (data.profile.deliveryAddress ?? '') ||
      curAllergens !== savedAllergens
    );
  }, [city, diet, budget, address, allergens, data.profile]);

  const toggleAllergen = (a: string) => {
    setMessage(null);
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleReset = () => {
    setCity(data.profile.city);
    setDiet(data.profile.diet);
    setAllergens(data.profile.allergens);
    setBudget(String(data.profile.budget));
    setAddress(data.profile.deliveryAddress ?? '');
    setMessage(null);
    setError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const next = await api.updateProfile({
        city,
        diet,
        allergens,
        budget: Math.max(1, Number(budget) || 500),
        deliveryAddress: address.trim() || null,
      });
      onUpdated(next);
      setMessage('Preferences saved and active immediately.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save preferences.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 theme-surface overflow-hidden">
      {/* Crisp Top Bar (matches ChatView / DiscoverView) */}
      <header className="h-[60px] px-6 border-b theme-header flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5">
          <h1 className="font-display text-lg font-bold tracking-tight">Preferences</h1>
          <span className="hidden sm:inline text-xs theme-text-muted">
            · Safety rules applied on every search &amp; order
          </span>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-sm ${
            isDirty ? 'theme-pill-saffron' : 'theme-pill-safe'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          {isDirty ? 'Unsaved changes' : 'All changes saved'}
        </span>
      </header>

      {/* Centered Balanced Content */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6">
        <form onSubmit={handleSave} className="max-w-3xl mx-auto space-y-5 pb-6 animate-in">
          {/* Account Identity Card */}
          <section className="theme-card border rounded-sm p-5 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-12 h-12 rounded-sm btn-saffron grid place-items-center font-display text-lg font-bold shrink-0">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="font-display text-lg font-bold leading-snug truncate">
                  {data.user.isEvalUser ? 'Evaluation User' : data.user.fullName}
                </div>
                <div className="text-xs theme-text-muted truncate">{data.user.email}</div>
              </div>
            </div>
            <div className="flex flex-col items-start sm:items-end gap-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm theme-pill-safe text-[11px] font-semibold">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                {data.user.isEvalUser ? 'Temporary session' : 'Account synced'}
              </span>
              <span className="text-[11px] theme-text-muted">
                Rules update immediately on save
              </span>
            </div>
          </section>

          {/* Section 1: Diet Preference (Interactive 4-Card Picker) */}
          <section className="theme-card border rounded-sm p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Diet preference *</h2>
                <p className="text-xs theme-text-muted mt-0.5">
                  Genie strictly filters menus and blocks non-matching dishes.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5" role="radiogroup" aria-label="Diet preference">
              {DIET_OPTIONS.map(({ value, label, desc, icon: Icon }) => {
                const selected = diet === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => {
                      setMessage(null);
                      setDiet(value);
                    }}
                    className={`text-left rounded-sm border p-3.5 transition flex flex-col gap-1.5 ${
                      selected
                        ? 'theme-nav-active'
                        : 'theme-btn-ghost'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <Icon
                        className={`w-4 h-4 ${selected ? 'text-brand' : 'theme-text-muted'}`}
                        aria-hidden="true"
                      />
                      {selected && (
                        <span className="w-4 h-4 rounded-sm btn-saffron grid place-items-center">
                          <Check className="w-2.5 h-2.5" aria-hidden="true" />
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-semibold leading-tight">{label}</div>
                    <div className="text-[11px] theme-text-muted leading-snug">{desc}</div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Section 2: Allergies to Avoid */}
          <section className="theme-card border rounded-sm p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-sm font-semibold inline-flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-brand" aria-hidden="true" />
                  Allergies to avoid
                </h2>
                <p className="text-xs theme-text-muted mt-0.5">
                  Selected allergens—and dishes with unverified allergen tags—are blocked from your
                  cart.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-sm theme-pill-muted tabular">
                  {allergens.length} selected
                </span>
                {allergens.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setMessage(null);
                      setAllergens([]);
                    }}
                    className="text-[11px] font-semibold text-brand hover:underline"
                  >
                    Clear all
                  </button>
                )}
              </div>
            </div>

            <fieldset>
              <legend className="sr-only">Allergies to avoid</legend>
              <div className="flex flex-wrap gap-2">
                {TRACKED_ALLERGENS.map((a) => {
                  const active = allergens.includes(a);
                  return (
                    <button
                      key={a}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleAllergen(a)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium transition border capitalize ${
                        active ? 'btn-saffron border-transparent font-semibold' : 'theme-chip'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      {a.replace('_', ' ')}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </section>

          {/* Section 3: Budget & Location */}
          <div className="grid md:grid-cols-2 gap-4">
            {/* Budget Card */}
            <section className="theme-card border rounded-sm p-5 space-y-3.5">
              <div>
                <h2 className="text-sm font-semibold inline-flex items-center gap-1.5">
                  <IndianRupee className="w-4 h-4 text-brand" aria-hidden="true" />
                  Default order budget *
                </h2>
                <p className="text-xs theme-text-muted mt-0.5">
                  Applies per cart before fees. Orders over ₹2,000 require extra confirmation.
                </p>
              </div>
              <div>
                <label htmlFor="pref-budget" className="sr-only">
                  Default budget in rupees per cart
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold theme-text-muted">
                    ₹
                  </span>
                  <input
                    id="pref-budget"
                    type="number"
                    min={1}
                    max={1000000}
                    value={budget}
                    onChange={(e) => {
                      setMessage(null);
                      setBudget(e.target.value);
                    }}
                    className="w-full theme-input rounded-sm pl-8 pr-3.5 py-2.5 text-sm font-semibold tabular outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {BUDGET_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setMessage(null);
                      setBudget(String(preset));
                    }}
                    className={`px-2.5 py-1 rounded-sm text-xs font-mono tabular border transition ${
                      Number(budget) === preset ? 'theme-pill-saffron border-brand font-bold' : 'theme-chip'
                    }`}
                  >
                    ₹{preset}
                  </button>
                ))}
              </div>
            </section>

            {/* Location & Address Card */}
            <section className="theme-card border rounded-sm p-5 space-y-3.5">
              <div>
                <h2 className="text-sm font-semibold inline-flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-brand" aria-hidden="true" />
                  Location &amp; delivery
                </h2>
                <p className="text-xs theme-text-muted mt-0.5">
                  Used to pick nearby restaurants and estimate arrival times.
                </p>
              </div>
              <div className="space-y-2.5">
                <div>
                  <label htmlFor="pref-city" className="block text-[11px] font-medium theme-text-muted mb-1">
                    City *
                  </label>
                  <select
                    id="pref-city"
                    value={city}
                    onChange={(e) => {
                      setMessage(null);
                      setCity(e.target.value);
                    }}
                    className="w-full theme-input rounded-sm px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="pref-address"
                    className="block text-[11px] font-medium theme-text-muted mb-1"
                  >
                    Delivery address (optional)
                  </label>
                  <input
                    id="pref-address"
                    value={address}
                    onChange={(e) => {
                      setMessage(null);
                      setAddress(e.target.value);
                    }}
                    placeholder="Apartment, street, landmark"
                    className="w-full theme-input rounded-sm px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
                  />
                </div>
              </div>
            </section>
          </div>

          {/* Feedback Banners */}
          {message && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-sm theme-pill-safe px-4 py-2.5 text-xs font-medium flex items-center gap-2"
            >
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              {message}
            </div>
          )}
          {error && (
            <div role="alert" className="rounded-sm theme-danger px-4 py-2.5 text-xs">
              {error}
            </div>
          )}

          {/* Clean Action Bar */}
          <div className="flex items-center justify-end gap-2.5 pt-2">
            {isDirty && (
              <button
                type="button"
                disabled={saving}
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 rounded-sm theme-btn-ghost font-medium px-4 py-2.5 text-xs transition disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset
              </button>
            )}
            <button
              type="submit"
              disabled={saving || !isDirty}
              className={`rounded-sm font-semibold px-6 py-2.5 text-sm transition ${
                saving || !isDirty
                  ? 'theme-btn-ghost theme-text-muted cursor-not-allowed'
                  : 'btn-saffron'
              }`}
            >
              {saving ? 'Saving…' : 'Save preferences'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
