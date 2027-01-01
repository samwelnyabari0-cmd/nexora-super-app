import { CheckCircle2, Circle, ExternalLink, Sparkles } from "lucide-react";
import { Avatar } from "@/components/nexora/ui";
import { getCreatorProfileReadiness, type CreatorProfileLink } from "@/lib/creator-profile-readiness";

type Props = {
  displayName: string;
  handle: string;
  bio: string;
  avatarUrl: string | null;
  category: string;
  bioLinks: CreatorProfileLink[];
  privateProfile: boolean;
  discoverable: boolean;
};

function safeLinks(links: CreatorProfileLink[]) {
  return links.flatMap((link) => {
    try {
      const url = new URL(link.url);
      if (!link.title.trim() || !["http:", "https:"].includes(url.protocol)) return [];
      return [{ title: link.title.trim(), url: url.toString() }];
    } catch {
      return [];
    }
  });
}

export function CreatorProfileReadinessCard(props: Props) {
  const readiness = getCreatorProfileReadiness(props);
  const links = safeLinks(props.bioLinks);
  const categoryLabel = props.category ? props.category.replace(/[-_]/g, " ") : "Creator";
  const displayName = props.displayName.trim() || "Your creator name";
  const handle = props.handle.trim().replace(/^@+/, "");

  return (
    <section className="space-y-3 rounded-2xl border border-violet-400/20 bg-gradient-to-br from-violet-500/[0.09] via-background to-cyan-500/[0.04] p-4" aria-labelledby="creator-profile-readiness-title">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="creator-profile-readiness-title" className="flex items-center gap-2 font-semibold">
            <Sparkles className="h-4 w-4 text-violet-300" /> Creator profile checklist
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">Build a clear identity that helps the right audience understand your work.</p>
        </div>
        <span className="shrink-0 rounded-full border border-violet-300/20 bg-violet-400/10 px-2.5 py-1 text-xs font-semibold tabular-nums text-violet-200">
          {readiness.percent}%
        </span>
      </div>

      <div className="h-2 overflow-hidden rounded-full bg-muted/70" role="progressbar" aria-label="Creator profile completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={readiness.percent}>
        <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-[width]" style={{ width: `${readiness.percent}%` }} />
      </div>
      <p className="text-[11px] text-muted-foreground">{readiness.completed} of {readiness.total} profile elements complete. Optional items improve recognition but do not affect account eligibility.</p>

      <div className="grid gap-2 sm:grid-cols-2">
        {readiness.tasks.map((task) => (
          <div key={task.id} className="flex items-center gap-2 rounded-lg border border-border/70 bg-background/55 px-3 py-2">
            {task.complete ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" /> : <Circle className="h-4 w-4 shrink-0 text-muted-foreground" />}
            <span className="min-w-0 flex-1 text-xs">{task.label}</span>
            {!task.required && <span className="text-[9px] text-muted-foreground">Optional</span>}
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-border/70 bg-background/65 p-3">
        <div className="mb-3 flex items-center justify-between gap-2">
          <p className="text-xs font-semibold">Live profile preview</p>
          <span className="rounded-full bg-muted px-2 py-1 text-[9px] text-muted-foreground">Unsaved changes</span>
        </div>
        <div className="flex items-center gap-3">
          {props.avatarUrl ? <img src={props.avatarUrl} alt="" className="h-14 w-14 rounded-full border border-border object-cover" /> : <Avatar name={displayName} size={56} />}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{displayName}</p>
            <p className="truncate text-xs text-muted-foreground">@{handle || "yourhandle"}</p>
            <p className="mt-1 text-[10px] capitalize text-violet-300">{categoryLabel}</p>
          </div>
        </div>
        <p className="mt-3 whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground/80">{props.bio.trim() || "Your bio will appear here. Tell people what you create and why they should follow your work."}</p>
        {links.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {links.map((link) => <a key={link.url} href={link.url} target="_blank" rel="noreferrer noopener" className="inline-flex max-w-full items-center gap-1 rounded-full border border-violet-300/20 bg-violet-400/[0.07] px-2.5 py-1 text-[10px] text-violet-200"><span className="truncate">{link.title}</span><ExternalLink className="h-3 w-3 shrink-0" /></a>)}
          </div>
        )}
        <div className="mt-3 border-t border-border/60 pt-2 text-[10px] text-muted-foreground">
          {props.privateProfile ? "Private profile · only approved followers can view your profile and posts." : "Public profile · visible according to your profile and content settings."}
          {props.discoverable ? " Creator discovery is enabled." : " Creator discovery is disabled."}
        </div>
      </div>
      <p className="text-[10px] leading-relaxed text-muted-foreground">Profile completeness is guidance, not a verification badge or a promise of reach, recommendations or earnings. Your privacy settings remain in control.</p>
    </section>
  );
}
