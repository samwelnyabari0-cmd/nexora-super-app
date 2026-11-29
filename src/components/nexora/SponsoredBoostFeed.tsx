import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Megaphone } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { getFreshR2MediaPlaybackUrl } from "@/lib/r2-media-playback";

type Ad = { campaign_id:string; post_id:string; owner_id:string; caption:string|null; media_url:string|null; media_type:string|null; thumbnail_url:string|null; media_storage_provider:string|null; media_storage_key:string|null; thumbnail_storage_provider:string|null; thumbnail_storage_key:string|null };
export function SponsoredBoostFeed() {
 const {user}=useSession(); const [ad,setAd]=useState<Ad|null>(null); const [media,setMedia]=useState(""); const [poster,setPoster]=useState(""); const [failed,setFailed]=useState(false); const ref=useRef<HTMLElement|null>(null);
 useEffect(()=>{let live=true;if(!user?.id)return;void (supabase as any).rpc("get_sponsored_boost_reels",{p_limit:1}).then(async({data,error}:{data:Ad[]|null,error:any})=>{
 if(!live||error||!data?.length)return;const row=data[0];setAd(row);
 const resolve=async(url:string|null,key:string|null,provider:string|null,post:string,asset:"media"|"thumbnail")=>{
 if(provider==="r2")return getFreshR2MediaPlaybackUrl(post,asset);
 if(!url&&!key)return "";if(url&&(url.startsWith("https://")||url.startsWith("http://")))return url;
 const {data:signed}=await supabase.storage.from("post-media").createSignedUrl(key||url||"",900);return signed?.signedUrl||"";
 };
 const [m,t]=await Promise.all([resolve(row.media_url,row.media_storage_key,row.media_storage_provider,row.post_id,"media"),resolve(row.thumbnail_url,row.thumbnail_storage_key,row.thumbnail_storage_provider,row.post_id,"thumbnail")]);if(live){setMedia(m||"");setPoster(t||"");}
 }).catch(()=>undefined);return()=>{live=false};},[user?.id]);
 useEffect(()=>{if(!ref.current||!ad||!user?.id)return;let sent=false;const obs=new IntersectionObserver(entries=>{if(sent||!entries.some(e=>e.isIntersecting&&e.intersectionRatio>=.5))return;sent=true;void (supabase as any).rpc("record_boost_impression",{p_campaign_id:ad.campaign_id,p_action:"view"});},{threshold:[.5]});obs.observe(ref.current);return()=>obs.disconnect();},[ad?.campaign_id,user?.id]);
 if(!ad||!media||failed)return null;
 return <article ref={ref} className="overflow-hidden rounded-2xl border bg-card shadow-sm">
 <div className="relative aspect-video bg-black"><video src={media} poster={poster||undefined} controls playsInline preload="metadata" className="h-full w-full object-contain" onError={()=>setFailed(true)}/>
 <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full border border-amber-300/30 bg-black/75 px-2.5 py-1 text-xs font-bold text-amber-200"><Megaphone className="h-3.5 w-3.5"/> Sponsored</span></div>
 <div className="space-y-2 p-3"><p className="line-clamp-3 text-sm font-semibold">{ad.caption||"Discover this creator on NEXORA"}</p><Link to="/u/$userId" params={{userId:ad.owner_id}} onClick={()=>{void (supabase as any).rpc("record_boost_action",{p_campaign_id:ad.campaign_id,p_action:"profile_visit"});}} className="inline-flex rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground">Visit creator</Link></div>
 </article>;
}
