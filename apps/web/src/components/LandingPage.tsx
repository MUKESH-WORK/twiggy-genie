import { useState } from 'react';
import {
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  MessageSquare,
  Moon,
  ShieldCheck,
  Sun,
  UtensilsCrossed,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { FloatingFoodHero, type FloatingImageProps } from '@/components/ui/hero-section-7';

interface Props {
  dark: boolean;
  onToggleTheme: () => void;
  onGetStarted: (mode: 'login' | 'register') => void;
}

const HERO_IMAGES: FloatingImageProps[] = [
  {
    src: 'https://cdn.21st.dev/assets/mirror/cc/cc7d7fbb538d93322e189b55ae4c6eed95aab7da267a9a095b39216070ef65b0.png',
    alt: 'A delicious cheeseburger',
    className: 'w-28 sm:w-44 md:w-56 lg:w-64 top-14 left-2 sm:left-8 md:top-20 md:left-14 animate-float',
  },
  {
    src: 'https://cdn.21st.dev/assets/mirror/95/95bc0d9d69e76d3729ca42f9525bafd449fd27fa41c9393d1deccb85d79b0639.png',
    alt: 'A bamboo steamer with dumplings',
    className: 'w-24 sm:w-36 md:w-48 top-12 right-3 sm:right-10 md:top-16 md:right-14 animate-float',
  },
  {
    src: 'https://cdn.21st.dev/assets/mirror/6e/6e4600ac05444d9dc0396906da4174dcfe42a64c14082d939f0f57cb2ed8113d.png',
    alt: 'A slice of pizza',
    className: 'w-28 sm:w-40 md:w-52 bottom-6 right-3 sm:right-10 md:bottom-14 md:right-16 animate-float',
  },
  {
    src: 'https://cdn.21st.dev/assets/mirror/e7/e758e9c35a8360f201c40d0bf3e3433c2b6ff3f759763eb697cbc3803af80e18.png',
    alt: 'A fresh tomato slice',
    className: 'hidden md:block w-9 top-[18%] left-[24%] animate-float opacity-85',
  },
  {
    src: 'https://cdn.21st.dev/assets/mirror/e7/e758e9c35a8360f201c40d0bf3e3433c2b6ff3f759763eb697cbc3803af80e18.png',
    alt: 'A fresh tomato slice',
    className: 'hidden md:block w-9 top-[54%] right-[22%] animate-float opacity-90',
  },
  {
    src: 'https://cdn.21st.dev/assets/mirror/e7/e758e9c35a8360f201c40d0bf3e3433c2b6ff3f759763eb697cbc3803af80e18.png',
    alt: 'A fresh tomato slice',
    className: 'w-8 sm:w-10 bottom-14 left-[14%] sm:left-[18%] animate-float opacity-85',
  },
];

const CITIES = ['Bengaluru', 'Chennai', 'Delhi', 'Hyderabad', 'Mumbai', 'Pune'];

const STEP_1_TOKEN = `curl -X POST https://twiggy-genie-ai.duckdns.org/api/eval/token \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`;

const STEP_2_CONFIG = `{
  "mcpServers": {
    "twiggy-genie": {
      "url": "https://twiggy-genie-ai.duckdns.org/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}`;

export function LandingPage({ dark, onToggleTheme, onGetStarted }: Props) {
  const [copiedKey, setCopiedKey] = useState<'token' | 'config' | null>(null);
  const [infoModal, setInfoModal] = useState<'privacy' | 'terms' | 'support' | null>(null);

  const copySnippet = async (key: 'token' | 'config', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      {/* Spacious, clean header */}
      <header className="sticky top-0 z-40 h-16 border-b border-border bg-background/95 backdrop-blur-md">
        <div className="w-full px-6 sm:px-10 h-full flex items-center justify-between gap-6">
          {/* Bigger Brand Logo + Title (top left) */}
          <a href="#top" className="flex items-center gap-2.5 shrink-0">
            <BrandLogo size={40} />
            <span className="font-display text-xl font-bold tracking-tight">Twiggy Genie</span>
          </a>

          {/* Simple centered nav */}
          <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-muted-foreground">
            <a href="#how" className="hover:text-foreground transition">How it works</a>
            <a href="#example" className="hover:text-foreground transition">Example</a>
            <a href="#safety" className="hover:text-foreground transition">Safety</a>
            <a href="#connect" className="hover:text-foreground transition">Connect</a>
          </nav>

          {/* Clean top-right actions */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle color theme"
              className="p-2 border border-border hover:bg-secondary text-muted-foreground hover:text-foreground transition rounded-sm"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => onGetStarted('login')}
              className="px-4 py-2 text-sm font-medium text-foreground hover:bg-secondary border border-border transition rounded-sm"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => onGetStarted('register')}
              className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold btn-saffron transition rounded-sm"
            >
              Try Genie <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* FloatingFoodHero — clean end-user copy */}
        <FloatingFoodHero
          title="Order food that fits you, safely."
          description="Tell Genie what you're craving in your own words. It finds great restaurants nearby, avoids your allergies, stays within your budget, and waits for your okay before placing any order."
          images={HERO_IMAGES}
          className="border-b border-border"
        >
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onGetStarted('register')}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold btn-saffron transition rounded-sm"
            >
              Get started <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onGetStarted('login')}
              className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium bg-card text-foreground border border-border hover:bg-secondary transition rounded-sm"
            >
              Sign in
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            6 Indian cities · Guest mode &amp; free accounts available
          </p>
        </FloatingFoodHero>

        {/* Simple Human Highlights */}
        <section className="border-b border-border bg-card">
          <div className="max-w-5xl mx-auto grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border">
            {[
              { value: '120', label: 'Local restaurants' },
              { value: '3,000', label: 'Fresh dishes to pick from' },
              { value: '6', label: 'Cities delivered across' },
              { value: 'Always', label: 'Your final okay first' },
            ].map((stat) => (
              <div key={stat.label} className="px-6 py-7 text-center space-y-1">
                <div className="font-display text-3xl font-bold tracking-tight tabular text-foreground">
                  {stat.value}
                </div>
                <div className="text-xs text-muted-foreground">{stat.label}</div>
              </div>
            ))}
          </div>
        </section>

        {/* How It Works */}
        <section id="how" className="border-b border-border py-20 px-6">
          <div className="max-w-5xl mx-auto space-y-10">
            <div className="text-center max-w-xl mx-auto space-y-2">
              <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">
                Ordering made simple
              </h2>
              <p className="text-sm sm:text-base text-muted-foreground">
                Three calm steps from craving to doorstep.
              </p>
            </div>

            <div className="grid md:grid-cols-3 border border-border divide-y md:divide-y-0 md:divide-x divide-border bg-card">
              {[
                {
                  step: '01',
                  icon: MessageSquare,
                  title: 'Tell Genie what you want',
                  body: 'Type naturally — like “something spicy and vegetarian under ₹350 that arrives quickly.” Change your mind anytime before ordering.',
                },
                {
                  step: '02',
                  icon: UtensilsCrossed,
                  title: 'Get safe recommendations',
                  body: 'Genie skips closed kitchens, respects your diet, and keeps ingredients you are allergic to completely out of your cart.',
                },
                {
                  step: '03',
                  icon: CheckCircle2,
                  title: 'Review and confirm',
                  body: 'See the full price, delivery time, and every dish clearly first. Nothing is placed until you explicitly tap confirm.',
                },
              ].map(({ step, icon: Icon, title, body }) => (
                <div key={step} className="p-7 space-y-3.5">
                  <div className="flex items-center justify-between">
                    <Icon className="w-5 h-5 text-brand" />
                    <span className="text-xs font-medium text-muted-foreground">{step}</span>
                  </div>
                  <h3 className="font-display text-xl font-semibold tracking-tight">{title}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Friendly Conversation Example */}
        <section id="example" className="border-b border-border py-20 px-6 bg-card">
          <div className="max-w-5xl mx-auto grid lg:grid-cols-2 gap-12 items-center">
            <div className="space-y-4">
              <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">
                Just ask like you would a friend.
              </h2>
              <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
                Want to make it two? Prefer less spice? Need dinner within 35 minutes? Follow up in
                the same chat and Genie updates your cart automatically.
              </p>
              <div className="flex flex-wrap gap-2 pt-2">
                {CITIES.map((city) => (
                  <span
                    key={city}
                    className="text-xs px-3 py-1 border border-border bg-background text-muted-foreground"
                  >
                    {city}
                  </span>
                ))}
              </div>
            </div>

            <div className="border border-border bg-background p-6 space-y-4">
              <div className="flex justify-end">
                <div className="bg-foreground text-background px-4 py-2.5 text-sm max-w-[85%] leading-relaxed">
                  Find me an open Jain restaurant under ₹450 in Chennai. Don&apos;t place an order yet.
                </div>
              </div>
              <div className="border border-border bg-card p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-brand">
                  <BrandLogo size={20} />
                  Genie
                </div>
                <p className="text-sm text-foreground leading-relaxed">
                  Here&apos;s a great open match inside your budget with no peanuts:
                </p>
                <div className="border border-border bg-accent px-3.5 py-2.5 text-xs text-accent-foreground leading-relaxed">
                  <strong>Masala Junction 18</strong> · South Indian · 4.7 ★ · Avg dish ₹363 ·
                  Delivers in ~36 mins
                </div>
                <p className="text-xs text-muted-foreground">
                  Would you like to see the menu before adding anything?
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Safety Promise */}
        <section id="safety" className="border-b border-border py-20 px-6">
          <div className="max-w-5xl mx-auto space-y-10">
            <div className="text-center max-w-xl mx-auto space-y-2">
              <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">
                Peace of mind on every order
              </h2>
              <p className="text-sm sm:text-base text-muted-foreground">
                Built-in protections that watch out for you automatically.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 gap-4">
              {[
                {
                  icon: ShieldCheck,
                  title: 'Allergy protection',
                  body: 'Dishes containing ingredients you avoid — or with missing allergy details — are automatically blocked from your cart.',
                },
                {
                  icon: Ban,
                  title: 'Respects your diet',
                  body: 'Whether you eat vegetarian, Jain, eggetarian, or non-veg, every suggestion stays strictly matched to your preference.',
                },
                {
                  icon: Clock,
                  title: 'No surprise spending',
                  body: 'Genie stays within your budget and double-checks with you before any large order over ₹2,000.',
                },
                {
                  icon: CheckCircle2,
                  title: 'Track every step live',
                  body: 'Watch your order move from placed to accepted, preparing, on the way, and delivered — or cancel early if plans change.',
                },
              ].map(({ icon: Icon, title, body }) => (
                <div key={title} className="border border-border bg-card p-6 space-y-2.5">
                  <Icon className="w-5 h-5 text-brand" />
                  <h3 className="font-display text-lg font-semibold">{title}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Simple 2-Step Connect Guide (MCP) */}
        <section id="connect" className="border-b border-border py-20 px-6 bg-card">
          <div className="max-w-5xl mx-auto space-y-10">
            <div className="text-center max-w-xl mx-auto space-y-2">
              <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">
                Use Twiggy in your AI assistant
              </h2>
              <p className="text-sm sm:text-base text-muted-foreground">
                Order safely from Claude Desktop, Cursor, or VS Code in two simple steps.
              </p>
            </div>

            <div className="grid md:grid-cols-2 gap-5">
              {/* Step 1 */}
              <div className="border border-border bg-background flex flex-col">
                <div className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-brand">Step 1</div>
                    <div className="text-sm font-semibold">Get your personal token</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copySnippet('token', STEP_1_TOKEN)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 border border-border bg-card hover:bg-secondary transition rounded-sm"
                  >
                    {copiedKey === 'token' ? (
                      <Check className="w-3.5 h-3.5 text-sage" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedKey === 'token' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="p-4 text-xs font-mono overflow-x-auto leading-relaxed text-foreground flex-1">
                  {STEP_1_TOKEN}
                </pre>
                <p className="px-5 py-3 border-t border-border text-xs text-muted-foreground">
                  Creates a private profile with your diet, allergies, city, and budget.
                </p>
              </div>

              {/* Step 2 */}
              <div className="border border-border bg-background flex flex-col">
                <div className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-brand">Step 2</div>
                    <div className="text-sm font-semibold">Add it to your assistant</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copySnippet('config', STEP_2_CONFIG)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 border border-border bg-card hover:bg-secondary transition rounded-sm"
                  >
                    {copiedKey === 'config' ? (
                      <Check className="w-3.5 h-3.5 text-sage" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedKey === 'config' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="p-4 text-xs font-mono overflow-x-auto leading-relaxed text-foreground flex-1">
                  {STEP_2_CONFIG}
                </pre>
                <p className="px-5 py-3 border-t border-border text-xs text-muted-foreground">
                  Replace <code className="font-mono text-foreground">YOUR_TOKEN</code> with the
                  token from Step 1. This endpoint is live now.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Clean Closing CTA */}
        <section className="py-20 px-6 bg-background">
          <div className="max-w-2xl mx-auto text-center space-y-5">
            <div className="flex justify-center">
              <BrandLogo size={52} />
            </div>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight">
              Ready for your next meal?
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground">
              Create your taste profile in seconds and start chatting with Genie.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onGetStarted('register')}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold btn-saffron transition rounded-sm"
              >
                Create free account <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onGetStarted('login')}
                className="inline-flex items-center gap-2 px-6 py-3 text-sm font-medium bg-background border border-border hover:bg-secondary transition rounded-sm"
              >
                Sign in
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Footer */}
      <footer className="border-t border-border py-6 px-6 text-xs text-muted-foreground">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BrandLogo size={22} />
            <span className="font-medium text-foreground">Twiggy Genie</span>
            <span className="hidden sm:inline">· Safe, simple food ordering across 6 Indian cities.</span>
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setInfoModal('privacy')}
              className="hover:text-foreground transition"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => setInfoModal('terms')}
              className="hover:text-foreground transition"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => setInfoModal('support')}
              className="hover:text-foreground transition"
            >
              Support
            </button>
          </div>
        </div>
      </footer>

      {infoModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            infoModal === 'privacy'
              ? 'Privacy Policy'
              : infoModal === 'terms'
                ? 'Terms of Use'
                : 'Support'
          }
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(10, 10, 10, 0.5)' }}
        >
          <div className="w-full max-w-md border border-border bg-card rounded-sm p-6 space-y-4">
            <h2 className="font-display text-xl font-bold text-foreground">
              {infoModal === 'privacy'
                ? 'Privacy Policy'
                : infoModal === 'terms'
                  ? 'Terms of Use'
                  : 'Support'}
            </h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {infoModal === 'privacy'
                ? 'Your diet, allergy tags, budget, and delivery address are stored in PostgreSQL strictly to filter menus and enforce your ordering guardrails. Passwords use bcrypt hashing and bearer tokens are stored only as SHA-256 hashes. Guest sessions expire automatically.'
                : infoModal === 'terms'
                  ? 'Twiggy Genie is a demo AI food-ordering platform backed by a sample catalog and simulated order fulfillment. No real payments are processed. Allergen checks rely on catalog metadata and cannot guarantee zero cross-contact in kitchens.'
                  : 'Need help or want to report a bug? Open an issue on our public repository at github.com/MUKESH-WORK/twiggy-genie.'}
            </p>
            <button
              type="button"
              onClick={() => setInfoModal(null)}
              className="btn-saffron px-4 py-2 text-xs font-semibold rounded-sm"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
