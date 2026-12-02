import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/nexora/ui";
import { EntertainmentDiscovery } from "@/components/nexora/EntertainmentDiscovery";
import { FreeEntertainmentLibrary } from "@/components/nexora/FreeEntertainmentLibrary";

export const Route = createFileRoute("/watch")({
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Watch — NEXORA" },
      { name: "description", content: "Discover free, rights-cleared movies and episodes, plus series and show trailers." },
      { property: "og:title", content: "Watch — NEXORA" },
      { property: "og:description", content: "Free movies and episodes with commercial streaming rights verified for Nexora." },
    ],
  }),
  component: Watch,
});

function Watch() {
  return (
    <div className="space-y-6">
      <PageHeader title="Watch" />
      <section className="rounded-2xl border border-violet-400/20 bg-gradient-to-r from-violet-500/10 via-card to-cyan-500/10 p-4">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">Nexora Entertainment</p>
        <h2 className="mt-1 text-xl font-black tracking-tight">Movies, series and shows</h2>
        <p className="mt-1 text-xs text-muted-foreground">Explore trailers and watch full titles only when streaming rights are verified for commercial use.</p>
      </section>
      <FreeEntertainmentLibrary />
      <EntertainmentDiscovery />
    </div>
  );
}
