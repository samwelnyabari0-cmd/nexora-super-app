import TierGatedCreatorStudio from "@/components/nexora/src/components/nexora/src/components/nexora/TierGatedCreatorStudio";
import CreatorStudioMobileFlow from "@/components/nexora/creator-studio/CreatorStudioMobileFlow";
import { CREATOR_STUDIO_ACTION_HOST_CLASS } from "@/components/nexora/creator-studio/creatorStudioActionHost";
import { triggerCreatorPublish } from "@/components/nexora/creator-studio/triggerCreatorPublish";
import { CreatorPublishProgress } from "@/components/nexora/creator-studio/CreatorPublishProgress";
import { CreatorMediaCarouselEditor } from "@/components/nexora/creator-studio/CreatorMediaCarouselEditor";
import AdvancedVideoStudioEditor from "@/components/nexora/AdvancedVideoStudioEditor";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Upload, Save, Trash2, Image, FileText, ShieldCheck, Sparkles, Film } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { useApp } from "@/features/core/store";
import { useWorkspace } from "@/features/core/workspace";

import { PageHeader } from "@/components/nexora/ui";
import { StudioCapture } from "@/components/nexora/StudioCapture";
import { CoverPicker } from "@/components/nexora/src/components/nexora/src/components/nexora/CoverPicker";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { accountTierFromUser, DAILY_MEDIA_UPLOAD_LIMITS, UPLOAD_POLICY } from "@/lib/upload-policy";
import { getStorageUsageWarning } from "@/lib/storage-usage";
import { ContentTypePicker } from "@/components/nexora/ContentTypePicker";
import { CONTENT_TYPES, kindFor, pickMedia, typeTag, type ContentType, type UploadClassification } from "@/lib/post-types";
import { cleanupR2MediaObjects, createR2MediaUploadUrl, verifyR2MediaUpload, syncMyR2StorageUsage } from "@/lib/r2-media.functions";
import { uploadFileWithProgress, uploadR2MediaFile } from "@/lib/media-upload";
import { bakeCreateImageFilter, getCreateMediaFilterCss, type SlideImageAdjustments } from "@/lib/create-media-effects";
import { deleteLocalCreatorDraft, getLocalCreatorDraft, listLocalCreatorDrafts, saveLocalCreatorDraft } from "@/lib/creator-draft-cache";
import { buildOfflineCreatorDraftAttachments } from "@/lib/creator-draft-offline";
import { buildOfflinePostAttachments } from "@/lib/offline-post-attachments";
import { shouldUseR2ForCreatorPost } from "@/lib/creator-post-upload-policy";
import { MediaFramingEditor } from "@/components/nexora/MediaFramingEditor";
import { createMediaPoster } from "@/lib/media-poster";
import { useCreatorPreviewSettings } from "@/lib/creator-preview-settings";
import { getFreshR2MediaPlaybackUrl } from "@/lib/r2-media-playback";
import { getMediaAspectRatioValue, normalizeMediaFraming, type MediaFrameRatio } from "@/lib/media-framing";
import { CaptionField, isCaptionWithinHashtagLimit, isCaptionWithinLimit } from "@/components/nexora/CaptionExperience";
import { CollabInvitePicker } from "@/components/nexora/CollabInvitePicker";
import { InstagramCreateUploadFlow } from "@/components/nexora/InstagramCreateUploadFlow";

export const Route = createFileRoute("/create")({
  head: () => ({
    meta: [
      { title: "Creator Studio Plus — NEXORA" },
      {
        name: "description",
        content: "Capture photos and clips, style media, compose posts and manage session drafts.",
      },
      { property: "og:title", content: "Creator Studio Plus — NEXORA" },
      {
        property: "og:description",
        content: "Capture photos and clips, style media, compose posts and manage session drafts.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Create,
});
function Create() {
  const { createPost, relay } = useApp();
  const { user } = useSession();
  const { drafts, saveDraft, removeDraft, notify, preferences, replaceDrafts } = useWorkspace();
  const nav = useNavigate();
  const [id, setId] = useState("");
  const [caption, setCaption] = useState("");
  const [tags, setTags] = useState("creators");
  const [shareToAcademicHub, setShareToAcademicHub] = useState(false);
  const [audience, setAudience] = useState<"public" | "private">(
    preferences.privateProfile ? "private" : "public",
  );
  const [media, setMedia] = useState<string>();
  const [originalMedia, setOriginalMedia] = useState<string>();
  const [mediaFiles, setMediaFiles] = useState<Blob[]>([]);
  const [mediaType, setMediaType] = useState<string>();
  const [error, setError] = useState("");
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadStatus, setUploadStatus] = useState("");
  const [filter, setFilter] = useState("original");
  const [filterIntensity, setFilterIntensity] = useState(80);
  const [format, setFormat] = useState("square");
  const [frameRatio, setFrameRatio] = useState<MediaFrameRatio>("original");
  const [focalX, setFocalX] = useState(50);
  const [focalY, setFocalY] = useState(50);
  const [zoom, setZoom] = useState(1);
  const [dominantColor, setDominantColor] = useState("#171717");
  const [cover, setCover] = useState<Blob | null>(null);
  const [coverSlideIndex, setCoverSlideIndex] = useState(0);
  const [slideFrameRatios, setSlideFrameRatios] = useState<MediaFrameRatio[]>([]);
  const [slideFocalPoints, setSlideFocalPoints] = useState<{ x: number; y: number }[]>([]);
  const [slideZooms, setSlideZooms] = useState<number[]>([]);
  const [slideAdjustments, setSlideAdjustments] = useState<Record<number, SlideImageAdjustments>>({});
  const [contentType, setContentType] = useState<ContentType>("post");
  useEffect(() => {
    let requested = "";
    try {
      requested = window.sessionStorage.getItem("nexora:create-type") ?? "";
      window.sessionStorage.removeItem("nexora:create-type");
    } catch { /* Continue with the default post composer. */ }
    const supported: ContentType[] = ["reel", "video", "post", "story"];
    if (supported.includes(requested as ContentType)) {
      const selected = requested as ContentType;
      setContentType(selected);
      setMediaClassification({ contentType: selected === "video" || selected === "reel" ? selected : "post", aspectRatio: null, durationSeconds: null });
    } else if (requested === "edits") {
      setContentType("reel");
      setMediaClassification({ contentType: "reel", aspectRatio: null, durationSeconds: null });
      setNote("Edits mode: choose a video to trim, add captions and select a cover.");
    }
  }, []);
  const [mediaClassification, setMediaClassification] = useState<UploadClassification>({ contentType: "post", aspectRatio: null, durationSeconds: null });
  const [note, setNote] = useState("");
  const [savingDraft, setSavingDraft] = useState(false);
  const [, setPlanExpiryPulse] = useState(0);
  const [storageUsage, setStorageUsage] = useState<{ used_bytes: number; reserved_bytes: number; quota_bytes: number; available_bytes: number } | null>(null);
  const [profileAccountType, setProfileAccountType] = useState<string | null>(null);
  const [isMatchReaction, setIsMatchReaction] = useState(false);
  const [selectedCollaboratorIds, setSelectedCollaboratorIds] = useState<string[]>([]);
  const [boostAfterPublish, setBoostAfterPublish] = useState(false);
  const [partnershipLabelEnabled, setPartnershipLabelEnabled] = useState(false);
  const [productTags, setProductTags] = useState<{ name: string; price: string; currency: "KES" | "USD"; url: string }[]>([]);
  const [availableChannels, setAvailableChannels] = useState<{ id: string; name: string; allow_member_replies: boolean }[]>([]);
  const [selectedChannelId, setSelectedChannelId] = useState("");
  const accept = CONTENT_TYPES.find((c) => c.id === contentType)?.accept || "image/*,video/*";
  const input = useRef<HTMLInputElement>(null);
  const publishFormRef = useRef<HTMLFormElement>(null);
  const publishSubmitButtonRef = useRef<HTMLButtonElement>(null);
  const publishInFlightRef = useRef(false);
  const saveDraftButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const reactionCaption = window.sessionStorage.getItem("nexora:match-reaction-caption");
    if (!reactionCaption) return;
    setCaption(reactionCaption);
    setIsMatchReaction(true);
    window.sessionStorage.removeItem("nexora:match-reaction-max-seconds");
    setTags("NexoraArena, MatchReaction");
    setContentType("reel");
    setMediaClassification({ contentType: "reel", aspectRatio: null, durationSeconds: null });
    setNote("Match reaction mode: keep your clip to 15 seconds or less. Your fixture score and hashtag are prefilled.");
    window.sessionStorage.removeItem("nexora:match-reaction-caption");
  }, []);
  useEffect(() => {
    if (!user?.id) { setAvailableChannels([]); setSelectedChannelId(""); return; }
    let active = true;
    void (async () => {
      const { data: memberships, error: membershipError } = await (supabase as any).from("channel_members").select("channel_id,role").eq("user_id", user.id);
      if (membershipError || !active) return;
      const membershipRows = (memberships ?? []) as { channel_id: string; role: string }[];
      const memberIds = membershipRows.map((item) => item.channel_id);
      if (!memberIds.length) { setAvailableChannels([]); setSelectedChannelId(""); return; }
      const { data: channels, error: channelError } = await (supabase as any).from("channels").select("id,name,allow_member_replies").in("id", memberIds).order("name");
      if (!active) return;
      if (channelError) { console.warn("Broadcast channels could not be loaded for post tagging:", channelError); return; }
      const roleByChannel = new Map(membershipRows.map((item) => [item.channel_id, item.role]));
      const rows = ((channels ?? []) as { id: string; name: string; allow_member_replies: boolean }[])
        .filter((item) => roleByChannel.get(item.id) === "owner" || roleByChannel.get(item.id) === "moderator" || item.allow_member_replies);
      setAvailableChannels(rows);
      setSelectedChannelId((current) => rows.some((row) => row.id === current) ? current : "");
    })();
    return () => { active = false; };
  }, [user?.id]);
  useEffect(() => {
    if (!user?.id) { setProfileAccountType(null); return; }
    let active = true;
    void (async () => {
      const { data, error: profileError } = await (supabase as any)
        .from("profiles")
        .select("account_type")
        .eq("id", user.id)
        .maybeSingle();
      if (!active) return;
      if (profileError) {
        console.warn("Account role could not be loaded for upload limits:", profileError);
        return;
      }
      setProfileAccountType(typeof data?.account_type === "string" ? data.account_type : null);
    })();
    return () => { active = false; };
  }, [user?.id]);
  useEffect(() => {
    if (!user) { setStorageUsage(null); return; }
    let active = true;
    void (async () => {
      try {
        await syncMyR2StorageUsage({ data: {} });
        const { data, error: usageError } = await (supabase as any).rpc("get_my_account_storage_usage");
        if (usageError) throw usageError;
        if (active && data) setStorageUsage(data as { used_bytes: number; reserved_bytes: number; quota_bytes: number; available_bytes: number });
      } catch (storageError) {
        console.warn("Account storage usage could not be loaded:", storageError);
      }
    })();
    return () => { active = false; };
  }, [user?.id]);
  const storageLabel = storageUsage
    ? `${(storageUsage.used_bytes / 1024 ** 3).toFixed(2)} GB used of ${(storageUsage.quota_bytes / 1024 ** 3).toFixed(0)} GB; ${(storageUsage.available_bytes / 1024 ** 3).toFixed(2)} GB available`
    : "Storage usage loading...";
  const storageWarning = storageUsage ? getStorageUsageWarning(storageUsage) : null;
  const uploadTier = accountTierFromUser(user, profileAccountType);
  const appMetadata = user?.app_metadata ?? {};
  const rawPlan = String(
    appMetadata.subscription_tier ?? appMetadata.plan ?? "free"
  ).toLowerCase();
  const planExpiresAt = Date.parse(String(appMetadata.subscription_expires_at ?? ""));
  const hasActivePaidPlan =
    (rawPlan === "pro" || rawPlan === "studio") &&
    Number.isFinite(planExpiresAt) &&
    planExpiresAt > Date.now();

  const userPlan = hasActivePaidPlan ? rawPlan : "free";

  useEffect(() => {
    if (!Number.isFinite(planExpiresAt) || planExpiresAt <= Date.now()) return;
    const timeout = window.setTimeout(
      () => setPlanExpiryPulse((value) => value + 1),
      planExpiresAt - Date.now() + 50,
    );
    return () => window.clearTimeout(timeout);
  }, [planExpiresAt]);
  const uploadLimits = UPLOAD_POLICY[uploadTier];
  const tagList = tags
    .split(",")
    .map((t) => t.trim().replace(/^#/, ""))
    .filter(Boolean);
  const draft = (key: string) => ({
    id: key,
    caption,
    media,
    mediaType,
    tags: tagList,
    audience,
    filter,
    format,
    mediaPaths: drafts.find((item) => item.id === key)?.mediaPaths,
    contentType,
    mediaComposition: { version: 1 as const, coverSlideIndex, slideFrameRatios, focalPoints: slideFocalPoints, zooms: slideZooms, slideAdjustments },
  });
  // Keep a private, device-local recovery copy so refreshes and brief offline periods
  // do not discard the creator's current composition or selected media blobs.
  useEffect(() => {
    if (!user?.id || (!caption.trim() && mediaFiles.length === 0)) return;
    const draftId = id || crypto.randomUUID();
    if (!id) setId(draftId);
    const timeout = window.setTimeout(() => {
      void saveLocalCreatorDraft({
        id: draftId,
        ownerId: user.id,
        caption,
        tags: tagList,
        audience,
        filter,
        format,
        mediaType,
        contentType,
        mediaFiles,
        cover,
        coverSlideIndex,
        slideFrameRatios,
        focalPoints: slideFocalPoints,
        zooms: slideZooms,
        slideAdjustments,
        updatedAt: Date.now(),
      }).then(() => {
        saveDraft({
          id: draftId, caption, media, mediaType, tags: tagList, audience,
          filter, format, contentType,
          mediaPaths: drafts.find((item) => item.id === draftId)?.mediaPaths,
          mediaComposition: { version: 1 as const, coverSlideIndex, slideFrameRatios, focalPoints: slideFocalPoints, zooms: slideZooms, slideAdjustments },
        }, { announce: false });
      }).catch((cacheError) => {
        console.warn("Local creator draft recovery could not be updated:", cacheError);
      });
    }, 650);
    return () => window.clearTimeout(timeout);
  }, [user?.id, id, caption, tags, audience, filter, format, mediaType, contentType, mediaFiles, media, cover, coverSlideIndex, slideFrameRatios, slideFocalPoints, slideZooms, slideAdjustments, saveDraft]);
  useEffect(() => {
    let active = true;
    if (!user?.id) {
      replaceDrafts([]);
      return () => {
        active = false;
      };
    }
    void (async () => {
      const { data, error: loadError } = await (supabase as any)
        .from("creator_drafts")
        .select("id, caption, media_paths, media_type, content_type, tags, audience, filter, format, media_composition")
        .order("updated_at", { ascending: false });
      if (!active) return;
      if (loadError) {
        setError("Your saved drafts could not be loaded. Please refresh and try again.");
        return;
      }
      const cloudDrafts = (data ?? []).map((row: any) => ({
        id: row.id,
        caption: row.caption ?? "",
        mediaType: row.media_type ?? undefined,
        mediaPaths: Array.isArray(row.media_paths) ? row.media_paths : [],
        contentType: row.content_type ?? "post",
        tags: Array.isArray(row.tags) ? row.tags : [],
        audience: row.audience === "private" ? "private" as const : "public" as const,
        filter: row.filter ?? "original",
        format: row.format ?? "square",
        mediaComposition: row.media_composition ?? { version: 1, coverSlideIndex: 0, slideFrameRatios: [], focalPoints: [], zooms: [], coverPath: null },
      }));
      const localDrafts = await listLocalCreatorDrafts(user.id).catch(() => []);
      if (!active) return;
      const merged = new Map<string, (typeof drafts)[number]>(cloudDrafts.map((item: any) => [item.id, item as (typeof drafts)[number]]));
      for (const item of localDrafts) {
        merged.set(item.id, {
          id: item.id, caption: item.caption, mediaType: item.mediaType,
          mediaPaths: cloudDrafts.find((cloud: any) => cloud.id === item.id)?.mediaPaths ?? [],
          contentType: item.contentType, tags: item.tags, audience: item.audience,
          filter: item.filter, format: item.format,
          mediaComposition: { version: 1, coverSlideIndex: item.coverSlideIndex ?? 0, slideFrameRatios: item.slideFrameRatios ?? [], focalPoints: item.focalPoints ?? [], zooms: item.zooms ?? [], coverPath: cloudDrafts.find((cloud: any) => cloud.id === item.id)?.mediaComposition?.coverPath ?? null },
        });
      }
      replaceDrafts(Array.from(merged.values()));
    })();
    return () => {
      active = false;
    };
  }, [user?.id, replaceDrafts]);

  const queued = relay.some(
    (item) => item.kind === "post" && (item.payload as { draftId?: string }).draftId === id,
  );
  const reset = () => {
    if (id) void deleteLocalCreatorDraft(id).catch(() => undefined);
    setId("");
    setCaption("");
    setTags("creators");
    setMedia(undefined);
    setOriginalMedia(undefined);
    setMediaFiles([]);
    setSlideFrameRatios([]);
    setSlideFocalPoints([]);
    setSlideZooms([]);
    setSlideAdjustments({});
    setCoverSlideIndex(0);
    setMediaType(undefined);
    setCover(null);
    setContentType("post");
    setShareToAcademicHub(false);
    setMediaClassification({ contentType: "post", aspectRatio: null, durationSeconds: null });
    setFilter("original");
    setFormat("landscape");
    setFrameRatio("original");
    setFocalX(50);
    setFocalY(50);
    setZoom(1);
    setDominantColor("#171717");
    setSelectedCollaboratorIds([]);
    setError("");
  };
  const handleInstagramFlowFiles = (picked: File[]) => {
    pickMedia(picked, {
      contentType,
      tier: uploadTier,
      setError,
      setNote,
      accept: (url, files, type, classification) => {
        setMedia(url);
        setOriginalMedia(url);
        setMediaFiles(files);
        setMediaType(type);
        setMediaClassification(classification);
        setFrameRatio("original");
        setFocalX(50);
        setFocalY(50);
        setZoom(1);
        if (type.startsWith("video/") && contentType === "post") setContentType(classification.contentType);
      },
    });
  };

  const handleCapture = (url: string, type: string) => {
    setMedia(url);
    setOriginalMedia(url);
    setMediaType(type);
    setError("");
    void fetch(url)
      .then((response) => response.blob())
      .then((blob) => {
        const extension = type.startsWith("video/") ? "webm" : "jpg";
        const file = new File([blob], `capture.${extension}`, { type });
        pickMedia([file], {
          contentType, tier: uploadTier, setError, setNote,
          accept: (previewUrl, files, mimeType, classification) => {
            setMedia(previewUrl); setOriginalMedia(previewUrl); setMediaFiles(files);
            setMediaType(mimeType); setMediaClassification(classification);
            setFrameRatio("original"); setFocalX(50); setFocalY(50); setZoom(1);
            if (mimeType.startsWith("video/") && contentType !== "collab") setContentType(classification.contentType);
          },
        });
      })
      .catch(() => setError("Captured media could not be prepared for upload."));
  };

  const restoreDraft = async (draftId: string) => {
    const saved = drafts.find((item) => item.id === draftId);
    if (!saved) return;
    setId(saved.id); setCaption(saved.caption); setTags(saved.tags.join(", "));
    setMedia(undefined); setOriginalMedia(undefined); setMediaFiles([]);
    setMediaType(saved.mediaType); setContentType((saved.contentType as ContentType) || "post");
    setAudience(saved.audience); setFilter(saved.filter || "original");
    setFormat(saved.format || "landscape"); setError("");
    const localDraft = user?.id ? await getLocalCreatorDraft(user.id, draftId).catch(() => null) : null;
    if (localDraft?.mediaFiles?.length) {
      const files = localDraft.mediaFiles;
      const urls = files.map((file) => URL.createObjectURL(file));
      setMedia(urls[0]); setOriginalMedia(urls[0]); setMediaFiles(files);
      setCover(localDraft.cover ?? null);
      setCoverSlideIndex(localDraft.coverSlideIndex ?? saved.mediaComposition?.coverSlideIndex ?? 0);
      setSlideFrameRatios((localDraft.slideFrameRatios ?? saved.mediaComposition?.slideFrameRatios ?? files.map(() => "original")) as MediaFrameRatio[]);
      setSlideFocalPoints(localDraft.focalPoints ?? saved.mediaComposition?.focalPoints ?? files.map(() => ({ x: 50, y: 50 })));
      setSlideZooms(localDraft.zooms ?? saved.mediaComposition?.zooms ?? files.map(() => 1));
      setSlideAdjustments(localDraft.slideAdjustments ?? saved.mediaComposition?.slideAdjustments ?? {});
      setMediaType(localDraft.mediaType ?? saved.mediaType);
      setCaption(localDraft.caption);
      setTags(localDraft.tags.join(", "));
      setAudience(localDraft.audience);
      setFilter(localDraft.filter);
      setFormat(localDraft.format);
      setContentType((localDraft.contentType as ContentType) || "post");
      return;
    }
    if (saved.mediaPaths?.length) {
      const downloads = await Promise.all(saved.mediaPaths.map((storedPath) => supabase.storage.from("creator-drafts").download(storedPath)));
      if (downloads.some(({ data, error: downloadError }) => downloadError || !data)) {
        setError("Some media in this draft could not be restored. Please try again.");
        return;
      }
      const files = downloads.map(({ data }) => data as Blob);
      const urls = files.map((file) => URL.createObjectURL(file));
      setMedia(urls[0]); setOriginalMedia(urls[0]); setMediaFiles(files);
      setCoverSlideIndex(saved.mediaComposition?.coverSlideIndex ?? 0);
      setSlideFrameRatios((saved.mediaComposition?.slideFrameRatios ?? files.map(() => "original")) as MediaFrameRatio[]);
      setSlideFocalPoints(saved.mediaComposition?.focalPoints ?? files.map(() => ({ x: 50, y: 50 })));
      setSlideZooms(saved.mediaComposition?.zooms ?? files.map(() => 1));
      setSlideAdjustments(saved.mediaComposition?.slideAdjustments ?? {});
      if (saved.mediaComposition?.coverPath) { const { data: coverBlob, error: coverError } = await supabase.storage.from("creator-drafts").download(saved.mediaComposition.coverPath); if (!coverError && coverBlob) setCover(coverBlob); }
    }
  };

  const uploadSelectedFiles = (picked: File[]) => {
    pickMedia(picked, {
      contentType, tier: uploadTier, setError, setNote,
      accept: (url, files, type, classification) => {
        setMedia(url); setOriginalMedia(url); setMediaFiles(files);
        setMediaType(type); setMediaClassification(classification);
        setFrameRatio("original"); setFocalX(50); setFocalY(50); setZoom(1);
        setSlideFrameRatios(files.map(() => "original")); setSlideFocalPoints(files.map(() => ({ x: 50, y: 50 }))); setSlideZooms(files.map(() => 1)); setSlideAdjustments({}); setCoverSlideIndex(0);
        if (type.startsWith("video/") && contentType !== "collab") setContentType(classification.contentType);
      },
    });
  };

  const appendSelectedFiles = (picked: File[]) => {
    const existingCount = mediaFiles.length;
    const existingFiles = mediaFiles.map((file, index) => file instanceof File ? file : new File([file], `slide-${index + 1}`, { type: file.type || "application/octet-stream" }));
    pickMedia([...existingFiles, ...picked], {
      contentType, tier: uploadTier, setError, setNote,
      accept: (url, files, type, classification) => {
        setMedia(url); setOriginalMedia(url); setMediaFiles(files);
        setMediaType(type); setMediaClassification(classification);
        setSlideFrameRatios((current) => [...current.slice(0, existingCount), ...files.slice(existingCount).map(() => "original" as MediaFrameRatio)]);
        setSlideFocalPoints((current) => [...current.slice(0, existingCount), ...files.slice(existingCount).map(() => ({ x: 50, y: 50 }))]);
        setSlideZooms((current) => [...current.slice(0, existingCount), ...files.slice(existingCount).map(() => 1)]);
        if (type.startsWith("video/") && contentType === "post") setContentType(classification.contentType);
      },
    });
  };

  const extractMotionAsReel = async () => {
    const motionFiles = mediaFiles
      .filter((file) => file.type.startsWith("video/"))
      .map((file, index) => file instanceof File ? file : new File([file], "motion-" + (index + 1), { type: file.type || "video/webm" }));
    if (!motionFiles.length) {
      setError("Add at least one video or Reel before extracting a Reel.");
      return;
    }
    if (!user?.id) {
      setError("Sign in before extracting a Reel so the original mixed deck can be preserved as a draft.");
      return;
    }
    const sourceDeckDraftId = id || crypto.randomUUID();
    try {
      await saveLocalCreatorDraft({
        id: sourceDeckDraftId,
        ownerId: user.id,
        caption,
        tags: tagList,
        audience,
        filter,
        format,
        mediaType,
        contentType,
        mediaFiles: [...mediaFiles],
        cover,
        coverSlideIndex,
        slideFrameRatios: [...slideFrameRatios],
        focalPoints: [...slideFocalPoints],
        zooms: [...slideZooms],
        updatedAt: Date.now(),
      });
      saveDraft(draft(sourceDeckDraftId), { announce: false });
    } catch {
      setError("The original mixed deck could not be preserved. Reel extraction was cancelled.");
      return;
    }
    setId(crypto.randomUUID());
    pickMedia(motionFiles, {
      contentType: "reel",
      tier: uploadTier,
      setError,
      setNote,
      accept: (url, files, type, classification) => {
        setMedia(url);
        setOriginalMedia(url);
        setMediaFiles(files);
        setMediaType(type);
        setMediaClassification({ ...classification, contentType: "reel" });
        setContentType("reel");
        setFrameRatio("9:16");
        setFormat("portrait");
        setSlideFrameRatios(files.map(() => "original"));
        setSlideFocalPoints(files.map(() => ({ x: 50, y: 50 })));
        setSlideZooms(files.map(() => 1));
        setSlideAdjustments({});
        setCoverSlideIndex(0);
        setCover(null);
        setNote(`Mixed deck preserved as draft. Extracted ${files.length} motion clip(s) into a separate Reel composition.`);
      },
    });
  };

  const changeFrameRatio = (value: MediaFrameRatio) => {
    setFrameRatio(value);
    setFormat(value === "9:16" ? "portrait" : value === "16:9" ? "landscape" : value === "original" ? "landscape" : "square");
  };

  const previewFilter = getCreateMediaFilterCss(filter, filterIntensity);
  return (
    <>
      <div className="hidden"><CreatorStudioMobileFlow
        userPlan={userPlan as "free" | "pro" | "studio"}
        media={media} mediaType={mediaType} mediaFiles={mediaFiles} selectedMediaCount={mediaFiles.length} frameRatio={frameRatio} onFrameRatioChange={changeFrameRatio}
        slideFrameRatios={slideFrameRatios} slideFocalPoints={slideFocalPoints} slideZooms={slideZooms}
        filter={filter} onFilterChange={setFilter} filterIntensity={filterIntensity} onFilterIntensityChange={setFilterIntensity}
        previewFilter={previewFilter}
        contentType={contentType}
        onContentTypeChange={(next) => next === "live" ? void nav({ to: "/live" }) : setContentType(next)}
        userId={user?.id}
        draftId={id}
        cover={cover}
        onCoverChange={setCover}
        activeMediaIndex={coverSlideIndex}
        onReplaceMediaFile={(index, file) => setMediaFiles((current) => current.map((item, itemIndex) => itemIndex === index ? file : item))}
        selectedCollaboratorIds={selectedCollaboratorIds}
        onCollaboratorsChange={setSelectedCollaboratorIds}
        drafts={drafts.map((item) => ({ id: item.id, caption: item.caption }))}
        onRestoreDraft={(draftId) => void restoreDraft(draftId)}
        onRemoveDraft={(draftId) => {
          const saved = drafts.find((item) => item.id === draftId);
          removeDraft(draftId);
          setId("");
          void deleteLocalCreatorDraft(draftId).catch(() => undefined);
          if (user?.id) {
            void supabase.from("creator_drafts").delete().eq("id", draftId).eq("user_id", user.id);
            const paths = [...(saved?.mediaPaths ?? []), saved?.mediaComposition?.coverPath].filter((path): path is string => typeof path === "string" && path.length > 0);
            if (paths.length) void supabase.storage.from("creator-drafts").remove(paths);
          }
        }}
        onCapture={handleCapture} onCaptureError={setError} onUploadFiles={uploadSelectedFiles}
        accept={accept} onAppendFiles={appendSelectedFiles} onExtractReel={extractMotionAsReel} onNewComposition={reset}
        onRemoveMedia={() => {
          setMedia(undefined); setOriginalMedia(undefined); setMediaFiles([]); setMediaType(undefined); setCover(null);
          setContentType("post"); setMediaClassification({ contentType: "post", aspectRatio: null, durationSeconds: null });
        }}
        caption={caption} onCaptionChange={setCaption} tags={tags} onTagsChange={setTags}
        audience={audience} onAudienceChange={setAudience}
        shareToAcademicHub={shareToAcademicHub} onShareToAcademicHubChange={setShareToAcademicHub}
        uploadLimits={`${uploadTier.replaceAll("_", " ")} plan: up to ${DAILY_MEDIA_UPLOAD_LIMITS[uploadTier]} media files per day (carousel files count individually). Format limits: ${uploadLimits.short === Infinity ? "unlimited" : uploadLimits.short} Reels, ${uploadLimits.feed === Infinity ? "unlimited" : uploadLimits.feed} feed posts, ${uploadLimits.long_form === Infinity ? "unlimited" : uploadLimits.long_form} long-form videos. Maximum combined upload size: ${uploadLimits.maxBytes >= 1024 ** 3 ? `${uploadLimits.maxBytes / 1024 ** 3} GB` : `${uploadLimits.maxBytes / 1024 ** 2} MB`}. Storage: ${storageLabel}.${storageWarning ? ` ${storageWarning}` : ""}`}
        error={error} note={note} uploadProgress={uploadProgress} uploadStatus={uploadStatus}
        publishDisabled={!caption.trim() || mediaFiles.length === 0 || !isCaptionWithinLimit(caption) || !isCaptionWithinHashtagLimit(caption) || queued || uploadProgress !== null}
        saveDraftDisabled={(!caption.trim() && !media) || queued || savingDraft}
        onPublish={() => triggerCreatorPublish(publishSubmitButtonRef.current, publishFormRef.current)}
        onSaveDraft={() => saveDraftButtonRef.current?.click()}
        onCancel={() => void nav({ to: "/" })}
        advancedEditor={mediaFiles.length > 1 || (mediaFiles.length <= 1 && media && mediaType?.startsWith("video/") && userPlan === "studio") ? (
          <>
            {mediaFiles.length > 1 && <CreatorMediaCarouselEditor
              files={mediaFiles}
              tier={userPlan as "free" | "pro" | "studio"}
              maxSlides={userPlan === "studio" ? 30 : userPlan === "pro" ? 15 : 6}
              contentType={contentType}
              onExtractReel={extractMotionAsReel}
              onFilesChange={setMediaFiles}
              onReplaceFile={(file, index) => pickMedia([file], {
                contentType, tier: uploadTier, setError, setNote,
                accept: (url, files, type, classification) => {
                  const next = [...mediaFiles];
                  next[index] = files[0];
                  setMediaFiles(next);
                  if (index === 0) {
                    setMedia(url);
                    setOriginalMedia(url);
                    setMediaType(type);
                    setMediaClassification(classification);
                  }
                },
              })}
              onVideoCoverChange={setCover}
              coverIndex={coverSlideIndex}
              onCoverIndexChange={setCoverSlideIndex}
              frameRatios={slideFrameRatios}
              onFrameRatiosChange={setSlideFrameRatios}
              focalPoints={slideFocalPoints}
              onFocalPointsChange={setSlideFocalPoints}
              zooms={slideZooms}
              onZoomsChange={setSlideZooms}
              slideAdjustments={slideAdjustments}
              onSlideAdjustmentsChange={setSlideAdjustments}
              onVideoExported={(file, index) => {
                const mimeType = file.type.split(";")[0] || "video/webm";
                const extension = mimeType.includes("mp4") ? "mp4" : "webm";
                const editedFile = new File([file], `edited-slide-${index + 1}.${extension}`, { type: mimeType });
                const nextFiles = mediaFiles.map((currentFile, currentIndex) => {
                  if (currentIndex === index) return editedFile;
                  return currentFile instanceof File ? currentFile : new File([currentFile], "slide-" + (currentIndex + 1), { type: currentFile.type || "application/octet-stream" });
                });
                pickMedia(nextFiles, {
                  contentType, tier: uploadTier, setError, setNote,
                  accept: (editedUrl, files, detectedType, classification) => {
                    setMediaFiles(files);
                    setMedia(editedUrl);
                    setOriginalMedia(editedUrl);
                    setMediaType(detectedType);
                    setMediaClassification(classification);
                    setNote(`Slide ${index + 1} video edit exported. The edited clip will be included in the existing publish upload.`);
                  },
                });
              }}
            />}
            {mediaFiles.length <= 1 && media && mediaType?.startsWith("video/") && userPlan === "studio" ? <AdvancedVideoStudioEditor
              key={originalMedia || media}
              videoSrc={originalMedia || media}
              onExported={(file) => {
                const mimeType = file.type.split(";")[0] || "video/webm";
                const extension = mimeType.includes("mp4") ? "mp4" : "webm";
                const editedFile = new File([file], `edited.${extension}`, { type: mimeType });
                pickMedia([editedFile], {
                  contentType, tier: uploadTier, setError, setNote,
                  accept: (editedUrl, files, detectedType, classification) => {
                    setMedia(editedUrl);
                    setOriginalMedia(editedUrl);
                    setMediaFiles(files);
                    setMediaType(detectedType);
                    setMediaClassification(classification);
                    setFrameRatio("original");
                    setFocalX(50);
                    setFocalY(50);
                    setZoom(1);
                    if (contentType !== "collab") setContentType(classification.contentType);
                    setCover(null);
                    setNote("Your edited video is ready. Publishing will upload the edited copy.");
                  },
                });
              }}
            /> : null}
          </>
        ) : null}
      /></div>
      <InstagramCreateUploadFlow
      mediaItems={mediaFiles}
      media={media}
      mediaType={mediaType}
      caption={caption}
      onCaptionChange={setCaption}
      mode={contentType === "reel" ? "reel" : contentType === "story" ? "story" : "post"}
      onModeChange={(mode) => {
        setContentType(mode);
        setMediaClassification({ contentType: mode === "reel" ? "reel" : "post", aspectRatio: null, durationSeconds: null });
      }}
      onFilterChange={setFilter}
      onRatioChange={(ratio) => changeFrameRatio(ratio === "reel" ? "9:16" : ratio === "portrait" ? "4:5" : "1:1")}
      onFiles={handleInstagramFlowFiles}
      onAppendFiles={appendSelectedFiles}
      onPublish={() => publishFormRef.current?.requestSubmit()}
      onSaveDraft={() => saveDraftButtonRef.current?.click()}
      onBack={() => void nav({ to: "/" })}
      onLive={() => void nav({ to: "/live" })}
      error={error}
      note={note}
      userId={user?.id}
      selectedCollaboratorIds={selectedCollaboratorIds}
      onCollaboratorsChange={(ids) => setSelectedCollaboratorIds(ids.slice(0, userPlan === "free" ? 1 : userPlan === "pro" ? 5 : Number.POSITIVE_INFINITY))}
      maxCollaborators={userPlan === "free" ? 1 : userPlan === "pro" ? 5 : Number.POSITIVE_INFINITY}
      audience={audience}
      onAudienceChange={(nextAudience) => { setAudience(nextAudience); if (nextAudience === "private") { setSelectedCollaboratorIds([]); setBoostAfterPublish(false); setSelectedChannelId(""); } }}
       boostAfterPublish={boostAfterPublish}
       onBoostAfterPublishChange={setBoostAfterPublish}
       partnershipLabelEnabled={partnershipLabelEnabled}
       onPartnershipLabelChange={setPartnershipLabelEnabled}
       productTags={productTags}
       onProductTagsChange={setProductTags}
       channels={availableChannels}
       selectedChannelId={selectedChannelId}
       onChannelChange={setSelectedChannelId}
    />
      <div className={CREATOR_STUDIO_ACTION_HOST_CLASS}>
    <div className="hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageHeader title="Creator Studio Plus" subtitle={user ? "Publish to your account" : "Sign in to publish"} />
        <Link to="/chrono" className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-cyan-300/25 bg-cyan-300/[.08] px-3 py-2 text-[11px] font-extrabold text-cyan-100 transition hover:border-cyan-200/50 hover:bg-cyan-300/[.14]">
          <Film className="h-4 w-4" /> Open CHRONO
        </Link>
      </div>
      <ContentTypePicker
        value={contentType}
        onSelect={(t) => (t === "live" ? void nav({ to: "/live" }) : setContentType(t))}
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          <div
            className={cn(
              "grid w-full overflow-hidden rounded-2xl border bg-muted",
              `format-${format}`,
            )}
          >
            {media ? (
              mediaType?.startsWith("video/") ? (
                <video
                  src={media}
                  controls
                  playsInline
                  className={cn("h-full max-h-[65dvh] w-full object-cover", `media-${filter}`)}
                  onError={() =>
                    setNote("This browser cannot preview this video, but it will still upload.")
                  }
                />
              ) : (
                <img
                  src={media}
                  alt="Selected media"
                  className={cn("h-full max-h-[65dvh] w-full object-cover", `media-${filter}`)}
                  onError={() => setError("Image could not be opened. Choose another file.")}
                />
              )
            ) : (
              <Image className="m-auto h-12 w-12 text-muted-foreground" />
            )}
          </div>
          <StudioCapture onCapture={handleCapture} onError={setError} />

          {media && mediaType?.startsWith("video/") && (
            <CoverPicker videoSrc={media} onCoverChange={(c) => setCover(c?.blob ?? null)} />
          )}
          <div className="mb-2 flex items-center justify-between rounded-2xl border bg-card/80 p-2 shadow-sm">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Open Pulse Passport"
                title="Pulse Passport"
                onClick={() => void nav({ to: "/profile", search: { handle: "", explore: false } })}
              >
                <ShieldCheck className="h-5 w-5 text-accent" />
              </Button>
              <div className="leading-tight">
                <p className="text-xs font-semibold">Pulse Passport</p>
                <p className="text-[11px] text-muted-foreground">Identity & sharing</p>
              </div>
            </div>
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground"><Sparkles className="h-3.5 w-3.5 text-accent" /> Creator post</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => input.current?.click()}>
              <Upload />
              Upload
            </Button>
            {media && (
              <Button
                variant="ghost"
                size="icon"
                title="Remove media"
                aria-label="Remove media"
                onClick={() => {
                  setMedia(undefined);
                  setOriginalMedia(undefined);
                  setMediaFiles([]);
                  setMediaType(undefined);
                  setCover(null);
                  setContentType("post");
                  setMediaClassification({ contentType: "post", aspectRatio: null, durationSeconds: null });
                }}
              >
                <Trash2 />
              </Button>
            )}
            <Button variant="ghost" onClick={reset}>
              <FileText />
              New composition
            </Button>
          </div>
          <input
            ref={input}
            type="file"
            accept={accept} multiple
            aria-label="Upload media"
            className="sr-only"
            onChange={(e) => {
              const picked = Array.from(e.target.files ?? []);
              e.target.value = "";
              pickMedia(picked, {
                contentType,
                tier: uploadTier,
                setError,
                setNote,
                accept: (url, files, type, classification) => {
                  setMedia(url);
                  setOriginalMedia(url);
                  setMediaFiles(files);
                  setMediaType(type);
                  setMediaClassification(classification);
                  setFrameRatio("original"); setFocalX(50); setFocalY(50); setZoom(1);
                  if (type.startsWith("video/") && contentType !== "collab") setContentType(classification.contentType);
                },
              });
            }}
          />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {note && !error && <p className="text-sm text-muted-foreground">{note}</p>}
          <p className="rounded-lg border border-border/60 bg-muted/30 p-3 text-xs text-muted-foreground">
            {uploadTier.replaceAll("_", " ")} plan: {uploadLimits.short === Infinity ? "unlimited" : uploadLimits.short} Reels, {uploadLimits.feed === Infinity ? "unlimited" : uploadLimits.feed} feed posts, {uploadLimits.long_form === Infinity ? "unlimited" : uploadLimits.long_form} long-form videos daily. Max combined upload size: {uploadLimits.maxBytes >= 1024 ** 3 ? `${uploadLimits.maxBytes / 1024 ** 3} GB` : `${uploadLimits.maxBytes / 1024 ** 2} MB`}. Storage: {storageLabel}.
          </p>
          {storageWarning && (
            <p
              role="status"
              aria-live="polite"
              className={cn(
                "rounded-lg border p-3 text-xs",
                storageUsage && getStorageUsageWarning(storageUsage)?.startsWith("Storage is 95") 
                  ? "border-destructive/40 bg-destructive/5 text-destructive"
                  : "border-amber-500/40 bg-amber-500/5 text-amber-700 dark:text-amber-300",
              )}
            >
              {storageWarning}
            </p>
          )}
          
          <TierGatedCreatorStudio
            userPlan={userPlan}
            selectedFilter={filter}
            onFilterChange={setFilter}
            filterIntensity={filterIntensity}
            onFilterIntensityChange={setFilterIntensity}
            onNavigateToSubscriptions={() => void nav({ to: "/subscriptions" })}
          />
          {media && mediaType?.startsWith("video/") && (
            userPlan === "studio" ? (
              <AdvancedVideoStudioEditor
                key={originalMedia || media}
                videoSrc={originalMedia || media}
                onExported={(file) => {
                  const mimeType = file.type.split(";")[0] || "video/webm";
                  const extension = mimeType.includes("mp4") ? "mp4" : "webm";
                  const editedFile = new File([file], `edited.${extension}`, { type: mimeType });
                  pickMedia([editedFile], {
                    contentType,
                    tier: uploadTier,
                    setError,
                    setNote,
                    accept: (editedUrl, files, detectedType, classification) => {
                      setMedia(editedUrl);
                      setOriginalMedia(editedUrl);
                      setMediaFiles(files);
                      setMediaType(detectedType);
                      setMediaClassification(classification);
                      setFrameRatio("original"); setFocalX(50); setFocalY(50); setZoom(1);
                      if (contentType !== "collab") setContentType(classification.contentType);
                      setCover(null);
                      setNote("Your edited video is ready. Publishing will upload the edited copy.");
                    },
                  });
                }}
              />
            ) : (
              <section className="space-y-2 rounded-xl border border-primary/20 bg-primary/[0.03] p-4">
                <h2 className="text-sm font-semibold">Advanced video export</h2>
                <p className="text-xs text-muted-foreground">Trim, mix audio, record voiceovers and add creator branding, then export a downloadable video with the Studio plan.</p>
                <Button type="button" size="sm" className="w-full" onClick={() => void nav({ to: "/subscriptions" })}>Explore Studio plan</Button>
              </section>
            )
          )}
          {media && (
            <MediaFramingEditor
              src={media}
              mediaType={mediaType}
              originalAspectRatio={getMediaAspectRatioValue(mediaClassification.aspectRatio)}
              frameRatio={frameRatio}
              focalX={focalX}
              focalY={focalY}
              zoom={zoom}
              onFrameRatioChange={(value) => {
                setFrameRatio(value);
                setFormat(value === "9:16" ? "portrait" : value === "16:9" ? "landscape" : value === "original" ? "landscape" : "square");
              }}
              onFramingChange={(value) => {
                const next = normalizeMediaFraming(value);
                setFocalX(next.focalX); setFocalY(next.focalY); setZoom(next.zoom);
              }}
            />
          )}
        </div>
        <form
          ref={publishFormRef}
          className="fixed left-[-10000px] top-0 h-px w-px overflow-hidden opacity-0 lg:static lg:h-auto lg:w-auto lg:overflow-visible lg:opacity-100 lg:space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if ((!caption.trim() && contentType !== "story") || queued) return;
            if (mediaFiles.length === 0) { setError("Select at least one photo or video from Launch Matrix before publishing."); return; }
            if (!isCaptionWithinLimit(caption)) { setError("Captions can contain up to 2,200 characters."); return; }
            if (!isCaptionWithinHashtagLimit(caption)) { setError("Use no more than 5 hashtags in a caption."); return; }
            if (isMatchReaction && (!mediaType?.startsWith("video/") || mediaClassification.durationSeconds === null || mediaClassification.durationSeconds > 15)) {
              setError("Choose a video clip with a confirmed duration of 15 seconds or less for a match reaction.");
              return;
            }
            if (!user) {
              notify("Sign in required", "Create an account before publishing to your profile.");
              void nav({ to: "/auth" });
              return;
            }
            if (publishInFlightRef.current) return;
            publishInFlightRef.current = true;
            setError("");
            setNote("");
            setUploadProgress(1);
            setUploadStatus("Preparing your post...");
            let savedPostId: string | null = null;
            try {
            setUploadStatus("Applying image edits...");
            const publishMediaFiles = await Promise.all(mediaFiles.map((file, index) => bakeCreateImageFilter(file, filter, filterIntensity, slideAdjustments[index])));
            if (!navigator.onLine) {
              const postId = crypto.randomUUID();
              const offlineMedia = buildOfflinePostAttachments({
                ownerId: user.id,
                postId,
                mediaFiles: publishMediaFiles,
                cover,
                coverSlideIndex,
                frameRatio,
                slideFrameRatios,
                focalPoints: slideFocalPoints,
                zooms: slideZooms,
              });
              const normalizedFraming = normalizeMediaFraming({ focalX, focalY, zoom });
              const typedTags = [...tagList, typeTag(contentType), ...(shareToAcademicHub ? ["nx-education-content"] : [])];
              const strictContentType = contentType === "collab" || tagList.some((tag) => tag.toLowerCase() === "collab")
                ? "collab"
                : contentType === "story" ? "story" : mediaClassification.contentType;
              const publicMediaUrls = offlineMedia.mediaPaths.map((path) =>
                supabase.storage.from("post-media").getPublicUrl(path).data.publicUrl,
              );
              const publicMediaUrl = publicMediaUrls.length > 1
                ? JSON.stringify(publicMediaUrls)
                : publicMediaUrls[0] ?? null;
              const thumbnailUrl = offlineMedia.thumbnailPath
                ? supabase.storage.from("post-media").getPublicUrl(offlineMedia.thumbnailPath).data.publicUrl
                : null;
              const row = {
                caption: caption.trim(),
                media_url: publicMediaUrl,
                media_type: mediaType ?? null,
                thumbnail_url: thumbnailUrl,
                media_storage_provider: "supabase",
                media_storage_key: offlineMedia.mediaPaths[0] ?? null,
                thumbnail_storage_provider: "supabase",
                thumbnail_storage_key: cover ? offlineMedia.thumbnailPath : null,
                content_type: strictContentType,
                aspect_ratio: mediaClassification.aspectRatio,
                framing_aspect_ratio: frameRatio,
                focal_x: normalizedFraming.focalX,
                focal_y: normalizedFraming.focalY,
                zoom: normalizedFraming.zoom,
                dominant_color: dominantColor,
                duration_seconds: mediaClassification.durationSeconds,
                audience,
                tags: typedTags,
                partnership_label_enabled: contentType !== "story" && partnershipLabelEnabled,
                product_tags: contentType !== "story" ? productTags.filter((item) => item.name.trim()).slice(0, 10) : [],
                channel_id: contentType !== "story" ? selectedChannelId || null : null,
                media_items: offlineMedia.mediaItems,
              };
              const previewUrl = media ?? URL.createObjectURL(mediaFiles[0]);
              createPost({
                caption: caption.trim(),
                image: previewUrl,
                mediaType,
                mediaPostId: postId,
                mediaStorageProvider: "supabase",
                mediaStorageKey: offlineMedia.mediaPaths[0],
                audience,
                filter,
                format,
                aspectRatio: mediaClassification.aspectRatio,
                frameRatio,
                focalX,
                focalY,
                zoom,
                dominantColor,
                thumbnailUrl: thumbnailUrl ?? undefined,
                kind: kindFor(contentType, !!mediaType?.startsWith("video/")),
                tags: typedTags,
              }, id || undefined, postId, { row, blobs: offlineMedia.blobs });
              setUploadProgress(null);
              setUploadStatus("");
              setNote("Post and media are safely queued on this device. They will upload and publish when you reconnect.");
              notify("Post queued offline", "Your media will upload before the post is published when your connection returns.");
              setSelectedCollaboratorIds([]);
              void nav({ to: "/" });
              return;
            }
            let mediaPath: string | null = null;
            let thumbnailUrl: string | null = null;
            let mediaStorageProvider: "supabase" | "r2" = "supabase";
            let mediaStorageKey: string | null = null;
            let thumbnailStorageProvider: "supabase" | "r2" = "supabase";
            let thumbnailStorageKey: string | null = null;
            const pendingR2Keys: string[] = [];
            const uploadedStorageKeys: string[] = [];
            let generatedPoster: Awaited<ReturnType<typeof createMediaPoster>> | null = null;
            if (cover || mediaFiles.length === 1 || mediaFiles[coverSlideIndex]) {
              try {
                const posterSource = cover
                  ? new File([cover], "selected-cover", { type: cover.type || "image/jpeg" })
                  : ((publishMediaFiles[coverSlideIndex] ?? publishMediaFiles[0]) as File);
                generatedPoster = await createMediaPoster(posterSource, 480);
                if (generatedPoster) setDominantColor(generatedPoster.dominantColor);
              } catch (posterError) {
                console.warn("Automatic poster generation skipped:", posterError);
              }
            }
            const posterBlob = generatedPoster?.blob ?? cover ?? null;
            const selectedCoverFile = publishMediaFiles[coverSlideIndex] ?? publishMediaFiles[0];
            if (selectedCoverFile?.type.startsWith("video/") && !posterBlob) {
              setUploadProgress(null);
              setUploadStatus("");
              setError("NEXORA couldn't create a thumbnail from this video. Try a different video or choose a cover image, then publish again.");
              return;
            }
            if (mediaFiles.length) {
              // Keep single-file photos and videos together with their generated poster in R2.
              // Multi-file posts and unsupported image formats retain the existing Supabase Storage path.
              // R2 credentials are not configured in the current production environment.
              // Keep creator publishing on the quota-tracked Supabase path until R2 is explicitly enabled.
              const r2Enabled = (import.meta.env as ImportMetaEnv & { VITE_R2_MEDIA_ENABLED?: string })
                .VITE_R2_MEDIA_ENABLED === "true";
              const useR2 = shouldUseR2ForCreatorPost({
                enabled: r2Enabled,
                mediaCount: mediaFiles.length,
                mediaType: mediaFiles[0]?.type ?? "",
                size: mediaFiles[0]?.size ?? 0,
              });
              const uploadedPaths: string[] = [];
              const uploadedR2MediaKeys: string[] = [];
              const totalUploadBytes = publishMediaFiles.reduce((total, file) => total + file.size, 0) +
                (mediaFiles.length === 1 || cover ? posterBlob?.size ?? 0 : 0);
              let completedUploadBytes = 0;
              setUploadStatus("Preparing upload...");

              for (const file of publishMediaFiles) {
                if (useR2) {
                  setUploadStatus("Uploading media...");
                  try {
                    const uploadFile = file instanceof File ? file : new File([file], "creator-media", { type: file.type || "application/octet-stream" });
                    const verified = await uploadR2MediaFile(
                      uploadFile,
                      (loaded) => setUploadProgress(Math.min(99, Math.round(((completedUploadBytes + loaded) / totalUploadBytes) * 100))),
                    );
                    pendingR2Keys.push(verified.key);
                    uploadedR2MediaKeys.push(verified.key);
                    completedUploadBytes += file.size;

                    mediaStorageProvider = "r2";

                    if (posterBlob) {
                      const posterType = posterBlob.type === "image/webp" ? "image/webp" : "image/jpeg";
                      const coverSigned = await createR2MediaUploadUrl({
                        data: { contentType: posterType, size: posterBlob.size, countsTowardDailyLimit: false },
                      });
                      pendingR2Keys.push(coverSigned.key);
                      setUploadStatus("Uploading media poster...");
                      await uploadFileWithProgress(
                        coverSigned.uploadUrl,
                        posterBlob,
                        coverSigned.uploadHeaders,
                        (loaded) => setUploadProgress(Math.min(99, Math.round(((completedUploadBytes + loaded) / totalUploadBytes) * 100))),
                      );
                      completedUploadBytes += posterBlob.size;
                      const coverVerified = await verifyR2MediaUpload({
                        data: { key: coverSigned.key, contentType: posterType, size: posterBlob.size, countsTowardDailyLimit: false },
                      });
                      if (!coverVerified.verified) throw new Error("Media poster could not be verified.");
                      thumbnailStorageProvider = "r2";
                      thumbnailStorageKey = coverVerified.key;
                    }
                    setUploadProgress(99);
                    setUploadStatus("Upload complete. Publishing your post...");
                  } catch (uploadFailure) {
                    console.error("R2 media upload failed:", uploadFailure);
                    if (pendingR2Keys.length) {
                      await cleanupR2MediaObjects({ data: { keys: pendingR2Keys } }).catch(() => undefined);
                    }
                    setUploadProgress(null);
                    setUploadStatus("");
                    setError(uploadFailure instanceof Error ? uploadFailure.message : "Video upload failed. Please try again.");
                    return;
                  }
                } else {
                  const extension = file.type.split(";")[0].split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin";
                  const storagePath = `${user.id}/posts/${crypto.randomUUID()}.${extension}`;
                  const { error: dailyReserveError } = await (supabase as any).rpc("reserve_daily_media_upload", {
                    p_object_key: storagePath, p_provider: "supabase",
                  });
                  if (dailyReserveError) {
                    setUploadProgress(null); setUploadStatus("");
                    setError(dailyReserveError.message || "Your daily media upload limit has been reached.");
                    return;
                  }
                  const { error: storageReserveError } = await (supabase as any).rpc("reserve_account_storage", {
                    p_provider: "supabase", p_bucket_id: "post-media", p_object_key: storagePath, p_bytes: file.size,
                  });
                  if (storageReserveError) {
                    await (supabase as any).rpc("release_daily_media_upload", { p_object_key: storagePath, p_provider: "supabase" });
                    setUploadProgress(null); setUploadStatus("");
                    setError(storageReserveError.message || "Your account storage limit has been reached.");
                    return;
                  }
                  const { data: signedUpload, error: signError } = await supabase.storage
                    .from("post-media")
                    .createSignedUploadUrl(storagePath, { upsert: false });
                  if (signError || !signedUpload?.signedUrl) {
                    await (supabase as any).rpc("release_account_storage_reservation", { p_provider: "supabase", p_bucket_id: "post-media", p_object_key: storagePath });
                    await (supabase as any).rpc("release_daily_media_upload", { p_object_key: storagePath, p_provider: "supabase" });
                    setUploadProgress(null);
                    setUploadStatus("");
                    setError("Could not prepare media upload. Please try again.");
                    return;
                  }
                  setUploadStatus("Uploading media...");
                  try {
                    await uploadFileWithProgress(
                      signedUpload.signedUrl,
                      file,
                      { "Content-Type": file.type },
                      (loaded) => setUploadProgress(Math.min(99, Math.round(((completedUploadBytes + loaded) / totalUploadBytes) * 100))),
                    );
                  } catch (uploadFailure) {
                    await (supabase as any).rpc("release_account_storage_reservation", { p_provider: "supabase", p_bucket_id: "post-media", p_object_key: storagePath });
                    await (supabase as any).rpc("release_daily_media_upload", { p_object_key: storagePath, p_provider: "supabase" });
                    setUploadProgress(null);
                    setUploadStatus("");
                    setError(uploadFailure instanceof Error ? uploadFailure.message : "Media upload failed. Please try again.");
                    return;
                  }
                  const { error: storageCommitError } = await (supabase as any).rpc("complete_account_storage_upload", {
                    p_provider: "supabase", p_bucket_id: "post-media", p_object_key: storagePath, p_actual_bytes: file.size,
                  });
                  if (storageCommitError) {
                    await supabase.storage.from("post-media").remove([storagePath]);
                    await (supabase as any).rpc("release_account_storage_reservation", { p_provider: "supabase", p_bucket_id: "post-media", p_object_key: storagePath });
                    await (supabase as any).rpc("release_daily_media_upload", { p_object_key: storagePath, p_provider: "supabase" });
                    setUploadProgress(null); setUploadStatus("");
                    setError(storageCommitError.message || "Could not update your account storage usage.");
                    return;
                  }
                  uploadedStorageKeys.push(storagePath);
                  const { error: dailyCommitError } = await (supabase as any).rpc("complete_daily_media_upload", {
                    p_object_key: storagePath, p_provider: "supabase",
                  });
                  if (dailyCommitError) {
                    await supabase.storage.from("post-media").remove([storagePath]);
                    await (supabase as any).rpc("release_account_storage_object", { p_provider: "supabase", p_bucket_id: "post-media", p_object_key: storagePath });
                    await (supabase as any).rpc("release_daily_media_upload", { p_object_key: storagePath, p_provider: "supabase" });
                    uploadedStorageKeys.pop();
                    setUploadProgress(null); setUploadStatus("");
                    setError(dailyCommitError.message || "Could not finalize your daily upload allowance.");
                    return;
                  }
                  completedUploadBytes += file.size;
                  const { data: publicData } = supabase.storage.from("post-media").getPublicUrl(storagePath);
                  uploadedPaths.push(publicData.publicUrl);
                  if (posterBlob && (mediaFiles.length === 1 || cover)) {
                    const posterExtension = posterBlob.type === "image/webp" ? "webp" : "jpg";
                    const coverPath = storagePath.replace(/\.[^./]+$/, "-poster." + posterExtension);
                    const { error: posterReserveError } = await (supabase as any).rpc("reserve_account_storage", {
                      p_provider: "supabase", p_bucket_id: "post-media", p_object_key: coverPath, p_bytes: posterBlob.size,
                    });
                    if (posterReserveError) {
                      setUploadProgress(null); setUploadStatus("");
                      setError(posterReserveError.message || "Not enough account storage for the video cover.");
                      return;
                    }
                    const { data: signedCover, error: signCoverError } = await supabase.storage
                      .from("post-media")
                      .createSignedUploadUrl(coverPath, { upsert: false });
                    if (signCoverError || !signedCover?.signedUrl) {
                      await (supabase as any).rpc("release_account_storage_reservation", { p_provider: "supabase", p_bucket_id: "post-media", p_object_key: coverPath });
                      setUploadProgress(null);
                      setUploadStatus("");
                      setError("Could not prepare video cover upload. Please try again.");
                      return;
                    }
                    setUploadStatus("Uploading video cover...");
                    try {
                      await uploadFileWithProgress(
                        signedCover.signedUrl,
                        posterBlob,
                        { "Content-Type": posterBlob.type === "image/webp" ? "image/webp" : "image/jpeg" },
                        (loaded) => setUploadProgress(Math.min(99, Math.round(((completedUploadBytes + loaded) / totalUploadBytes) * 100))),
                      );
                    } catch (coverFailure) {
                      await (supabase as any).rpc("release_account_storage_reservation", { p_provider: "supabase", p_bucket_id: "post-media", p_object_key: coverPath });
                      setUploadProgress(null);
                      setUploadStatus("");
                      setError(coverFailure instanceof Error ? coverFailure.message : "Video cover upload failed. Please try again.");
                      return;
                    }
                    const { error: posterCommitError } = await (supabase as any).rpc("complete_account_storage_upload", {
                      p_provider: "supabase", p_bucket_id: "post-media", p_object_key: coverPath, p_actual_bytes: posterBlob.size,
                    });
                    if (posterCommitError) {
                      await supabase.storage.from("post-media").remove([coverPath]);
                      await (supabase as any).rpc("release_account_storage_reservation", { p_provider: "supabase", p_bucket_id: "post-media", p_object_key: coverPath });
                      setUploadProgress(null); setUploadStatus("");
                      setError(posterCommitError.message || "Could not update storage usage for the video cover.");
                      return;
                    }
                    uploadedStorageKeys.push(coverPath);
                    completedUploadBytes += posterBlob.size;
                    thumbnailStorageProvider = "supabase";
                    thumbnailStorageKey = coverPath;
                    thumbnailUrl = supabase.storage.from("post-media").getPublicUrl(coverPath).data.publicUrl;
                  }
                }
              }
              if (useR2) {
                mediaPath = uploadedR2MediaKeys.length > 1 ? JSON.stringify(uploadedR2MediaKeys) : uploadedR2MediaKeys[0];
                mediaStorageKey = uploadedR2MediaKeys[0] ?? null;
              } else {
                mediaPath = uploadedPaths.length > 1 ? JSON.stringify(uploadedPaths) : uploadedPaths[0];
              }
              if (!thumbnailUrl && mediaFiles[coverSlideIndex]?.type.startsWith("image/") && uploadedPaths[coverSlideIndex]) { thumbnailUrl = uploadedPaths[coverSlideIndex]; thumbnailStorageProvider = "supabase"; thumbnailStorageKey = null; }
              setUploadProgress(99);
              setUploadStatus("Upload complete. Publishing your post...");
            }
                        setUploadProgress(99);
            setUploadStatus("Saving your post...");
            const typedTags = [...tagList, typeTag(contentType), ...(shareToAcademicHub ? ["nx-education-content"] : [])];
            const strictContentType = contentType === "collab" || tagList.some((tag) => tag.toLowerCase() === "collab")
              ? "collab"
              : contentType === "story" ? "story" : mediaClassification.contentType;
            const { data: savedPost, error: publishError } = await (supabase as any)
              .from("user_media_posts")
              .insert({
                user_id: user.id,
                caption: caption.trim(),
                media_url: mediaPath,
                media_type: mediaType ?? null,
                thumbnail_url: thumbnailUrl,
                media_storage_provider: mediaStorageProvider,
                media_storage_key: mediaStorageKey,
                thumbnail_storage_provider: thumbnailStorageProvider,
                thumbnail_storage_key: thumbnailStorageKey,
                content_type: strictContentType,
                aspect_ratio: mediaClassification.aspectRatio,
                framing_aspect_ratio: frameRatio,
                focal_x: normalizeMediaFraming({ focalX, focalY, zoom }).focalX,
                focal_y: normalizeMediaFraming({ focalX, focalY, zoom }).focalY,
                zoom: normalizeMediaFraming({ focalX, focalY, zoom }).zoom,
                dominant_color: generatedPoster?.dominantColor ?? dominantColor,
                duration_seconds: mediaClassification.durationSeconds,
                audience,
                tags: typedTags,
                partnership_label_enabled: contentType !== "story" && partnershipLabelEnabled,
                product_tags: contentType !== "story" ? productTags.filter((item) => item.name.trim()).slice(0, 10) : [],
                channel_id: contentType !== "story" ? selectedChannelId || null : null,
                media_items: publishMediaFiles.map((file, index) => {
                  let storagePath: string | null = null;
                  if (typeof mediaPath === "string") {
                    if (mediaPath.startsWith("[")) { try { storagePath = (JSON.parse(mediaPath) as string[])[index] ?? null; } catch { storagePath = null; } }
                    else storagePath = mediaPath;
                  }
                  return { position: index, media_type: file.type, filter, filter_intensity: filterIntensity, frame_ratio: slideFrameRatios[index] ?? frameRatio, focal_x: slideFocalPoints[index]?.x ?? 50, focal_y: slideFocalPoints[index]?.y ?? 50, zoom: slideZooms[index] ?? 1, adjustments: slideAdjustments[index] ?? null, is_cover: index === coverSlideIndex, storage_provider: mediaStorageProvider, storage_path: storagePath };
                }),
              })
              .select("id")
              .single();

            if (publishError || !savedPost?.id) {
              setUploadProgress(null);
              setUploadStatus("");
              if (pendingR2Keys.length) {
                await cleanupR2MediaObjects({ data: { keys: pendingR2Keys } }).catch((cleanupError) =>
                  console.error("Could not clean up unlinked R2 media:", cleanupError),
                );
              }
              if (uploadedStorageKeys.length) {
                await supabase.storage.from("post-media").remove(uploadedStorageKeys).catch(() => undefined);
                await Promise.all(uploadedStorageKeys.map((objectKey) =>
                  (supabase as any).rpc("release_account_storage_object", { p_provider: "supabase", p_bucket_id: "post-media", p_object_key: objectKey })
                ));
              }
              console.error("Post publishing failed:", publishError);
              setError(
  publishError?.message ?? "Post was not saved: no post ID returned.",
);
              return;
            }

            savedPostId = savedPost.id;
            let channelAnnouncementSent = true;
            if (selectedChannelId && contentType !== "story" && availableChannels.some((item) => item.id === selectedChannelId)) {
              const channelBody = caption.trim() ? caption.trim().slice(0, 3800) : "A new post was shared to this channel.";
              const { error: channelPostError } = await (supabase as any).from("channel_messages").insert({ channel_id: selectedChannelId, sender_id: user.id, post_id: savedPost.id, body: channelBody, message_type: "update" });
              if (channelPostError) {
                channelAnnouncementSent = false;
                console.error("Post published, but channel announcement failed:", channelPostError);
              }
            }
            setUploadProgress(99);
            setUploadStatus("Finalizing your post...");
            const key = id || crypto.randomUUID();
            let displayMediaUrl = mediaStorageProvider === "r2" ? media : mediaPath ?? undefined;
            let displayThumbnailUrl = thumbnailUrl ?? undefined;
            if (mediaStorageProvider === "r2") {
              try {
                const [freshMediaUrl, freshThumbnailUrl] = await Promise.all([
                  getFreshR2MediaPlaybackUrl(savedPost.id, "media"),
                  thumbnailStorageProvider === "r2"
                    ? getFreshR2MediaPlaybackUrl(savedPost.id, "thumbnail")
                    : Promise.resolve(undefined),
                ]);
                displayMediaUrl = freshMediaUrl ?? displayMediaUrl;
                displayThumbnailUrl = freshThumbnailUrl ?? displayThumbnailUrl;
              } catch (playbackError) {
                console.warn("Fresh R2 playback URLs could not be prepared:", playbackError);
              }
            }

            let collabInvitesSent = true;
            if (selectedCollaboratorIds.length > 0) {
              const inviteRows = selectedCollaboratorIds.map((collaboratorId) => ({
                post_id: savedPost.id,
                collaborator_id: collaboratorId,
                invited_by: user.id,
                status: "pending",
              }));
              const { error: inviteError } = await (supabase as any)
                .from("user_media_post_collaborators")
                .insert(inviteRows);
              if (inviteError) {
                collabInvitesSent = false;
                console.error("Post published but collaborator invitations failed:", inviteError);
              }
            }

            createPost(
              {
                caption: caption.trim(),
                image: displayMediaUrl,
                mediaType,
                mediaPostId: savedPost.id,
                mediaStorageProvider,
                audience,
                filter,
                format,
                aspectRatio: mediaClassification.aspectRatio,
                frameRatio,
                focalX,
                focalY,
                zoom,
                dominantColor: generatedPoster?.dominantColor ?? dominantColor,
                thumbnailUrl: displayThumbnailUrl,
                kind: kindFor(contentType, !!mediaType?.startsWith("video/")),
                tags: typedTags,
              },
              key,
              savedPost.id,
            );

            const { data: refreshedUsage } = await (supabase as any).rpc("get_my_account_storage_usage");
            if (refreshedUsage) setStorageUsage(refreshedUsage as { used_bytes: number; reserved_bytes: number; quota_bytes: number; available_bytes: number });
            setUploadProgress(100);
            setUploadStatus("Published successfully!");
            notify("Post published", !channelAnnouncementSent ? "Your post is live, but the channel announcement could not be sent. Check channel permissions and try again." : collabInvitesSent ? "Your post is saved to your account." : "Your post is published, but collaborator invitations could not be sent. You can try again from the post options.");
            setSelectedCollaboratorIds([]);
            setPartnershipLabelEnabled(false);
            if (boostAfterPublish && audience === "public" && contentType !== "story") {
              setBoostAfterPublish(false);
              window.location.assign("/promote-content?post_id=" + encodeURIComponent(savedPost.id));
            } else {
              setBoostAfterPublish(false);
              void nav({ to: "/" });
            }
            } catch (publishFailure) {
              console.error("Creator publish pipeline failed:", publishFailure);
              setUploadProgress(null);
              setUploadStatus("");
              if (savedPostId) {
                notify("Post published", "Your post was saved, but the final confirmation step failed. Check your profile before trying again.");
                void nav({ to: "/" });
              } else {
                setError(publishFailure instanceof Error ? publishFailure.message : "Publishing failed unexpectedly. Please check your connection and try again.");
              }
            } finally {
              publishInFlightRef.current = false;
            }
          }}
        >
          <details className="rounded-xl border bg-card p-3">
            <summary className="cursor-pointer text-sm font-semibold">Before you publish · quick checklist</summary>
            <ul className="mt-3 grid grid-cols-1 gap-2 text-xs text-muted-foreground sm:grid-cols-2">
              <li>✓ Start with a clear opening hook.</li>
              <li>✓ Write a useful, easy-to-read caption.</li>
              <li>✓ Add relevant tags for discovery.</li>
              <li>✓ Preview the crop, framing and audio.</li>
            </ul>
          </details>
          <label className="block space-y-2 text-sm font-semibold">
            Caption
            <CaptionField
              value={caption}
              onChange={setCaption}
              rows={5}
              className="w-full rounded-xl border bg-card p-3"
              placeholder="What’s the scene?"
            />
          </label>
          <label className="block space-y-2 text-sm">
            Tags
            <input
              aria-label="Tags"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              className="w-full rounded-lg border bg-card px-3 py-2"
            />
          </label>
          {(contentType === "post" || contentType === "reel") && user?.id && audience === "public" && (
            <CollabInvitePicker userId={user.id} selectedIds={selectedCollaboratorIds} onChange={(ids) => setSelectedCollaboratorIds(ids.slice(0, userPlan === "free" ? 1 : userPlan === "pro" ? 5 : Number.POSITIVE_INFINITY))} maxSelected={userPlan === "free" ? 1 : userPlan === "pro" ? 5 : Number.POSITIVE_INFINITY} />
          )}
          {(contentType === "post" || contentType === "reel") && audience === "private" && (
            <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">Set the audience to Public to invite collaborators.</p>
          )}
          <label className="flex items-start gap-3 rounded-xl border bg-card p-3 text-sm">
            <input
              type="checkbox"
              checked={shareToAcademicHub}
              onChange={(e) => setShareToAcademicHub(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-primary"
            />
            <span className="space-y-1">
              <span className="block font-semibold">Share to Academic Hub</span>
              <span className="block text-xs text-muted-foreground">Show this public post in Academic Hub as well as on your main profile. Views and engagement stay on the same post.</span>
            </span>
          </label>
          <label className="block space-y-2 text-sm">
            Audience
            <select
              aria-label="Audience"
              value={audience}
              onChange={(e) => { const nextAudience = e.target.value === "private" ? "private" : "public"; setAudience(nextAudience); if (nextAudience === "private") setSelectedCollaboratorIds([]); }}
              className="w-full rounded-lg border bg-card p-2"
            >
              <option value="public">Public</option>
              <option value="private">Only me</option>
            </select>
          </label>
          {uploadProgress !== null && <CreatorPublishProgress progress={uploadProgress} status={uploadStatus || "Publishing content..."} />}
          <Button ref={publishSubmitButtonRef} type="submit" className="w-full bg-brand" disabled={(!caption.trim() && contentType !== "story") || queued || uploadProgress !== null}>
            {queued ? "Already queued" : user ? "Publish" : "Sign in to publish"}
          </Button>
          <Button
            ref={saveDraftButtonRef}
            type="button"
            variant="outline"
            className="w-full"
            disabled={(!caption.trim() && !media) || queued || savingDraft}
            onClick={async () => {
              if (!user?.id) {
                notify("Sign in required", "Sign in to save drafts privately on this device and sync them to your account.");
                void nav({ to: "/auth" });
                return;
              }
              const key = id || crypto.randomUUID();
              try {
                await saveLocalCreatorDraft({
                  id: key, ownerId: user.id, caption: caption.trim(), tags: tagList,
                  audience, filter, format, mediaType, contentType, mediaFiles, updatedAt: Date.now(),
                });
              } catch (cacheError) {
                console.warn("Local draft cache unavailable; attempting cloud save:", cacheError);
              }
              if (!navigator.onLine) {
                const existing = drafts.find((item) => item.id === key);
                const offlineAttachments = buildOfflineCreatorDraftAttachments({
                  ownerId: user.id,
                  draftId: key,
                  mediaFiles,
                  cover,
                });
                setId(key);
                saveDraft({
                  ...draft(key),
                  mediaPaths: offlineAttachments.mediaPaths.length ? offlineAttachments.mediaPaths : existing?.mediaPaths,
                  contentType,
                  mediaComposition: {
                    ...draft(key).mediaComposition,
                    coverPath: offlineAttachments.coverPath ?? existing?.mediaComposition?.coverPath ?? null,
                  },
                }, { blobs: offlineAttachments.blobs });
                setNote("Draft and media saved on this device. They will upload to your account when you reconnect.");
                return;
              }
              const existing = drafts.find((item) => item.id === key);
              let mediaPaths = media ? existing?.mediaPaths ?? [] : [];
              const uploadedPaths: string[] = [];
              let uploadedCoverPath: string | null = null;
              setSavingDraft(true);
              setError("");
              try {
                for (const file of mediaFiles) {
                  const extension = file.type.split(";")[0].split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin";
                  const uploadedPath = `${user.id}/${key}/${crypto.randomUUID()}.${extension}`;
                  const { error: uploadError } = await supabase.storage
                    .from("creator-drafts")
                    .upload(uploadedPath, file, { contentType: file.type, upsert: false });
                  if (uploadError) throw uploadError;
                  uploadedPaths.push(uploadedPath);
                }
                if (uploadedPaths.length) mediaPaths = uploadedPaths;
                if (cover) { const extension = cover.type.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "jpg"; uploadedCoverPath = user.id + "/" + key + "/cover-" + crypto.randomUUID() + "." + extension; const { error: coverUploadError } = await supabase.storage.from("creator-drafts").upload(uploadedCoverPath, cover, { contentType: cover.type || "image/jpeg", upsert: false }); if (coverUploadError) throw coverUploadError; }
                const draftData = {
                  id: key,
                  user_id: user.id,
                  caption: caption.trim(),
                  media_paths: mediaPaths,
                  media_type: mediaType ?? null,
                  content_type: contentType,
                  tags: tagList,
                  audience,
                  filter,
                  format,
                  media_composition: { version: 1, coverSlideIndex, slideFrameRatios, focalPoints: slideFocalPoints, zooms: slideZooms, coverPath: uploadedCoverPath },
                  updated_at: new Date().toISOString(),
                };
                const { error: saveError } = await (supabase as any)
                  .from("creator_drafts")
                  .upsert(draftData, { onConflict: "id" });
                if (saveError) throw saveError;
                if (existing?.mediaComposition?.coverPath && existing.mediaComposition.coverPath !== uploadedCoverPath) await supabase.storage.from("creator-drafts").remove([existing.mediaComposition.coverPath]);
                const oldPaths = (existing?.mediaPaths ?? []).filter((path) => !mediaPaths.includes(path));
                if (oldPaths.length) {
                  await supabase.storage.from("creator-drafts").remove(oldPaths);
                }
                setId(key);
                saveDraft({ ...draft(key), mediaPaths, contentType, mediaComposition: { ...draft(key).mediaComposition, coverPath: uploadedCoverPath } });
                setNote("Draft saved securely to your account and cached on this device.");
              } catch (saveError) {
                if (uploadedPaths.length) {
                  await supabase.storage.from("creator-drafts").remove(uploadedPaths);
                }
                console.error("Draft save failed:", saveError);
                setError("Draft could not be saved. Please check your connection and try again.");
              } finally {
                setSavingDraft(false);
              }
            }}
          >
            <Save />
            {savingDraft ? "Saving…" : "Save draft"}
          </Button>
          <p className="text-xs text-muted-foreground">
Draft captions, media, tags and audience are saved privately to your account.
          </p>
        </form>
      </div>
      <section>
        <h2 className="mb-3 text-lg font-semibold">Drafts · {drafts.length}</h2>
        {!drafts.length && <p className="text-sm text-muted-foreground">No drafts yet.</p>}
        {drafts.map((d) => {
          const pending = relay.some(
            (r) => r.kind === "post" && (r.payload as { draftId?: string }).draftId === d.id,
          );
          return (
            <div key={d.id} className="flex items-center gap-3 border-b py-3">
              <Button
                variant="ghost"
                className="h-auto min-w-0 flex-1 justify-start whitespace-normal text-left"
                onClick={async () => {
                  setId(d.id);
                  setCaption(d.caption);
                  setTags(d.tags.join(", "));
                  setMedia(undefined);
                  setOriginalMedia(undefined);
                  setMediaFiles([]);
                  setMediaType(d.mediaType);
                  setContentType((d.contentType as ContentType) || "post");
                  setAudience(d.audience);
                  setFilter(d.filter || "original");
                  setFormat(d.format || "landscape");
                  setError("");
                  if (d.mediaPaths?.length) {
                    const downloads = await Promise.all(
                      d.mediaPaths.map((path) => supabase.storage.from("creator-drafts").download(path)),
                    );
                    if (downloads.some(({ data, error }) => error || !data)) {
                      setError("Some media in this draft could not be restored. Please try again.");
                      return;
                    }
                    const files = downloads.map(({ data }) => data as Blob);
                    const urls = files.map((file) => URL.createObjectURL(file));
                    setMedia(urls[0]);
                    setOriginalMedia(urls[0]);
                    setMediaFiles(files);
                  }
                }}
              >
                {d.caption || "Untitled draft"}
                {pending && " · Queued locally"}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Delete draft"
                disabled={pending}
                onClick={async () => {
                  const { error: deleteError } = await (supabase as any)
                    .from("creator_drafts")
                    .delete()
                    .eq("id", d.id);
                  if (deleteError) {
                    setError("Draft could not be deleted. Please try again.");
                    return;
                  }
                  if (d.mediaPaths?.length) {
                    await supabase.storage.from("creator-drafts").remove(d.mediaPaths);
                  }
                  removeDraft(d.id);
                  if (id === d.id) reset();
                }}
              >
                <Trash2 />
              </Button>
            </div>
          );
        })}
      </section>
    </div>
      </div>
    </>
  );
    }
