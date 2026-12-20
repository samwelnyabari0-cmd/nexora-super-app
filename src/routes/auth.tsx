import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  ArrowLeft, ArrowRight, BadgeCheck, Check, Eye, EyeOff, Globe2,
  LogOut, Moon, ShieldCheck, Sparkles, Sun, UserRound,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { Button } from "@/components/ui/button";

const authRedirectUrl = () => {
  const configured = import.meta.env.VITE_SUPABASE_REDIRECT_URL;
  return configured && !configured.includes("placeholder") ? configured : `${window.location.origin}/auth/callback`;
};

type HCaptchaWidgetId = number;
type AccountKind = "personal" | "creator" | "business";
const interestOptions = [
  "Technology", "Music", "Comedy", "Gaming", "Fashion", "Sports",
  "Education", "Travel", "Business", "Food", "Movies", "Lifestyle",
];

declare global {
  interface Window {
    hcaptcha?: {
      render: (container: HTMLElement, options: {
        sitekey: string;
        callback: (token: string) => void;
        "expired-callback"?: () => void;
        "error-callback"?: () => void;
      }) => HCaptchaWidgetId;
      reset: (widgetId?: HCaptchaWidgetId) => void;
      remove: (widgetId: HCaptchaWidgetId) => void;
    };
  }
}

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Welcome to NEXORA" },
      { name: "description", content: "Join NEXORA — connect, create, watch and discover." },
      { property: "og:title", content: "Welcome to NEXORA" },
      { property: "og:description", content: "One ecosystem to connect, create, watch and discover." },
      { property: "og:type", content: "website" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const { user, ready } = useSession();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [accountType, setAccountType] = useState<AccountKind>("personal");
  const [interests, setInterests] = useState<string[]>([]);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaLoadError, setCaptchaLoadError] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [language, setLanguage] = useState<"en" | "sw">("en");
  const [lightTheme, setLightTheme] = useState(false);
  const captchaSiteKey = import.meta.env.VITE_HCAPTCHA_SITE_KEY;
  const captchaContainerRef = useRef<HTMLDivElement>(null);
  const captchaWidgetIdRef = useRef<HCaptchaWidgetId | null>(null);
  const t = language === "sw"
    ? { welcome: "Karibu Nexora", subtitle: "Ungana, unda, tazama na ugundue.", login: "Ingia", signup: "Fungua akaunti", email: "Barua pepe", password: "Nenosiri", name: "Jina lako", continue: "Endelea", finish: "Kamilisha wasifu", skip: "Ruka kwa sasa", interests: "Unapenda nini?", account: "Chagua aina ya akaunti", existing: "Tayari una akaunti? Ingia", new: "Huna akaunti? Jisajili", checkEmail: "Angalia barua pepe yako ili kuthibitisha akaunti." }
    : { welcome: "Welcome to Nexora", subtitle: "Connect, create, watch and discover — all in one place.", login: "Log in", signup: "Create account", email: "Email address", password: "Password", name: "Your name", continue: "Continue", finish: "Finish profile", skip: "Skip for now", interests: "What are you interested in?", account: "Choose your account type", existing: "Already have an account? Log in", new: "New to Nexora? Create an account", checkEmail: "Check your email to confirm your account." };

  useEffect(() => {
    if (!captchaSiteKey || user) return;
    const renderCaptcha = () => {
      const api = window.hcaptcha;
      const container = captchaContainerRef.current;
      if (!api || !container || captchaWidgetIdRef.current !== null) return;
      captchaWidgetIdRef.current = api.render(container, {
        sitekey: captchaSiteKey,
        callback: (token) => setCaptchaToken(token),
        "expired-callback": () => setCaptchaToken(null),
        "error-callback": () => setCaptchaToken(null),
      });
    };
    if (window.hcaptcha) renderCaptcha();
    else {
      let script = document.getElementById("hcaptcha-api-script") as HTMLScriptElement | null;
      const handleLoad = () => window.hcaptcha ? renderCaptcha() : setCaptchaLoadError(true);
      const handleError = () => setCaptchaLoadError(true);
      if (!script) {
        script = document.createElement("script");
        script.id = "hcaptcha-api-script";
        script.src = "https://js.hcaptcha.com/1/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.addEventListener("load", handleLoad);
        script.addEventListener("error", handleError);
        document.head.appendChild(script);
      } else {
        script.addEventListener("load", handleLoad);
        script.addEventListener("error", handleError);
        if (window.hcaptcha) handleLoad();
      }
      return () => {
        script?.removeEventListener("load", handleLoad);
        script?.removeEventListener("error", handleError);
        if (captchaWidgetIdRef.current !== null) {
          window.hcaptcha?.remove(captchaWidgetIdRef.current);
          captchaWidgetIdRef.current = null;
        }
      };
    }
    return () => {
      if (captchaWidgetIdRef.current !== null) {
        window.hcaptcha?.remove(captchaWidgetIdRef.current);
        captchaWidgetIdRef.current = null;
      }
    };
  }, [captchaSiteKey, user?.id]);

  useEffect(() => {
    if (!user) return;
    const metadata = user.user_metadata ?? {};
    const pending = metadata.nexora_onboarding_pending === true;
    if (pending) {
      setMode("sign-up");
      setDisplayName(typeof metadata.display_name === "string" ? metadata.display_name : "");
      setAccountType(metadata.account_type === "creator" || metadata.account_type === "business" ? metadata.account_type : "personal");
      setInterests(Array.isArray(metadata.interests) ? metadata.interests.filter((item): item is string => typeof item === "string").slice(0, 6) : []);
    }
  }, [user?.id]);

  function resetCaptcha() {
    setCaptchaToken(null);
    if (captchaWidgetIdRef.current !== null) window.hcaptcha?.reset(captchaWidgetIdRef.current);
  }

  function toggleInterest(value: string) {
    setInterests((current) => current.includes(value)
      ? current.filter((item) => item !== value)
      : current.length >= 6 ? current : [...current, value]);
  }

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!captchaToken) {
      toast.error("Complete the hCaptcha check before continuing.");
      return;
    }
    if (mode === "sign-up" && (!displayName.trim() || password.length < 8)) {
      toast.error("Enter your name and a password with at least 8 characters.");
      return;
    }
    const token = captchaToken;
    setBusy(mode);
    try {
      const result = mode === "sign-in"
        ? await supabase.auth.signInWithPassword({
            email: email.trim(), password, options: { captchaToken: token },
          })
        : await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: {
              emailRedirectTo: authRedirectUrl(),
              captchaToken: token,
              data: {
                display_name: displayName.trim(),
                account_type: accountType,
                interests,
                nexora_onboarding_pending: true,
              },
            },
          });
      if (result.error) {
        const errorMessage = result.error.message.toLowerCase();
        toast.error(errorMessage.includes("captcha")
          ? "hCaptcha verification failed. Please complete the check again."
          : errorMessage.includes("confirm")
            ? "Check your email to confirm your account before signing in."
            : mode === "sign-in" ? "Invalid email or password." : "Unable to create the account. Check the details and try again.");
      } else if (mode === "sign-up") {
        toast.success(t.checkEmail);
        setMode("sign-in");
        setPassword("");
      } else {
        toast.success("Signed in successfully.");
        if (!result.data.user?.user_metadata?.nexora_onboarding_pending) {
          void navigate({ to: "/" });
        }
      }
    } catch {
      toast.error("Something went wrong. Please try again.");
    } finally {
      setBusy(null);
      resetCaptcha();
    }
  }

  async function signInWithGoogle() {
    setBusy("google");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) toast.error("Google sign-in is unavailable right now. Try email and password instead.");
    } catch {
      toast.error("Google sign-in could not start. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function saveOnboarding(skip = false) {
    if (!user) return;
    setBusy("onboarding");
    try {
      const metadata = user.user_metadata ?? {};
      const nextInterests = skip ? (Array.isArray(metadata.interests) ? metadata.interests : []) : interests;
      const nextAccountType = skip ? (metadata.account_type ?? "personal") : accountType;
      const nextName = skip ? (metadata.display_name ?? "") : displayName.trim();
      const { data: existing } = await (supabase as any)
        .from("profiles").select("settings").eq("id", user.id).maybeSingle();
      const settings = existing?.settings && typeof existing.settings === "object" ? existing.settings : {};
      const { error } = await (supabase as any).from("profiles").upsert({
        id: user.id,
        ...(nextName ? { display_name: nextName } : {}),
        account_type: nextAccountType,
        interests: nextInterests,
        settings: {
          ...settings,
          nexora_onboarding: { completed: !skip, skipped: skip, completed_at: new Date().toISOString() },
        },
      }, { onConflict: "id" });
      if (error) throw error;
      const { error: metadataError } = await supabase.auth.updateUser({
        data: { nexora_onboarding_pending: false },
      });
      if (metadataError) throw metadataError;
      toast.success(skip ? "You can complete your profile any time in Settings." : "Your Nexora profile is ready.");
      void navigate({ to: "/" });
    } catch (error) {
      console.error("Nexora onboarding save failed:", error);
      toast.error("We couldn't save your profile yet. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function signOut() {
    setBusy("out");
    try {
      await supabase.auth.signOut();
      toast.success("Signed out");
    } finally {
      setBusy(null);
    }
  }

  const isPendingOnboarding = Boolean(user?.user_metadata?.nexora_onboarding_pending);
  const passwordStrength = password.length >= 12 ? 3 : password.length >= 8 ? 2 : password.length >= 5 ? 1 : 0;
  const pageClass = lightTheme ? "bg-slate-50 text-slate-950" : "bg-[#0b0b13] text-white";
  const panelClass = lightTheme ? "border-slate-200 bg-white" : "border-white/10 bg-white/[0.045]";
  const fieldClass = lightTheme ? "border-slate-200 bg-slate-50 text-slate-950 placeholder:text-slate-400" : "border-white/10 bg-black/25 text-white placeholder:text-white/35";

  return (
    <main className={`relative min-h-[100svh] overflow-hidden px-4 py-6 sm:px-6 ${pageClass}`}>
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-28 -top-28 h-80 w-80 rounded-full bg-fuchsia-600/20 blur-[100px]" />
        <div className="absolute -bottom-36 -right-24 h-96 w-96 rounded-full bg-cyan-500/15 blur-[110px]" />
      </div>
      <div className="relative mx-auto flex min-h-[calc(100svh-3rem)] w-full max-w-5xl flex-col">
        <header className="flex items-center justify-between gap-3 py-2">
          <Link to="/" className="flex items-center gap-2 font-display text-lg font-bold tracking-tight">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-fuchsia-500 via-violet-500 to-cyan-400 shadow-lg shadow-violet-950/40">
              <Sparkles className="h-5 w-5 text-white" />
            </span>
            NEXORA
          </Link>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setLanguage(language === "en" ? "sw" : "en")} className={`flex items-center gap-1 rounded-full border px-3 py-2 text-xs ${panelClass}`}>
              <Globe2 className="h-3.5 w-3.5" /> {language === "en" ? "English" : "Kiswahili"}
            </button>
            <button type="button" aria-label="Toggle appearance" onClick={() => setLightTheme(!lightTheme)} className={`grid h-9 w-9 place-items-center rounded-full border ${panelClass}`}>
              {lightTheme ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <section className="grid flex-1 items-center gap-10 py-8 lg:grid-cols-[1.05fr_.95fr] lg:gap-16">
          <div className="hidden space-y-6 lg:block">
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/20 bg-violet-400/10 px-3 py-1.5 text-xs text-violet-200">
              <Sparkles className="h-3.5 w-3.5" /> One ecosystem. Endless possibilities.
            </div>
            <h1 className="max-w-xl font-display text-5xl font-bold leading-[1.08] tracking-tight xl:text-6xl">
              Your world.<br /><span className="bg-gradient-to-r from-fuchsia-400 via-violet-400 to-cyan-300 bg-clip-text text-transparent">All in one place.</span>
            </h1>
            <p className={`max-w-md text-lg leading-8 ${lightTheme ? "text-slate-600" : "text-white/60"}`}>{t.subtitle}</p>
            <div className="grid max-w-md grid-cols-3 gap-3 pt-4">
              {["Watch & explore", "Create & share", "Connect & grow"].map((label, index) => (
                <div key={label} className={`rounded-2xl border p-4 ${panelClass}`}>
                  <span className="mb-3 grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-fuchsia-500/20 to-cyan-400/20 text-violet-400"><Sparkles className="h-4 w-4" /></span>
                  <p className="text-xs font-semibold">{label}</p>
                </div>
              ))}
            </div>
          </div>

          <div className={`mx-auto w-full max-w-md rounded-[2rem] border p-5 shadow-2xl backdrop-blur-xl sm:p-7 ${panelClass}`}>
            {ready && user ? (
              isPendingOnboarding ? (
                <>
                  <div className="mb-5 flex items-center gap-3">
                    <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-fuchsia-500 to-cyan-400"><UserRound className="h-6 w-6 text-white" /></span>
                    <div><p className="text-sm text-violet-400">NEXORA • PROFILE SETUP</p><h2 className="text-xl font-bold">Make it yours</h2></div>
                  </div>
                  <div className="mb-6 flex gap-1.5" aria-label="Onboarding progress">
                    {[0, 1].map((item) => <span key={item} className={`h-1.5 flex-1 rounded-full ${item === 0 ? "bg-violet-500" : "bg-violet-500/25"}`} />)}
                  </div>
                  <p className="mb-4 text-sm text-white/60">A few details help Nexora shape your experience. You can change these later.</p>
                  <label className="mb-2 block text-sm font-medium" htmlFor="onboarding-name">{t.name}</label>
                  <input id="onboarding-name" value={displayName || user.user_metadata?.display_name || ""} onChange={(event) => setDisplayName(event.target.value)} className={`mb-5 w-full rounded-xl border px-4 py-3 outline-none focus:border-violet-400 ${fieldClass}`} placeholder="Your display name" />
                  <p className="mb-3 text-sm font-semibold">{t.account}</p>
                  <div className="mb-5 grid grid-cols-3 gap-2">
                    {(["personal", "creator", "business"] as const).map((kind) => (
                      <button key={kind} type="button" onClick={() => setAccountType(kind)} className={`rounded-xl border px-2 py-3 text-xs font-semibold capitalize ${accountType === kind ? "border-violet-400 bg-violet-500/15 text-violet-300" : panelClass}`}>{kind}</button>
                    ))}
                  </div>
                  <p className="mb-3 text-sm font-semibold">{t.interests} <span className="font-normal text-white/40">(up to 6)</span></p>
                  <div className="mb-6 flex flex-wrap gap-2">
                    {interestOptions.map((interest) => {
                      const selected = interests.includes(interest);
                      return <button key={interest} type="button" onClick={() => toggleInterest(interest)} className={`rounded-full border px-3 py-2 text-xs transition ${selected ? "border-violet-400 bg-violet-500/20 text-violet-200" : panelClass}`}>{selected && <Check className="mr-1 inline h-3 w-3" />}{interest}</button>;
                    })}
                  </div>
                  <Button className="w-full" disabled={busy !== null || !((displayName || user.user_metadata?.display_name || "").trim())} onClick={() => void saveOnboarding(false)}>{busy === "onboarding" ? "Saving…" : t.finish}<ArrowRight className="ml-2 h-4 w-4" /></Button>
                  <button type="button" onClick={() => void saveOnboarding(true)} disabled={busy !== null} className="mt-4 w-full text-sm text-white/55 underline underline-offset-4">{t.skip}</button>
                </>
              ) : (
                <div className="space-y-5 text-center">
                  <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-emerald-500/15 text-emerald-400"><BadgeCheck className="h-7 w-7" /></span>
                  <div><h2 className="text-2xl font-bold">You're signed in</h2><p className="mt-2 text-sm text-white/55">{user.email}</p></div>
                  <p className="text-sm text-white/60">Your Nexora account is ready to use.</p>
                  <Button className="w-full" onClick={() => void navigate({ to: "/" })}>Continue to Nexora <ArrowRight className="ml-2 h-4 w-4" /></Button>
                  <Button variant="outline" className="w-full" onClick={signOut} disabled={busy === "out"}><LogOut className="mr-2 h-4 w-4" /> Sign out</Button>
                </div>
              )
            ) : (
              <>
                <div className="mb-6 text-center">
                  <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-fuchsia-500 via-violet-500 to-cyan-400 shadow-lg shadow-violet-950/40"><Sparkles className="h-7 w-7 text-white" /></div>
                  <p className="mb-2 text-xs font-semibold tracking-[.2em] text-violet-400">WELCOME TO NEXORA</p>
                  <h2 className="font-display text-2xl font-bold">{t.welcome}</h2>
                  <p className={`mt-2 text-sm ${lightTheme ? "text-slate-500" : "text-white/55"}`}>{t.subtitle}</p>
                </div>
                <div className={`mb-5 grid grid-cols-2 rounded-xl p-1 ${lightTheme ? "bg-slate-100" : "bg-black/25"}`}>
                  <button type="button" onClick={() => { setMode("sign-in"); setStep(0); resetCaptcha(); }} className={`rounded-lg py-2.5 text-sm font-semibold transition ${mode === "sign-in" ? "bg-violet-600 text-white shadow" : lightTheme ? "text-slate-500" : "text-white/55"}`}>{t.login}</button>
                  <button type="button" onClick={() => { setMode("sign-up"); setStep(0); resetCaptcha(); }} className={`rounded-lg py-2.5 text-sm font-semibold transition ${mode === "sign-up" ? "bg-violet-600 text-white shadow" : lightTheme ? "text-slate-500" : "text-white/55"}`}>{t.signup}</button>
                </div>
                <form className="space-y-3" onSubmit={(event) => void submitAuth(event)}>
                  {mode === "sign-up" && (
                    <>
                      <label className="block text-sm font-medium" htmlFor="auth-name">{t.name}</label>
                      <input id="auth-name" required autoComplete="name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} className={`w-full rounded-xl border px-4 py-3 outline-none focus:border-violet-400 ${fieldClass}`} placeholder="e.g. Samwel Nyabari" />
                    </>
                  )}
                  <label className="block text-sm font-medium" htmlFor="auth-email">{t.email}</label>
                  <input id="auth-email" type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} className={`w-full rounded-xl border px-4 py-3 outline-none focus:border-violet-400 ${fieldClass}`} placeholder="you@example.com" />
                  <label className="block text-sm font-medium" htmlFor="auth-password">{t.password}</label>
                  <div className="relative">
                    <input id="auth-password" type={showPassword ? "text" : "password"} required minLength={8} autoComplete={mode === "sign-in" ? "current-password" : "new-password"} value={password} onChange={(event) => setPassword(event.target.value)} className={`w-full rounded-xl border px-4 py-3 pr-12 outline-none focus:border-violet-400 ${fieldClass}`} placeholder="At least 8 characters" />
                    <button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                  </div>
                  {mode === "sign-up" && (
                    <div className="flex gap-1.5 pt-1" aria-label="Password strength">
                      {[1, 2, 3].map((level) => <span key={level} className={`h-1 flex-1 rounded-full ${passwordStrength >= level ? "bg-emerald-400" : lightTheme ? "bg-slate-200" : "bg-white/10"}`} />)}
                    </div>
                  )}
                  {captchaSiteKey ? <div className="space-y-2 pt-1"><div ref={captchaContainerRef} />{captchaLoadError && <p className="text-sm text-red-400">The security check could not load. Refresh and try again.</p>}</div> : <p className="text-sm text-red-400">Sign-in is temporarily unavailable because the CAPTCHA site key is not configured.</p>}
                  <Button type="submit" disabled={busy !== null || !captchaSiteKey || !captchaToken} className="mt-2 w-full py-6 text-base">{busy === mode ? "Please wait…" : mode === "sign-in" ? t.login : t.signup}<ArrowRight className="ml-2 h-4 w-4" /></Button>
                </form>
                <div className="my-5 flex items-center gap-3 text-xs text-white/35"><span className="h-px flex-1 bg-white/10" /> OR <span className="h-px flex-1 bg-white/10" /></div>
                <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void signInWithGoogle()} className="w-full border-white/15 bg-transparent py-5">Continue with Google</Button>
                <p className="mt-5 text-center text-sm text-white/55">{mode === "sign-in" ? t.new : t.existing} <button type="button" className="font-semibold text-violet-300 underline underline-offset-4" onClick={() => { setMode(mode === "sign-in" ? "sign-up" : "sign-in"); resetCaptcha(); }}>{mode === "sign-in" ? t.signup : t.login}</button></p>
                <p className="mt-5 flex items-center justify-center gap-2 text-center text-xs text-white/40"><ShieldCheck className="h-3.5 w-3.5" /> Your account is protected. Your data stays yours.</p>
              </>
            )}
          </div>
        </section>
        <footer className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 pb-2 text-xs text-white/35">
          <span>© {new Date().getFullYear()} NEXORA</span><Link to="/" className="hover:text-white/70">Explore without an account</Link><span>Privacy & security first</span>
        </footer>
      </div>
    </main>
  );
}
