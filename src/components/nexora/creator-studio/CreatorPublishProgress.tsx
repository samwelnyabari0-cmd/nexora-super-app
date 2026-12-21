import { cn } from "@/lib/utils";

type CreatorPublishProgressProps = { progress: number; status: string; className?: string };

export function CreatorPublishProgress({ progress, status, className }: CreatorPublishProgressProps) {
  const value = Math.max(1, Math.min(100, Math.round(progress)));
  const circumference = 2 * Math.PI * 15;
  const offset = circumference * (1 - value / 100);
  return (
    <div className={cn("flex items-center gap-3 rounded-xl border bg-card p-3", className)} role="status" aria-live="polite">
      <div className="relative grid h-11 w-11 shrink-0 place-items-center" aria-hidden="true">
        <svg viewBox="0 0 36 36" className="h-11 w-11 -rotate-90">
          <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeOpacity=".14" strokeWidth="3" />
          <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset} className="text-primary transition-[stroke-dashoffset] duration-200" />
        </svg>
        <span className="absolute text-[10px] font-bold tabular-nums">{value}%</span>
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex items-center justify-between gap-3 text-sm"><span className="truncate font-medium">{status || "Publishing content..."}</span><span className="shrink-0 font-semibold tabular-nums">{value}%</span></div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Publishing progress" aria-valuemin={1} aria-valuemax={100} aria-valuenow={value}>
          <div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${value}%` }} />
        </div>
      </div>
    </div>
  );
}
