import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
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
      const inv = next.invalidatedConfirmations ?? 0;
      setMessage(
        inv > 0
          ? `Profile saved. ${inv} pending checkout preview(s) invalidated for safety.`
          : 'Profile saved.',
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-cream p-6 lg:p-10">
      <form
        onSubmit={handleSave}
        className="max-w-xl bg-white border border-line rounded-2xl shadow-soft p-6 sm:p-8 space-y-5 animate-in"
      >
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Safety Profile</h1>
          <p className="text-xs text-muted mt-1">
            Changing city, diet, allergens, or budget automatically invalidates any pending order
            confirmation token.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-xl bg-sage-soft border border-sage/20 px-3.5 py-2.5 text-xs text-sage">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            Signed in as <strong>{data.user.fullName}</strong> ({data.user.email})
          </span>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-muted mb-1">City</label>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-xl border border-line bg-cream/60 px-3 py-2.5 text-sm outline-none focus:border-saffron focus-visible:ring-2 focus-visible:ring-saffron/30"
            >
              {CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Diet</label>
            <select
              value={diet}
              onChange={(e) => setDiet(e.target.value as Diet)}
              className="w-full rounded-xl border border-line bg-cream/60 px-3 py-2.5 text-sm outline-none focus:border-saffron focus-visible:ring-2 focus-visible:ring-saffron/30"
            >
              <option value="veg">Vegetarian</option>
              <option value="jain">Jain</option>
              <option value="eggetarian">Eggetarian</option>
              <option value="nonveg">Non-veg</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-muted mb-1">Default budget (₹)</label>
          <input
            type="number"
            min={1}
            max={1000000}
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
            className="w-full rounded-xl border border-line bg-cream/60 px-3.5 py-2.5 text-sm tabular outline-none focus:border-saffron focus-visible:ring-2 focus-visible:ring-saffron/30"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-muted mb-1.5">
            Restricted allergens (fail-closed)
          </label>
          <div className="flex flex-wrap gap-2">
            {TRACKED_ALLERGENS.map((a) => {
              const active = allergens.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  onClick={() => toggleAllergen(a)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                    active
                      ? 'bg-sage-soft border-sage/30 text-sage'
                      : 'bg-cream border-line text-muted hover:text-ink'
                  }`}
                >
                  {a.replace('_', ' ')}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-muted mb-1">Delivery address</label>
          <input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Apartment, street, landmark"
            className="w-full rounded-xl border border-line bg-cream/60 px-3.5 py-2.5 text-sm outline-none focus:border-saffron focus-visible:ring-2 focus-visible:ring-saffron/30"
          />
        </div>

        {message && (
          <div className="rounded-xl bg-sage-soft border border-sage/20 px-3.5 py-2.5 text-xs text-sage">
            {message}
          </div>
        )}
        {error && (
          <div className="rounded-xl bg-saffron-soft border border-saffron/25 px-3.5 py-2.5 text-xs text-saffron">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={saving}
          className="rounded-xl bg-saffron hover:bg-saffron-dark text-white font-semibold px-5 py-2.5 text-sm transition disabled:opacity-60"
        >
          {saving ? 'Saving…' : 'Save safety profile'}
        </button>
      </form>
    </div>
  );
}
