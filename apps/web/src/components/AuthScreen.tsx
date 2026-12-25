import { useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Info, Moon, Sun } from 'lucide-react';
import { api, ApiError, setStoredToken } from '@/api';
import { BrandLogo } from '@/components/BrandLogo';
import { CITIES, TRACKED_ALLERGENS, type Diet, type ProfileResponse } from '@/types';

interface Props {
  initialMode?: 'login' | 'register';
  dark: boolean;
  onToggleTheme: () => void;
  onBack?: () => void;
  onAuthenticated: (data: ProfileResponse) => void;
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export function AuthScreen({
  initialMode = 'login',
  dark,
  onToggleTheme,
  onBack,
  onAuthenticated,
}: Props) {
  const [isSignUp, setIsSignUp] = useState(initialMode === 'register');

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPw, setShowLoginPw] = useState(false);

  // Sign up state
  const [fullName, setFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPw, setShowRegPw] = useState(false);
  const [city, setCity] = useState<string>('Chennai');
  const [diet, setDiet] = useState<Diet>('veg');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState('500');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [googleNotice, setGoogleNotice] = useState(false);

  const flipTo = (signUp: boolean) => {
    setError(null);
    setGoogleNotice(false);
    setIsSignUp(signUp);
  };

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setGoogleNotice(false);
    setLoading(true);
    try {
      const res = await api.login(loginEmail.trim(), loginPassword);
      setStoredToken(res.token);
      onAuthenticated({ user: res.user, profile: res.profile });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setGoogleNotice(false);
    setLoading(true);
    try {
      const res = await api.register({
        email: regEmail.trim(),
        password: regPassword,
        fullName: fullName.trim(),
        city,
        diet,
        allergens,
        budget: Math.max(1, Number(budget) || 500),
      });
      setStoredToken(res.token);
      onAuthenticated({ user: res.user, profile: res.profile });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create account right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleGuestTry = async () => {
    setError(null);
    setGoogleNotice(false);
    setLoading(true);
    try {
      const { token } = await api.createDemoToken({
        diet,
        allergens,
        city,
        budget: Math.max(100, Number(budget) || 500),
      });
      setStoredToken(token);
      const prof = await api.getProfile();
      onAuthenticated(prof);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start guest session.');
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    'w-full theme-input px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/30 transition rounded-sm';

  return (
    <div className="h-screen overflow-hidden theme-bg flex flex-col relative transition-colors duration-200">
      {/* Subtle Saffron Swirls */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0" aria-hidden="true">
        <svg
          className="absolute top-0 left-0 -translate-x-1/3 -translate-y-1/3 opacity-10 text-brand"
          width="540"
          height="540"
          viewBox="0 0 600 600"
          fill="none"
        >
          <path
            d="M515.266 181.33C377.943 51.564 128.537 136.256 50.8123 293.565C-26.9127 450.874 125.728 600 125.728 600"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <svg
          className="absolute bottom-0 right-0 translate-x-1/4 translate-y-1/4 opacity-10 text-brand"
          width="620"
          height="620"
          viewBox="0 0 700 700"
          fill="none"
        >
          <path
            d="M26.8838 528.274C193.934 689.816 480.051 637.218 594.397 451.983C708.742 266.748 543.953 2.22235 543.953 2.22235"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>

      {/* Minimal Top Bar */}
      <header className="relative z-20 h-16 shrink-0 border-b theme-header transition-colors duration-200">
        <div className="w-full px-6 sm:px-10 h-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandLogo size={38} />
            <span className="font-display text-xl font-bold tracking-tight">Twiggy Genie</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle color theme"
              className="p-2 theme-btn-ghost transition rounded-sm"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 text-xs font-medium theme-btn-ghost px-3 py-2 transition rounded-sm"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Home
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Centered Single-Screen 3D Flip Card */}
      <main className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center px-4 py-3 gap-3">
        <div className="w-full max-w-[420px] flip-perspective">
          <div className={`flip-card-inner ${isSignUp ? 'is-flipped' : ''}`}>
            {/* FRONT — SIGN IN */}
            <section
              aria-hidden={isSignUp}
              className={`flip-face border theme-card p-6 flex flex-col gap-4 transition-colors duration-200 ${
                isSignUp ? 'flip-face-inactive' : 'flip-face-active'
              }`}
            >
              <div className="space-y-4">
                <div className="text-center space-y-1">
                  <div className="flex justify-center mb-1">
                    <BrandLogo size={48} />
                  </div>
                  <h1 className="font-display text-2xl font-bold tracking-tight">
                    Welcome back
                  </h1>
                  <p className="text-xs theme-text-muted">Sign in to start ordering with Genie.</p>
                </div>

                <button
                  type="button"
                  disabled={loading}
                  tabIndex={isSignUp ? -1 : 0}
                  onClick={() => setGoogleNotice(true)}
                  className="w-full flex items-center justify-center gap-2.5 theme-btn-ghost font-medium py-2.5 px-4 text-sm transition rounded-sm disabled:opacity-60"
                >
                  <GoogleMark />
                  Continue with Google
                </button>

                {googleNotice && !isSignUp && (
                  <div className="flex items-start gap-2 btn-saffron-soft px-3 py-2 text-[11.5px] leading-snug animate-in">
                    <Info className="w-3.5 h-3.5 text-brand shrink-0 mt-0.5" />
                    <span>
                      Google sign-in is coming soon. Please use your email or continue as a guest.
                    </span>
                  </div>
                )}

                <div className="relative">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t theme-border" />
                  </div>
                  <div className="relative flex justify-center">
                    <span className="theme-divider-label px-2.5 text-[11px]">or</span>
                  </div>
                </div>

                <form onSubmit={handleLogin} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium theme-text-muted mb-1">Email</label>
                    <input
                      required
                      type="email"
                      tabIndex={isSignUp ? -1 : 0}
                      autoComplete="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="you@example.com"
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium theme-text-muted mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        required
                        type={showLoginPw ? 'text' : 'password'}
                        tabIndex={isSignUp ? -1 : 0}
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Your password"
                        className={`${inputClass} pr-9`}
                      />
                      <button
                        type="button"
                        tabIndex={isSignUp ? -1 : 0}
                        onClick={() => setShowLoginPw((v) => !v)}
                        aria-label={showLoginPw ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 theme-text-muted hover:text-brand p-1 transition"
                      >
                        {showLoginPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {error && !isSignUp && <div className="theme-error text-xs px-3 py-2">{error}</div>}

                  <button
                    type="submit"
                    disabled={loading}
                    tabIndex={isSignUp ? -1 : 0}
                    className="w-full inline-flex items-center justify-center gap-2 btn-saffron font-semibold py-2.5 px-4 text-sm transition rounded-sm disabled:opacity-60"
                  >
                    {loading ? 'Signing in…' : 'Sign in'}
                    {!loading && <ArrowRight className="w-4 h-4" />}
                  </button>
                </form>
              </div>

              <div className="pt-3 border-t theme-border text-center text-xs theme-text-muted">
                New to Twiggy Genie?{' '}
                <button
                  type="button"
                  tabIndex={isSignUp ? -1 : 0}
                  onClick={() => flipTo(true)}
                  className="font-semibold text-brand hover:underline underline-offset-4 transition"
                >
                  Create an account
                </button>
              </div>
            </section>

            {/* BACK — SIGN UP */}
            <section
              aria-hidden={!isSignUp}
              className={`flip-face flip-face-back border theme-card p-6 flex flex-col gap-3.5 transition-colors duration-200 ${
                !isSignUp ? 'flip-face-inactive' : 'flip-face-active'
              }`}
            >
              <div className="space-y-3">
                <div className="text-center space-y-1">
                  <div className="flex justify-center">
                    <BrandLogo size={38} />
                  </div>
                  <h1 className="font-display text-2xl font-bold tracking-tight">
                    Create your account
                  </h1>
                </div>

                <button
                  type="button"
                  disabled={loading}
                  tabIndex={!isSignUp ? -1 : 0}
                  onClick={() => setGoogleNotice(true)}
                  className="w-full flex items-center justify-center gap-2.5 theme-btn-ghost font-medium py-2 px-4 text-sm transition rounded-sm disabled:opacity-60"
                >
                  <GoogleMark />
                  Sign up with Google
                </button>

                {googleNotice && isSignUp && (
                  <div className="flex items-start gap-2 btn-saffron-soft px-3 py-1.5 text-[11px] leading-snug animate-in">
                    <Info className="w-3.5 h-3.5 text-brand shrink-0 mt-0.5" />
                    <span>Google sign-up is coming soon. Please use your email below.</span>
                  </div>
                )}

                <form onSubmit={handleRegister} className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium theme-text-muted mb-1">
                        Name
                      </label>
                      <input
                        required
                        tabIndex={!isSignUp ? -1 : 0}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Your name"
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium theme-text-muted mb-1">
                        Budget (₹)
                      </label>
                      <input
                        type="number"
                        min={50}
                        max={50000}
                        tabIndex={!isSignUp ? -1 : 0}
                        value={budget}
                        onChange={(e) => setBudget(e.target.value)}
                        className={`${inputClass} tabular`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium theme-text-muted mb-1">
                      Email
                    </label>
                    <input
                      required
                      type="email"
                      tabIndex={!isSignUp ? -1 : 0}
                      autoComplete="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="you@example.com"
                      className={inputClass}
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium theme-text-muted mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        required
                        type={showRegPw ? 'text' : 'password'}
                        tabIndex={!isSignUp ? -1 : 0}
                        autoComplete="new-password"
                        minLength={8}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="At least 8 characters"
                        className={`${inputClass} pr-9`}
                      />
                      <button
                        type="button"
                        tabIndex={!isSignUp ? -1 : 0}
                        onClick={() => setShowRegPw((v) => !v)}
                        aria-label={showRegPw ? 'Hide password' : 'Show password'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 theme-text-muted hover:text-brand p-1 transition"
                      >
                        {showRegPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium theme-text-muted mb-1">
                        City
                      </label>
                      <select
                        tabIndex={!isSignUp ? -1 : 0}
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className={inputClass}
                      >
                        {CITIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium theme-text-muted mb-1">
                        Diet
                      </label>
                      <select
                        tabIndex={!isSignUp ? -1 : 0}
                        value={diet}
                        onChange={(e) => setDiet(e.target.value as Diet)}
                        className={inputClass}
                      >
                        <option value="veg">Vegetarian</option>
                        <option value="jain">Jain</option>
                        <option value="eggetarian">Eggetarian</option>
                        <option value="nonveg">Non-veg</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium theme-text-muted mb-1">
                      Allergies to avoid
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {TRACKED_ALLERGENS.map((a) => {
                        const active = allergens.includes(a);
                        return (
                          <button
                            key={a}
                            type="button"
                            tabIndex={!isSignUp ? -1 : 0}
                            onClick={() => toggleAllergen(a)}
                            className={`px-2 py-0.5 text-[11px] font-medium transition rounded-sm ${
                              active ? 'theme-chip-active' : 'theme-chip'
                            }`}
                          >
                            {a.replace('_', ' ')}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {error && isSignUp && <div className="theme-error text-xs px-3 py-1.5">{error}</div>}

                  <button
                    type="submit"
                    disabled={loading}
                    tabIndex={!isSignUp ? -1 : 0}
                    className="w-full inline-flex items-center justify-center gap-2 btn-saffron font-semibold py-2.5 px-4 text-sm transition rounded-sm disabled:opacity-60"
                  >
                    {loading ? 'Creating account…' : 'Create account'}
                    {!loading && <ArrowRight className="w-4 h-4" />}
                  </button>
                </form>
              </div>

              <div className="pt-2.5 border-t theme-border text-center text-xs theme-text-muted">
                Already have an account?{' '}
                <button
                  type="button"
                  tabIndex={!isSignUp ? -1 : 0}
                  onClick={() => flipTo(false)}
                  className="font-semibold text-brand hover:underline underline-offset-4 transition"
                >
                  Sign in
                </button>
              </div>
            </section>
          </div>
        </div>

        {/* Quiet 1-click guest option outside the card */}
        <button
          type="button"
          disabled={loading}
          onClick={handleGuestTry}
          className="text-xs theme-text-muted hover:text-brand underline-offset-4 hover:underline transition disabled:opacity-50"
        >
          Just browsing? Continue as a guest →
        </button>
      </main>
    </div>
  );
}
