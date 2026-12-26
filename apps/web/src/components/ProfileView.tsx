import { useState } from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../api';
import { CITIES, TRACKED_ALLERGENS, type Diet, type ProfileResponse } from '../types';

interface Props {
  data: ProfileResponse;
  onUpdated: (next: ProfileResponse) => void;
}

export function ProfileView({ data, onUpdated }: Props) {
  const [city, setCity] = useState(data.profile.city);
  const [diet, setDiet] = useState<Diet>(data.profile.diet);
  const [allergens, setAllergens] = useState<string[]>(data.profile.allergens);
  const [budget, setBudget] = useState(String(data.profile.budget));
  const [address, setAddress] = useState(data.profile.deliveryAddress ?? '');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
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
      setMessage('Preferences saved.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save preferences.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto theme-surface p-6 lg:p-10">
      <form
        onSubmit={handleSave}
        className="max-w-xl theme-card border rounded-sm p-6 sm:p-8 space-y-5 animate-in"
      >
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Preferences</h1>
          <p className="text-xs theme-text-muted mt-1">
            Genie uses these rules automatically on every search and order. Changes take effect
            immediately when you save.
          </p>
        </div>

        <div className="flex items-start gap-2 rounded-sm theme-pill-safe px-3.5 py-2.5 text-xs">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            Signed in as{' '}
            <strong>{data.user.isEvalUser ? 'Guest' : data.user.fullName}</strong>.{' '}
            {data.user.isEvalUser
              ? 'Guest preferences apply only to this temporary session and are not linked to an email account.'
              : 'Your preferences are saved to your account across visits.'}
          </span>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="pref-city" className="block text-xs font-medium theme-text-muted mb-1">
              City *
            </label>
            <select
              id="pref-city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full theme-input rounded-sm px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="pref-diet" className="block text-xs font-medium theme-text-muted mb-1">
              Diet *
            </label>
            <select
              id="pref-diet"
              value={diet}
              onChange={(e) => setDiet(e.target.value as Diet)}
              className="w-full theme-input rounded-sm px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
            >
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-veg</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="pref-budget" className="block text-xs font-medium theme-text-muted mb-1">
            Default budget (₹ per cart, before fees) *
          </label>
          <input
            id="pref-budget"
            type="number"
            min={1}
            max={1000000}
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            className="w-full theme-input rounded-sm px-3.5 py-2.5 text-sm tabular outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
          />
        </div>

        <fieldset>
          <legend className="block text-xs font-medium theme-text-muted mb-1.5">
            Allergies to avoid (selected items are strictly blocked)
          </legend>
          <div className="flex flex-wrap gap-2">
            {TRACKED_ALLERGENS.map((a) => {
              const active = allergens.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleAllergen(a)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium transition border ${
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

        <div>
          <label htmlFor="pref-address" className="block text-xs font-medium theme-text-muted mb-1">
            Delivery address (optional)
          </label>
          <input
            id="pref-address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Apartment, street, landmark"
            className="w-full theme-input rounded-sm px-3.5 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
          />
        </div>

        {message && (
          <div className="rounded-sm theme-pill-safe px-3.5 py-2.5 text-xs font-medium">
            ✓ {message}
          </div>
        )}
        {error && <div className="rounded-sm theme-danger px-3.5 py-2.5 text-xs">{error}</div>}

        <button
          type="submit"
          disabled={saving}
          className="rounded-sm btn-saffron font-semibold px-5 py-2.5 text-sm transition disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save preferences'}
        </button>
      </form>
    </div>
  );
}
