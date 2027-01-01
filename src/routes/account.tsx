import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { KeyRound, LogOut, Mail, ShieldCheck, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { PageHeader, Panel } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { NexoraConfirmDialog } from "@/components/nexora/NexoraConfirmDialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/account")({
  head: () => ({ meta: [{ title: "Account settings — NEXORA" }] }),
  component: Account,
});

type Tab = "email" | "security" | "sessions";
type Factor = { id: string; status: string };

function Account() {
  const { user, ready } = useSession();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>("email");

  if (ready && !user) {
    return (
      <div>
        <PageHeader title="Account" subtitle="Sign in to manage your account" />
        <Button asChild><Link to="/auth">Sign in</Link></Button>
      </div>
    );
  }
  if (!user) return null;

  async function signOut(scope: "local" | "others" | "global") {
    const { error } = await supabase.auth.signOut({ scope });
    if (error) return toast.error("Could not sign out. Please try again.");
    if (scope === "others") return toast.success("Signed out of your other devices.");
    void navigate({ to: "/auth" });
  }

  const tabs: { id: Tab; label: string; icon: typeof Mail }[] = [
    { id: "email", label: "Email", icon: Mail },
    { id: "security", label: "Security", icon: ShieldCheck },
    { id: "sessions", label: "Sessions", icon: LogOut },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Account settings" subtitle={user.email ?? ""} />
      <div className="flex gap-2 overflow-x-auto">
        {tabs.map(({ id, label, icon: Icon }) => (
          <Button key={id} variant={tab === id ? "default" : "outline"} onClick={() => setTab(id)}>
            <Icon size={16} className="mr-2" /> {label}
          </Button>
        ))}
      </div>
      {tab === "email" && <EmailTab />}
      {tab === "security" && <SecurityTab />}
      {tab === "sessions" && <SessionsTab onSignOut={signOut} />}
    </div>
  );
}

function EmailTab() {
  const { user } = useSession();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);

  async function changeEmail(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ email: email.trim() });
    setBusy(false);
    if (error) return toast.error(error.message);
    setEmail("");
    toast.success("Check your new inbox (and the old one) to confirm the change.");
  }

  return (
    <Panel>
      <form onSubmit={changeEmail} className="space-y-3">
        <p className="flex items-center gap-2 text-sm"><Mail size={16} /> Current email: {user?.email}</p>
        <Label htmlFor="email">New email</Label>
        <Input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit" variant="outline" disabled={busy || !email}>Change email</Button>
      </form>
    </Panel>
  );
}

function SecurityTab() {
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [factors, setFactors] = useState<Factor[]>([]);
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [deleteConfirmation, setDeleteConfirmation] = useState("");
  const [deleteAccountDialogOpen, setDeleteAccountDialogOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  async function loadFactors() {
    const { data } = await supabase.auth.mfa.listFactors();
    setFactors((data?.totp ?? []) as Factor[]);
  }
  useEffect(() => { void loadFactors(); }, []);

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    if (pw.length < 8) return toast.error("Use at least 8 characters.");
    if (pw !== confirm) return toast.error("Passwords do not match.");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return toast.error(error.message);
    setPw(""); setConfirm("");
    toast.success("Password updated.");
  }

  async function startEnroll() {
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp" });
    if (error || !data) return toast.error("Could not start 2FA setup.");
    setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function verifyEnroll(e: FormEvent) {
    e.preventDefault();
    if (!enroll) return;
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.id, code: code.trim() });
    if (error) return toast.error("That code did not work. Try again.");
    setEnroll(null); setCode("");
    toast.success("Two-factor authentication is on.");
    void loadFactors();
  }

  async function disable(id: string) {
    const { error } = await supabase.auth.mfa.unenroll({ factorId: id });
    if (error) return toast.error("Could not turn off 2FA.");
    toast.success("Two-factor authentication is off.");
    void loadFactors();
  }

  async function deleteAccount() {
    if (deleteConfirmation !== "DELETE MY ACCOUNT") {
      toast.error("Type DELETE MY ACCOUNT exactly to confirm.");
      return;
    }
    setDeletingAccount(true);
    try {
      const { error } = await supabase.functions.invoke("delete-account", {
        body: { confirmation: deleteConfirmation },
      });
      if (error) {
        let message = error.message || "Could not delete this account.";
        try {
          const responseContext =
            typeof error === "object" && error !== null && "context" in error
              ? error.context
              : null;
          if (responseContext instanceof Response) {
            const detail = await responseContext.json().catch(() => null);
            if (typeof detail?.error === "string") message = detail.error;
          }
        } catch {
          // Keep the function's standard error message if no response body is available.
        }
        throw new Error(message);
      }
      await supabase.auth.signOut({ scope: "local" });
      window.location.assign("/auth");
    } catch (error) {
      console.error("Permanent account deletion failed:", error);
      toast.error(error instanceof Error ? error.message : "Could not delete this account.");
      setDeletingAccount(false);
    }
  }

  const active = factors.find((f) => f.status === "verified");

  return (
    <div className="space-y-4">
      <Panel>
        <form onSubmit={changePassword} className="space-y-3">
          <p className="flex items-center gap-2 font-medium"><KeyRound size={16} /> Change password</p>
          <Input type="password" autoComplete="new-password" placeholder="New password" value={pw} onChange={(e) => setPw(e.target.value)} />
          <Input type="password" autoComplete="new-password" placeholder="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <Button type="submit" disabled={busy || !pw}>Update password</Button>
        </form>
      </Panel>
      <Panel>
        <p className="mb-2 flex items-center gap-2 font-medium"><ShieldCheck size={16} /> Two-factor authentication</p>
        {active ? (
          <Button variant="outline" onClick={() => void disable(active.id)}>Turn off 2FA</Button>
        ) : enroll ? (
          <form onSubmit={verifyEnroll} className="space-y-3">
            <img src={enroll.qr} alt="Scan with your authenticator app" className="h-40 w-40 rounded bg-white p-2" />
            <p className="break-all text-xs text-muted-foreground">Or enter this key: {enroll.secret}</p>
            <Input inputMode="numeric" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={6} />
            <Button type="submit" disabled={code.length !== 6}>Verify and enable</Button>
          </form>
        ) : (
          <Button onClick={() => void startEnroll()}>Set up authenticator app</Button>
        )}
      </Panel>
      <Panel className="space-y-3 border border-destructive/40">
        <div>
          <h2 className="flex items-center gap-2 font-semibold text-destructive"><Trash2 size={16} /> Delete account permanently</h2>
          <p className="mt-1 text-sm text-muted-foreground">This permanently deletes your NEXORA sign-in and profile, posts and account-owned uploads. You will be signed out on your devices. Deleted data cannot be restored.</p>
          <p className="mt-2 text-xs text-muted-foreground">If you own a Squad, ownership will be transferred to an active member. Squads without another active member will be removed with their content.</p>
        </div>
        <Button type="button" variant="destructive" className="w-full" disabled={deletingAccount} onClick={() => { setDeleteConfirmation(""); setDeleteAccountDialogOpen(true); }}>
          Permanently delete my account
        </Button>
        <p className="text-xs text-muted-foreground">
          Need to request deletion without signing in?{" "}
          <Link to="/account-deletion" className="text-primary underline underline-offset-4">Use the web deletion request</Link>.
        </p>
        <NexoraConfirmDialog
          open={deleteAccountDialogOpen}
          onOpenChange={setDeleteAccountDialogOpen}
          title="Permanently delete your NEXORA account?"
          description="This is irreversible. Your sign-in, profile, posts and account-owned uploads will be permanently deleted, and your sessions will be revoked. Squad ownership may transfer to an active member; an empty Squad and its content will be removed."
          confirmLabel={deletingAccount ? "Deleting account…" : "Permanently delete account"}
          confirmDisabled={deletingAccount || deleteConfirmation !== "DELETE MY ACCOUNT"}
          onConfirm={() => void deleteAccount()}
        >
          <label className="relative block space-y-2 text-sm font-medium text-slate-100">
            Type DELETE MY ACCOUNT exactly to confirm
            <Input value={deleteConfirmation} onChange={(event) => setDeleteConfirmation(event.target.value)} autoComplete="off" spellCheck={false} placeholder="DELETE MY ACCOUNT" className="border-white/15 bg-white/[0.06] text-white placeholder:text-slate-500" />
          </label>
        </NexoraConfirmDialog>
      </Panel>
    </div>
  );
}

function SessionsTab({ onSignOut }: { onSignOut: (scope: "local" | "others" | "global") => Promise<void> }) {
  return (
    <Panel>
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">You are signed in on this device.</p>
        <Button variant="outline" onClick={() => void onSignOut("local")}><LogOut size={16} className="mr-2" /> Log out of this device</Button>
        <Button variant="outline" onClick={() => void onSignOut("others")}>Log out of other devices</Button>
        <Button variant="destructive" onClick={() => void onSignOut("global")}>Log out everywhere</Button>
      </div>
    </Panel>
  );
      }
