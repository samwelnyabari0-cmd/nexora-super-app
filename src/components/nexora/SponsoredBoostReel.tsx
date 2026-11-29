import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Megaphone, Play } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { getFreshR2MediaPlaybackUrl } from "@/lib/r2-media-playback";

type SponsoredReel = {
  campaign_id: string; post_id: string; owner_id: string; caption: string | null;
  media_url: string | null; media_type: string | null; thumbnail_url: string | null;
  media_storage_provider: "supabase" | "r2" | null; media_storage_key: string | null;
  thumbnail_storage_provider: "supabase" | "r2" | null; thumbnail_storage_key: string | null;
};

export function SponsoredBoostReel() {
  const { user } = useSession();
  const [ad, setAd] = useState<SponsoredReel | null>(null);
  const [media, setMedia] = useState("");
  const [poster, setPoster] = useState("");
  const [failed, setFailed] = useState(false);
  const cardRef = useRef<HTMLElement | null>(null);
  const recorded = useRef(false);

  useEffect(() => {
    let active = true;
    if (!user?.id) return;
    void (supabase as any).rpc("get_sponsored_boost_reels", { p_limit: 1 }).then(async ({ data, error }: { data: SponsoredReel[] | null; error: any }) => {
      if (!active || error || !data?.length) return;
      const row = data[0];
      setAd(row);
      const resolve = async (url: string | null, key: string | null, provider: string | null, postId: string, asset: "media" | "thumbnail") => {
        if (provider === "r2") return getFreshR2MediaPlaybackUrl(postId, asset);
        if (!url && !key) return "";
        if (url && (url.startsWith("https://") || url.startsWith("http://"))) return url;
        const { data: signed } = await supabase.storage.from("post-media").createSignedUrl(key || url || "", 900);
        return signed?.signedUrl ?? "";
      };
      const [src, thumb] = await Promise.all([
        resolve(row.media_url, row.media_storage_key, row.media_storage_provider, row.post_id, "media"),
        resolve(row.thumbnail_url, row.thumbnail_storage_key, row.thumbnail_storage_provider, row.post_id, "thumbnail"),
      ]);
      if (active) { setMedia(src ?? ""); setPoster(thumb ?? ""); }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [user?.id]);

  useEffect(() => {
    const element = cardRef.current;
    if (!element || !ad || !user?.id) return;
    const observer = new IntersectionObserver((entries) => {
      if (recorded.current || !entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.5)) return;
      recorded.current = true;
      void (supabase as any).rpc("record_boost_impression", { p_campaign_id: ad.campaign_id, p_action: "view" });
    }, { threshold: [0.5] });
    observer.observe(element);
    return () => observer.disconnect();
  }, [ad?.campaign_id, user?.id]);

  if (!ad || !media || failed) return null;
  return (
    <article ref={cardRef} data-reel-id={`sponsored:${ad.campaign_id}`} className="relative flex h-[100svh] min-h-[100svh] snap-start snap-always items-center justify-center bg-[#09090d]">
      <video src={media} poster={poster || undefined} controls playsInline preload="metadata" className="h-full w-full object-contain" onError={() => setFailed(true)} />
      <div className="pointer-events-none absolute left-4 top-20 flex items-center gap-1.5 rounded-full border border-amber-300/30 bg-black/75 px-3 py-1.5 text-xs font-bold text-amber-200"><Megaphone className="h-3.5 w-3.5" /> Sponsored</div>
      <div className="absolute bottom-8 left-4 right-5 space-y-2 bg-gradient-to-t from-black/80 to-transparent pb-4 pt-10">
        <p className="text-sm font-semibold">{ad.caption || "Discover this creator on NEXORA"}</p>
        <Link to="/u/$userId" params={{ userId: ad.owner_id }} onClick={() => { void (supabase as any).rpc("record_boost_action", { p_campaign_id: ad.campaign_id, p_action: "profile_visit" }); }} className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold text-black"><Play className="h-3.5 w-3.5" /> View creator</Link>
      </div>
    </article>
  );
}
