import { CreatorPublishProgress } from "./CreatorPublishProgress";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type TouchEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Camera, ImagePlus, Plus, Sparkles, Upload, Radio, Layers, WandSparkles, Megaphone, Film, Video, Image as ImageIcon, ArrowLeft, ArrowRight, Save, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StudioCapture } from "@/components/nexora/StudioCapture";
import type { MediaFrameRatio } from "@/lib/media-framing";
import type { ContentType } from "@/lib/post-types";
import { CaptionField } from "@/components/nexora/CaptionExperience";
import { CollabInvitePicker } from "@/components/nexora/CollabInvitePicker";
import { useCreatorPreviewSettings } from "@/lib/creator-preview-settings";
import { saveChronoHandoff, consumeChronoReturn } from "@/components/nexora/chrono/ChronoCreatorBridge";
import { saveChronoAsset, loadChronoAsset } from "@/lib/chrono-project-store";

type Step = "launch" | "lens" | "publish";
type DraftItem = { id: string; caption: string };
type Props = {
  userPlan: "free" | "pro" | "studio";
  media?: string; mediaType?: string; mediaFiles?: Blob[]; selectedMediaCount: number;
  frameRatio: MediaFrameRatio; onFrameRatioChange: (value: MediaFrameRatio) => void;
  filter: string; onFilterChange: (value: string) => void;
  filterIntensity: number; onFilterIntensityChange: (value: number) => void;
  previewFilter: string; contentType: ContentType; onContentTypeChange: (value: ContentType) => void;
  userId?: string; draftId?: string; cover?: Blob | null; onCoverChange: (cover: Blob | null) => void; activeMediaIndex?: number; onReplaceMediaFile?: (index: number, file: File) => void; selectedCollaboratorIds: string[]; onCollaboratorsChange: (ids: string[]) => void;
  drafts: DraftItem[]; onRestoreDraft: (id: string) => void; onRemoveDraft?: (id: string) => void;
  onCapture: (url: string, type: string) => void; onCaptureError: (message: string) => void;
  onUploadFiles: (files: File[]) => void; onAppendFiles: (files: File[]) => void; accept: string;
  onNewComposition: () => void; onRemoveMedia: () => void;
  caption: string; onCaptionChange: (value: string) => void;
  tags: string; onTagsChange: (value: string) => void;
  audience: "public" | "private"; onAudienceChange: (value: "public" | "private") => void;
  shareToAcademicHub: boolean; onShareToAcademicHubChange: (value: boolean) => void;
  uploadLimits: string; error: string; note: string;
  uploadProgress: number | null; uploadStatus: string;
  publishDisabled: boolean; saveDraftDisabled: boolean;
  onPublish: () => void; onSaveDraft: () => void; onCancel: () => void;
  advancedEditor?: ReactNode;
  onExtractReel?: () => void;
  slideFrameRatios?: MediaFrameRatio[];
  slideFocalPoints?: Array<{ x: number; y: number }>;
  slideZooms?: number[];
};

const FRAME_OPTIONS: { value: MediaFrameRatio; label: string }[] = [
  { value: "original", label: "Original" }, { value: "1:1", label: "Square" }, { value: "4:5", label: "Portrait" }, { value: "16:9", label: "Landscape" },
];

const PLAN_CAPABILITIES = {
  free: { collaborators: 1, hotspots: 1, hashtags: 5, schedule: false, geoFence: false, filterCommit: false, audioBalance: false, multiStem: false, branching: false, label: "FREE" },
  pro: { collaborators: 5, hotspots: 5, hashtags: 15, schedule: true, geoFence: true, filterCommit: true, audioBalance: true, multiStem: false, branching: false, label: "PRO" },
  studio: { collaborators: Number.POSITIVE_INFINITY, hotspots: Number.POSITIVE_INFINITY, hashtags: 30, schedule: true, geoFence: true, filterCommit: true, audioBalance: true, multiStem: true, branching: true, label: "STUDIO" },
} as const;

const TILE_META = [
  { label: "Reel", icon: Film, type: "reel" as ContentType, hint: "9:16", tier: "free" },
  { label: "Video", icon: Video, type: "video" as ContentType, hint: "16:9", tier: "free" },
  { label: "Post", icon: ImageIcon, type: "post" as ContentType, hint: "Lens", tier: "free" },
  { label: "Story", icon: Sparkles, type: "story" as ContentType, hint: "24h", tier: "free" },
  { label: "Live", icon: Radio, type: "live" as ContentType, hint: "On air", tier: "free" },
  { label: "Edits", icon: WandSparkles, type: "reel" as ContentType, hint: "Remix", tier: "pro" },
  { label: "Channel", icon: Layers, type: "video" as ContentType, hint: "Premiere", tier: "studio" },
  { label: "Ad", icon: Megaphone, type: "ad" as ContentType, hint: "Campaign", tier: "studio" },
];

export default function CreatorStudioMobileFlow(props: Props) {
  const [step, setStep] = useState<Step>("launch");
  const [tab, setTab] = useState<"filters" | "audio" | "studio">("filters");
  const [cameraRequest, setCameraRequest] = useState(0);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [hotspots, setHotspots] = useState<Array<{ x: number; y: number }>>([]);
  const [ghostIntensity, setGhostIntensity] = useState(props.filterIntensity);
  const [ghostVoice, setGhostVoice] = useState(80);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [activeDiagnostic, setActiveDiagnostic] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState("");
  const [intakeNotice, setIntakeNotice] = useState("");
  const [previewMediaUrls, setPreviewMediaUrls] = useState<string[]>([]);
  const [activeReviewSlide, setActiveReviewSlide] = useState(0);
  const [reviewSurface, setReviewSurface] = useState<"deck" | "feed" | "reel">("deck");
  const [originalAspectRatio, setOriginalAspectRatio] = useState<number | null>(null);
  const reviewScrollerRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const pinchStart = useRef<{ distance: number; zoom: number } | null>(null);
  const navigate = useNavigate();
  const previewSettings = useCreatorPreviewSettings();
  const isPro = props.userPlan === "pro" || props.userPlan === "studio";
  const isStudio = props.userPlan === "studio";
  useEffect(() => {
    if (!props.userId) return;
    const returned = consumeChronoReturn();
    if (!returned) return;
    const mediaBlob = returned.clip.assetId
      ? loadChronoAsset(props.userId, returned.clip.assetId)
      : fetch(returned.clip.src).then((response) => {
          if (!response.ok) throw new Error("The edited Chrono media could not be downloaded.");
          return response.blob();
        });
    void mediaBlob
      .then((blob) => {
        if (!blob) throw new Error("The edited Chrono media is no longer available on this device.");
        const extension = blob.type.startsWith("video/") ? ".webm" : blob.type.startsWith("audio/") ? ".mp3" : ".jpg";
        if (returned.slot === "cover") {
          props.onCoverChange(blob);
        } else {
          const file = new File([blob], "nexora-chrono-edited" + extension, { type: blob.type || "application/octet-stream" });
          if (typeof returned.mediaIndex === "number" && props.onReplaceMediaFile) {
            props.onReplaceMediaFile(returned.mediaIndex, file);
          } else props.onAppendFiles([file]);
        }
        props.onRemoveDraft?.(returned.draftId);
      })
      .catch((error) => props.onCaptureError(error instanceof Error ? error.message : "Could not return edited media."));
  }, [props.userId, props.onAppendFiles, props.onCaptureError, props.onCoverChange, props.onReplaceMediaFile, props.onRemoveDraft]);

  const openChrono = async (slot: "cover" | "track" = "track") => {
    if (!props.userId || (slot === "cover" ? !props.cover : !props.media)) {
      setIntakeNotice("Select media and sign in before opening Chrono Editor.");
      return;
    }
    try {
      const mediaIndex = props.activeMediaIndex ?? 0;
      const file = slot === "cover" ? props.cover : props.mediaFiles?.[mediaIndex];
      const assetId = file ? crypto.randomUUID() : undefined;
      if (file && assetId) await saveChronoAsset(props.userId, assetId, file);
      saveChronoHandoff(
        props.draftId || props.drafts[0]?.id || crypto.randomUUID(),
        slot,
        {
          id: crypto.randomUUID(),
          assetId,
          type: slot === "cover" || props.mediaType?.startsWith("image/") ? "image" : "video",
          src: assetId ? "asset://" + assetId : props.media ?? "",
          aspectRatio: slot === "cover" ? "9:16" : props.frameRatio,
          trim: { start: 0, end: 5 },
          filter: props.filter,
          duration: 5,
          start: 0,
        },
        slot === "track" ? mediaIndex : undefined,
      );
      void navigate({ to: "/chrono" });
    } catch (error) {
      setIntakeNotice(error instanceof Error ? error.message : "Could not open Chrono Editor.");
    }
  };
  const hotspotLimit = isStudio ? Number.POSITIVE_INFINITY : isPro ? 5 : 1;
  const collaboratorLimit = PLAN_CAPABILITIES[props.userPlan].collaborators;
  const planCaps = PLAN_CAPABILITIES[props.userPlan];
  const intakeFiles = props.mediaFiles ?? [];
  const intakeImageCount = intakeFiles.filter((file) => file.type.startsWith("image/")).length;
  const intakeVideoCount = intakeFiles.filter((file) => file.type.startsWith("video/")).length;
  const deckLimit = props.userPlan === "studio" ? 30 : props.userPlan === "pro" ? 15 : 6;
  const hasHybridDeck = props.selectedMediaCount > 1;
  const hasChronoSuite = intakeVideoCount > 1;

  useEffect(() => { setPreviewZoom(1); pinchStart.current = null; }, [props.media]);
  useEffect(() => {
    const urls = (props.mediaFiles ?? []).map((file) => URL.createObjectURL(file));
    setPreviewMediaUrls(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [props.mediaFiles]);
  useEffect(() => { setGhostIntensity(props.filterIntensity); }, [props.filterIntensity]);
  useEffect(() => { setRightsConfirmed(false); }, [props.media, props.caption]);
  const isDraftSavedNote = /draft saved|saved securely/i.test(props.note);
  useEffect(() => {
    if (!isDraftSavedNote) return;
    setSaveNotice(props.note);
    const timeout = window.setTimeout(() => setSaveNotice(""), 3200);
    return () => window.clearTimeout(timeout);
  }, [props.note, isDraftSavedNote]);

  const distance = (touches: ArrayLike<{ clientX: number; clientY: number }>) =>
    Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
  const onTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    if (event.touches.length === 2) pinchStart.current = { distance: distance(event.touches), zoom: previewZoom };
  };
  const onTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 2 || !pinchStart.current) return;
    event.preventDefault();
    setPreviewZoom(Math.min(3, Math.max(.5, pinchStart.current.zoom * distance(event.touches) / pinchStart.current.distance)));
  };
  const goNext = () => {
    if (step === "launch") {
      // Surface the composition tools immediately when a multi-item selection
      // is ready, instead of hiding the carousel editor behind another tab.
      if (props.selectedMediaCount < 1) return;
      if (props.advancedEditor) setTab("studio");
      setStep("lens");
    } else if (step === "lens") setStep("publish");
    else props.onPublish();
  };
  const goBack = () => {
    if (step === "publish") setStep("lens");
    else if (step === "lens") setStep("launch");
    else props.onCancel();
  };
  const chooseFormat = (type: ContentType) => {
    props.onContentTypeChange(type);
    if (type === "live") void navigate({ to: "/live" });
    // Keep creators in Media selection while they choose a format and add media.
    // The forward action is the only path into Media editor, and it is disabled
    // until a valid media item has been selected.
  };
  const pinHotspot = (event: MouseEvent<HTMLDivElement>) => {
    if (hotspots.length >= hotspotLimit) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setHotspots((current) => [...current, { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height }]);
  };
  const updateCollaborators = (ids: string[]) => {
    if (ids.length > collaboratorLimit) return;
    props.onCollaboratorsChange(ids);
  };
  const tagCount = props.tags.split(",").map((tag) => tag.trim().replace(/^#/, "")).filter(Boolean).length;
  const hookScore = Math.min(100, (props.caption.trim().length >= 40 ? 42 : props.caption.trim().length >= 20 ? 32 : props.caption.trim().length >= 10 ? 22 : 8) + (props.caption.includes("?") || props.caption.includes("!") ? 14 : 0) + Math.min(tagCount, 5) * 6 + (props.media ? 14 : 0));
  const suggestedTags = ["creators", "nexora", "kenya", "discover", "reels"];
  const updateTagsWithinLimit = (value: string) => {
    const count = value.split(",").map((tag) => tag.trim().replace(/^#/, "")).filter(Boolean).length;
    if (count <= planCaps.hashtags) props.onTagsChange(value);
  };
  const ghostPreviewFilter =
    props.filter === "original" ? "none" :
    props.filter === "vivid" ? `saturate(${0.5 + ghostIntensity / 100 * 1.5})` :
    props.filter === "mono" ? `grayscale(${ghostIntensity / 100})` :
    props.filter === "cinema" ? `contrast(${0.9 + ghostIntensity / 100 * 0.4}) saturate(${0.8 + ghostIntensity / 100 * 0.4})` :
    `brightness(${0.9 + ghostIntensity / 100 * 0.15}) saturate(${0.85 + ghostIntensity / 100 * 0.3})`;
  const stageTitle = step === "launch" ? "Select media" : step === "lens" ? "Edit media" : "Review & publish";
  const coverFrameRatio = props.slideFrameRatios?.[activeReviewSlide] ?? props.frameRatio;
  const deckAspectRatio = coverFrameRatio === "original"
    ? (originalAspectRatio ? `${originalAspectRatio} / 1` : (props.contentType === "reel" || props.contentType === "story" ? "9 / 16" : props.contentType === "video" ? "16 / 9" : "4 / 5"))
    : coverFrameRatio.replace(":", " / ");
  const previewAspectRatio = reviewSurface === "feed" ? "4 / 5" : reviewSurface === "reel" ? "9 / 16" : deckAspectRatio;
  const previewRatioValue = reviewSurface === "feed" ? 4 / 5 : reviewSurface === "reel" ? 9 / 16 : coverFrameRatio === "original" ? (originalAspectRatio ?? (props.contentType === "reel" || props.contentType === "story" ? 9 / 16 : props.contentType === "video" ? 16 / 9 : 4 / 5)) : Number(coverFrameRatio.split(":")[0]) / Number(coverFrameRatio.split(":")[1]);
  useEffect(() => {
    const node = reviewScrollerRef.current;
    if (node && node.clientWidth) node.scrollTo({ left: activeReviewSlide * node.clientWidth, behavior: "smooth" });
  }, [activeReviewSlide, previewAspectRatio]);
  const reviewSlides = previewMediaUrls.length ? previewMediaUrls : props.media ? [props.media] : [];
  const reviewSlideFiles = props.mediaFiles ?? [];
  const updateReviewSlide = (index: number) => {
    setActiveReviewSlide(index);
    const node = reviewScrollerRef.current;
    if (node && typeof node.scrollTo === "function") node.scrollTo({ left: index * node.clientWidth, behavior: "smooth" });
    else if (node) node.scrollLeft = index * node.clientWidth;
  };
  const syncReviewSlide = () => {
    const node = reviewScrollerRef.current;
    if (!node) return;
    setActiveReviewSlide(Math.max(0, Math.min(reviewSlides.length - 1, Math.round(node.scrollLeft / Math.max(1, node.clientWidth)))));
  };

  return (
    <div className="nx-forge fixed inset-0 z-50 flex h-[100dvh] flex-col overflow-hidden text-white lg:hidden" data-testid="creator-forge-fullscreen">
      <style>{`
        .nx-forge{--nx-bg:#060711;--nx-panel:#0c1022;--nx-line:rgba(148,175,255,.2);--nx-cyan:#22d3ee;--nx-vio:#8b5cf6;--nx-pink:#ec4899;--nx-mut:#9aa5c4;background:radial-gradient(circle at 85% 0%,rgba(34,211,238,.16),transparent 45%),radial-gradient(circle at 15% 12%,rgba(139,92,246,.2),transparent 42%),var(--nx-bg);color:#eef2ff;font:500 12px/1.35 system-ui,sans-serif}
        .nx-forge button,.nx-forge input,.nx-forge textarea{font:inherit}.nx-glass{background:rgba(7,9,20,.84);border:1px solid var(--nx-line);backdrop-filter:blur(12px)}
        .nx-card{background:var(--nx-panel);border:1px solid var(--nx-line);border-radius:16px}
        .nx-tile{display:grid;place-items:center;gap:4px;min-width:0;padding:9px 3px;border-radius:14px;background:var(--nx-panel);border:1px solid var(--nx-line);color:#eef2ff}
        .nx-tile.active{border-color:rgba(236,72,153,.65);box-shadow:0 0 15px rgba(236,72,153,.17)}
        .nx-tile:disabled{opacity:.58}.nx-small{font-size:9px;color:var(--nx-mut)}
        .nx-action{border-radius:999px;background:linear-gradient(135deg,var(--nx-vio),var(--nx-cyan));color:#041018;font-weight:800;padding:9px 16px}
        .nx-chip{border:1px solid var(--nx-line);border-radius:999px;padding:5px 10px;background:rgba(255,255,255,.045);color:#cbd5e1;font-size:10px}
        .nx-chip.active{border-color:var(--nx-cyan);color:var(--nx-cyan);background:rgba(34,211,238,.1)}
        .nx-stage{position:relative;min-height:0;flex:1;border:1px solid rgba(34,211,238,.34);border-radius:18px;overflow:hidden;background:radial-gradient(circle at 50% 45%,#222044,#0d1228 62%,#080b18)}
        .nx-stage:before{content:"";position:absolute;inset:9px;border:1px dashed rgba(34,211,238,.38);border-radius:12px;pointer-events:none;z-index:2}
        .nx-bracket{position:absolute;width:18px;height:18px;border-color:rgba(34,211,238,.8);border-style:solid;z-index:3;pointer-events:none}
        .nx-bracket.tl{top:13px;left:13px;border-width:1px 0 0 1px}.nx-bracket.tr{top:13px;right:13px;border-width:1px 1px 0 0}.nx-bracket.bl{bottom:13px;left:13px;border-width:0 0 1px 1px}.nx-bracket.br{bottom:13px;right:13px;border-width:0 1px 1px 0}
        .nx-forge input[type=range]{width:100%;accent-color:var(--nx-cyan)}.nx-forge textarea,.nx-forge input[type=text]{background:rgba(255,255,255,.045);border:1px solid var(--nx-line);border-radius:11px;padding:9px;color:#eef2ff;width:100%;outline:none}
        .nx-aurora{border:1px solid transparent;background:linear-gradient(var(--nx-panel),var(--nx-panel)) padding-box,conic-gradient(from var(--nx-angle,0deg),#22d3ee,#8b5cf6,#ec4899,#22d3ee) border-box}.nx-deck-resolver{height:42px;min-height:42px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;box-shadow:0 0 18px rgba(34,211,238,.08)}.nx-deck-resolver::-webkit-scrollbar{display:none}
        .nx-stage-one-rail{display:flex;gap:5px;overflow-x:auto;overscroll-behavior-x:contain;padding:2px 1px 5px;scrollbar-width:none;flex:none}.nx-stage-one-rail::-webkit-scrollbar{display:none}
        .nx-stage-one-format{position:relative;display:inline-flex;flex:0 0 auto;align-items:center;gap:5px;white-space:nowrap;border:1px solid var(--nx-line);border-radius:999px;background:rgba(13,18,38,.82);padding:7px 10px;color:#aeb9d2;font-size:10px;font-weight:750}
        .nx-stage-one-format.active{border:1px solid transparent;background:linear-gradient(rgba(13,18,38,.96),rgba(13,18,38,.96)) padding-box,conic-gradient(from var(--nx-angle,0deg),#22d3ee,#8b5cf6,#ec4899,#22d3ee) border-box;color:#ecfeff;box-shadow:0 0 13px rgba(34,211,238,.16)}
        .nx-stage-one-format .nx-format-lock{border-radius:99px;background:rgba(34,211,238,.12);padding:1px 4px;color:#67e8f9;font-size:7px}
        .nx-stage-one-preview{position:relative;min-height:0;flex:1;width:100%;overflow:hidden;border-radius:12px;background:#080b18}
        .nx-stage-one-preview img,.nx-stage-one-preview video{display:block;width:100%;height:100%;object-fit:cover}
        .nx-stage-one-action{display:flex;min-width:0;align-items:center;justify-content:center;gap:4px;overflow:hidden;border:1px solid var(--nx-line);border-radius:10px;background:rgba(255,255,255,.05);padding:7px 3px;color:#dbeafe;font-size:9px;font-weight:800;white-space:nowrap}
        .nx-stage-one-draft-chip{display:block;flex:0 0 auto;max-width:132px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

        .nx-forge .nx-scroll{min-height:0;overflow:hidden;scrollbar-width:none}.nx-forge main{overscroll-behavior:none}.nx-forge main>section{min-height:0;overflow:hidden}.nx-forge .nx-step-rail:after{content:"";position:absolute;left:8%;right:8%;bottom:-3px;height:2px;border-radius:99px;background:linear-gradient(90deg,#8b5cf6,#22d3ee,#ec4899);opacity:.7;filter:drop-shadow(0 0 5px rgba(34,211,238,.65));pointer-events:none}.nx-forge .nx-publish-layout{min-height:0;overflow:hidden}.nx-forge .nx-publish-options{flex:1 1 auto}
        .nx-forge .nx-lens-tools{max-height:35dvh;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:rgba(34,211,238,.35) transparent}
        .nx-forge .nx-lens-tools::-webkit-scrollbar{width:4px}.nx-forge .nx-lens-tools::-webkit-scrollbar-thumb{background:rgba(34,211,238,.35);border-radius:8px}
        .nx-forge .nx-lens-stage{height:clamp(180px,30dvh,280px);min-height:180px;flex:none}
        .nx-forge .nx-canvas-frame{height:100%;max-width:100%;flex:0 1 auto;overflow:hidden;position:relative;border:1px solid rgba(34,211,238,.45);border-radius:12px;background:#050711}
        .nx-forge .nx-canvas-frame img,.nx-forge .nx-canvas-frame video{display:block;width:100%;height:100%}
        .nx-forge .nx-lens-zoom{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:9px}
        @media(max-height:700px){.nx-forge .nx-lens-stage{height:clamp(160px,25dvh,220px);min-height:160px}.nx-forge .nx-lens-tools{max-height:34dvh}}.nx-forge .nx-scroll::-webkit-scrollbar{display:none}.nx-zone-title{display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;font-size:9px;font-weight:800;letter-spacing:.12em;color:#9aa5c4;text-transform:uppercase}.nx-zone{border:1px solid var(--nx-line);border-radius:15px;padding:7px;background:rgba(12,16,34,.78)}.nx-forge .nx-tile{min-height:58px;padding:6px 2px}.nx-forge .nx-tile svg{height:15px;width:15px}.nx-forge .nx-mini{font-size:8px;line-height:1.15}.nx-forge .nx-publish-grid{display:grid;grid-template-columns:minmax(104px,.72fr) minmax(0,1.5fr);gap:7px;min-height:0;flex:1}.nx-forge .nx-publish-fields{display:grid;grid-template-columns:1fr 1fr;align-content:start;gap:5px}.nx-forge .nx-publish-fields details{min-width:0;padding:7px}.nx-forge .nx-publish-fields summary{font-size:9px}.nx-forge .nx-publish-fields .nx-wide{grid-column:1/-1}.nx-forge .nx-compact-caption textarea{min-height:54px!important;padding:6px!important;font-size:10px!important}.nx-forge .nx-compact-check{padding:6px;font-size:9px}.nx-forge .nx-compact-checklist{display:grid;grid-template-columns:1fr 1fr;gap:3px;font-size:8px}.nx-forge .nx-publish-layout{display:flex;min-height:0;flex:1;flex-direction:column;gap:7px}.nx-forge .nx-publish-preview{position:relative;display:grid;grid-template-columns:68px minmax(0,1fr);gap:9px;align-items:center;padding:8px}.nx-forge .nx-publish-preview-media{height:68px;width:68px;border-radius:11px;overflow:hidden;background:#050711;display:flex;align-items:center;justify-content:center}.nx-forge .nx-publish-caption{padding:8px}.nx-forge .nx-publish-caption textarea{min-height:52px!important;font-size:11px!important}.nx-forge .nx-publish-options{display:grid;grid-template-columns:1fr 1fr;gap:6px;min-height:0;max-height:40dvh;overflow-y:auto;overscroll-behavior:contain;padding:1px;scrollbar-width:thin;scrollbar-color:rgba(34,211,238,.35) transparent}.nx-forge .nx-publish-options details{min-width:0;padding:8px}.nx-forge .nx-publish-options summary{display:flex;align-items:center;justify-content:space-between;gap:5px;list-style:none;cursor:pointer;font-size:10px;font-weight:750}.nx-forge .nx-publish-options summary::-webkit-details-marker{display:none}.nx-forge .nx-publish-options summary span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.nx-forge .nx-publish-options details[open]{grid-column:1/-1}.nx-forge .nx-publish-options::-webkit-scrollbar{width:4px}.nx-forge .nx-publish-options::-webkit-scrollbar-thumb{background:rgba(34,211,238,.35);border-radius:8px}.nx-forge .nx-publish-options input[type=text]{font-size:10px;padding:7px}.nx-forge .nx-publish-options .nx-limit-line{display:flex;justify-content:space-between;gap:8px;font-size:9px;color:#cbd5e1}.nx-forge .nx-publish-options .nx-limit-line b{color:#67e8f9}.nx-forge .nx-forward{display:flex;align-items:center;gap:7px;padding:9px 15px;border-radius:999px;background:linear-gradient(110deg,#8b5cf6,#22d3ee);color:#06111c;font-size:11px;font-weight:850;box-shadow:0 0 18px rgba(34,211,238,.2)}
        @media(max-height:620px){.nx-forge header{height:40px}.nx-forge main{gap:5px;padding:7px}.nx-forge .nx-tile{min-height:46px}.nx-forge .nx-zone{padding:5px}.nx-forge .nx-lens-stage{height:clamp(125px,21dvh,170px);min-height:125px}.nx-forge .nx-lens-tools{max-height:25dvh}.nx-forge .nx-publish-preview{grid-template-columns:48px minmax(0,1fr);padding:5px}.nx-forge .nx-publish-preview-media{height:48px;width:48px}.nx-forge .nx-publish-caption{padding:5px}.nx-forge .nx-publish-caption textarea{min-height:38px!important}.nx-forge .nx-publish-options{max-height:none;gap:4px}.nx-forge .nx-publish-options details{padding:5px}.nx-forge footer{min-height:52px;padding-top:5px;padding-bottom:max(5px,env(safe-area-inset-bottom))}}@media(max-width:360px){.nx-forge .nx-publish-layout{gap:5px}.nx-forge .nx-publish-preview{grid-template-columns:42px minmax(0,1fr);gap:6px}.nx-forge .nx-publish-preview-media{height:42px;width:42px}.nx-forge footer{gap:4px;padding-left:7px;padding-right:7px}.nx-forge footer>div:first-child{font-size:8px}.nx-forge footer button{padding-left:6px;padding-right:6px}.nx-forge footer button svg{width:12px;height:12px}}@media(prefers-reduced-motion:no-preference){.nx-aurora{animation:nx-turn 7s linear infinite}@keyframes nx-turn{to{--nx-angle:360deg}}}
        .nx-forge main{padding-bottom:calc(104px + env(safe-area-inset-bottom))}
        .nx-forge .nx-publish-layout{overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;padding-bottom:8px}
        .nx-forge .nx-publish-preview-fixed{flex:none;min-height:0;max-height:40dvh;overflow:hidden;display:flex;flex-direction:column;gap:4px}
        .nx-forge .nx-publish-preview-media{max-height:20dvh!important}
        .nx-forge .nx-publish-details-scroll{min-height:0;flex:1;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:rgba(34,211,238,.35) transparent;padding:2px 1px 8px}
        .nx-forge .nx-publish-details-scroll::-webkit-scrollbar{width:4px}.nx-forge .nx-publish-details-scroll::-webkit-scrollbar-thumb{background:rgba(34,211,238,.35);border-radius:8px}
        .nx-forge .nx-publish-preview{display:flex;flex-direction:column;align-items:stretch;gap:5px;padding:6px}
        .nx-forge .nx-publish-preview-media{width:100%;height:auto;max-height:38dvh;flex:none;margin-inline:auto;border-radius:14px;background:#02040b;position:relative}
        .nx-forge .nx-publish-preview-media{width:100%;height:auto;max-height:56dvh;max-width:100%;overflow:hidden;background:transparent;position:relative;aspect-ratio:var(--nx-review-ar,4/5)}
        .nx-forge .nx-review-scroller{display:flex;width:100%;height:100%;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;scrollbar-width:none;-webkit-overflow-scrolling:touch}
        .nx-forge .nx-review-scroller::-webkit-scrollbar{display:none}
        .nx-forge .nx-review-slide{position:relative;flex:0 0 100%;width:100%;height:100%;overflow:hidden;scroll-snap-align:start;background:transparent}
        .nx-forge .nx-review-slide img,.nx-forge .nx-review-slide video{display:block;width:100%;height:100%;object-fit:cover}
        .nx-forge .nx-review-counter{position:absolute;top:9px;right:9px;z-index:4;padding:4px 9px;border-radius:999px;background:rgba(5,9,20,.78);border:1px solid var(--nx-line);color:#eef2ff;font-size:10px;font-weight:800;font-variant-numeric:tabular-nums}
        .nx-forge .nx-review-dots{position:absolute;bottom:9px;left:50%;z-index:4;transform:translateX(-50%);display:flex;gap:5px;padding:5px 8px;border-radius:999px;background:rgba(5,9,20,.62);backdrop-filter:blur(6px)}
        .nx-forge .nx-review-dots button{width:6px;height:6px;padding:0;border:0;border-radius:999px;background:rgba(255,255,255,.4)}
        .nx-forge .nx-review-dots button.active{width:16px;background:var(--nx-cyan)}
        .nx-forge .nx-review-surface-switch{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
        .nx-forge .nx-publish-thumbnail{padding:0;cursor:pointer}.nx-forge .nx-publish-thumbnail.active{border:1.5px solid var(--nx-cyan);box-shadow:0 0 12px rgba(34,211,238,.35)}
        .nx-forge .nx-publish-thumbnails{display:flex;gap:7px;overflow-x:auto;padding:2px 1px 5px}
        .nx-forge .nx-publish-thumbnail{width:52px;height:64px;flex:none;overflow:hidden;border:1px solid rgba(148,175,255,.25);border-radius:9px;background:#02040b}
        .nx-forge .nx-publish-thumbnail img,.nx-forge .nx-publish-thumbnail video{width:100%;height:100%;object-fit:cover}
        .nx-forge .nx-publish-options{max-height:none;overflow:visible;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
        .nx-forge .nx-publish-options details,.nx-forge .nx-publish-options>.nx-card{min-width:0;padding:10px}
        .nx-forge .nx-publish-options summary{font-size:11px;min-height:22px}
        .nx-forge .nx-publish-caption{padding:10px}
        .nx-forge .nx-publish-caption textarea{min-height:76px!important;font-size:13px!important}
        .nx-forge footer{position:fixed;left:0;right:0;bottom:0;z-index:70;display:flex;flex-direction:column;align-items:stretch;gap:7px;min-height:0;padding:8px 10px calc(10px + env(safe-area-inset-bottom));background:rgba(5,7,17,.97);border-top:1px solid rgba(34,211,238,.3);box-shadow:0 -10px 30px rgba(0,0,0,.35);backdrop-filter:blur(18px)}
        .nx-forge footer .nx-dock-meta{display:flex;justify-content:space-between;gap:8px;align-items:center;font-size:10px;color:#9aa5c4}
        .nx-forge footer .nx-dock-actions{display:grid;grid-template-columns:40px minmax(0,1fr) minmax(0,1.2fr);gap:7px;align-items:center}
        .nx-forge footer .nx-dock-actions>button{height:44px;min-width:0;justify-content:center;white-space:nowrap;font-size:12px;font-weight:750}
        .nx-forge footer .nx-dock-actions>button svg{width:16px;height:16px;flex:none}
        .nx-forge footer .nx-dock-actions .nx-chip{height:44px;width:40px}
        @media(max-height:680px){.nx-forge .nx-publish-preview-media{max-height:56dvh}.nx-forge .nx-publish-caption textarea{min-height:58px!important}.nx-forge footer{gap:5px;padding-top:6px}.nx-forge footer .nx-dock-actions>button{height:40px}}
        @media(max-width:360px){.nx-forge footer{padding-left:7px;padding-right:7px}.nx-forge footer .nx-dock-actions{grid-template-columns:36px minmax(0,1fr) minmax(0,1.15fr);gap:5px}.nx-forge footer .nx-dock-actions .nx-chip{width:36px}.nx-forge footer .nx-dock-actions>button{font-size:10px;padding-left:5px;padding-right:5px}.nx-forge .nx-publish-options{grid-template-columns:1fr}}
      `}</style>

      <header className="nx-glass flex h-12 shrink-0 items-center gap-2 px-3">
        <button type="button" aria-label="Back" onClick={goBack} className="rounded-full px-2 py-1 text-lg">{step === "launch" ? "×" : "←"}</button>
        <div className="min-w-0"><p className="text-xs font-bold tracking-wide">NEXORA · CREATOR FORGE</p><p className="text-[10px] text-slate-400">{stageTitle} · Stage {step === "launch" ? "01" : step === "lens" ? "02" : "03"}</p></div>
        {step === "launch" && <span data-testid="stage-one-storage-telemetry" className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-full border border-cyan-300/30 bg-cyan-300/[.08] px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-cyan-200"><svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 -rotate-90"><circle cx="12" cy="12" r="9" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="3"/><circle cx="12" cy="12" r="9" fill="none" stroke="#22d3ee" strokeWidth="3" strokeDasharray="56.5" strokeDashoffset="42" strokeLinecap="round"/></svg>{props.userPlan} · Storage</span>}{step !== "launch" && <span className="ml-auto rounded-full border border-cyan-300/30 bg-cyan-300/10 px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-cyan-300">{props.userPlan} tier</span>}
      </header>

      <main className="flex min-h-0 flex-1 flex-col gap-2 p-2 sm:p-3 overflow-hidden">
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="grid min-w-0 flex-1 grid-cols-3 gap-1.5">
            {(["launch","lens","publish"] as Step[]).map((item,index)=><button key={item} type="button" onClick={()=>setStep(item)} disabled={item!=="launch"&&props.selectedMediaCount<1} className={"rounded-xl border px-1.5 py-1.5 text-[10px] font-semibold disabled:opacity-30 "+(step===item?"border-cyan-300/60 bg-cyan-300/10 text-cyan-200":"border-white/10 bg-white/[.03] text-slate-500")}>{String(index+1).padStart(2,"0")} · {item==="launch"?"Media":item==="lens"?"Edit":"Review"}</button>)}
          </div>
        </div>
        <input ref={fileInput} type="file" accept="image/*,video/*" multiple className="sr-only" aria-label="Add carousel slides" onChange={event=>{const files=Array.from(event.target.files??[]);event.target.value="";if(!files.length)return;const remaining=Math.max(0,deckLimit-props.selectedMediaCount);if(files.length>remaining)setIntakeNotice(`${props.userPlan.toUpperCase()} decks allow ${deckLimit} items. Added the first ${remaining} available item(s).`);else setIntakeNotice("");const accepted=files.slice(0,remaining);if(!accepted.length)return;if(step==="lens"||props.selectedMediaCount>0)props.onAppendFiles(accepted);else props.onUploadFiles(accepted);}}/>

        {step === "launch" && <section className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
          <div className="flex shrink-0 items-center justify-between"><div><p className="text-sm font-bold">Select your media</p><p className="text-[10px] text-slate-400">Choose a format · add to your deck</p></div><span className="text-[9px] text-cyan-300">CREATE</span></div>
          <div data-testid="stage-one-format-rail" className="nx-stage-one-rail">
            {TILE_META.map(item=>{const locked=(item.tier==="pro"&&!isPro)||(item.tier==="studio"&&!isStudio);const Icon=item.icon;return <button key={item.label} type="button" aria-label={item.label} aria-pressed={props.contentType===item.type} onClick={()=>locked?void navigate({to:"/subscriptions"}):chooseFormat(item.type)} className={"nx-stage-one-format "+(props.contentType===item.type?"active":"")+(locked?" opacity-75":"")}><Icon className="h-3.5 w-3.5"/>{item.label}{locked&&<span className="nx-format-lock">PRO</span>}{!locked&&<span className="text-[8px] text-slate-500">{item.hint}</span>}</button>})}
          </div>
          <div className="nx-card flex min-h-0 flex-1 flex-col overflow-hidden p-1.5">
            {hasHybridDeck && <div data-testid="aurora-deck-resolver" className="nx-aurora nx-deck-resolver mb-1.5 flex shrink-0 items-center gap-1.5 rounded-xl px-2">
              <span className="text-[9px] font-black tracking-[.12em] text-cyan-100">HYBRID</span>
              {intakeImageCount>0&&<span className="rounded-full border border-cyan-300/25 bg-black/30 px-2 py-1 text-[9px] font-bold text-cyan-100">{intakeImageCount} IMG</span>}
              {intakeVideoCount>0&&<span className="rounded-full border border-violet-300/25 bg-black/30 px-2 py-1 text-[9px] font-bold text-violet-100">{intakeVideoCount} VID</span>}
              {intakeVideoCount>0&&props.contentType==="reel"&&<span className="rounded-full border border-pink-300/25 bg-black/30 px-2 py-1 text-[9px] font-bold text-pink-100">RL</span>}
              <span className="ml-auto shrink-0 text-[9px] font-semibold tabular-nums text-slate-300">{props.selectedMediaCount}/{deckLimit}</span>
              <span className="rounded-full bg-cyan-300/15 px-2 py-1 text-[9px] font-black text-cyan-200">COVER LOCK · DECK READY</span>
            </div>}
            {hasHybridDeck && <div className="mb-1.5 flex shrink-0 flex-wrap items-center gap-1.5" data-testid="deck-mode-split"><button type="button" aria-pressed="true" className="nx-chip active">Keep as Deck</button>{intakeVideoCount>0&&<button type="button" onClick={props.onExtractReel} className="nx-chip border-pink-300/30 text-pink-100">Extract Reel · {intakeVideoCount} motion</button>}</div>}
            {intakeNotice && <p role="status" className="mb-1 shrink-0 text-[9px] text-amber-200">{intakeNotice}</p>}
            <div className="mb-1 flex shrink-0 items-center justify-between"><p className="text-xs font-semibold">Media intake</p><span className="text-[9px] text-slate-400">{props.selectedMediaCount} · {props.media?"MEDIA READY":"AWAITING MEDIA"}</span></div>
            <div data-testid="stage-one-media-preview" className="nx-stage-one-preview">
              {props.media?(props.mediaType?.startsWith("video/")?<video src={props.media} muted playsInline preload={previewSettings.videoPreload} className="object-cover"/>:<img src={props.media} alt="Selected upload" className="object-cover"/>):<div className="flex h-full flex-col items-center justify-center gap-2 text-center"><ImagePlus className="h-8 w-8 text-cyan-300"/><span className="text-[10px] text-slate-400">Capture or select media</span></div>}
              <span className="absolute left-2 top-2 rounded-full border border-cyan-300/25 bg-slate-950/75 px-2 py-1 text-[9px] font-extrabold text-cyan-200">{props.selectedMediaCount===1?"1 · SINGLE":props.selectedMediaCount>1?props.selectedMediaCount+" · MIXED DECK":"0 · EMPTY"}</span>
              <span className="absolute right-2 top-2 rounded-full border border-cyan-300/25 bg-slate-950/75 px-2 py-1 text-[8px] font-bold text-cyan-100">SAFE HUD</span>
              <span className="pointer-events-none absolute inset-2 rounded-lg border border-cyan-300/20"/>
            </div>
            <div className="mt-1.5 grid shrink-0 grid-cols-5 gap-1">
              <button type="button" aria-label="Cam" className="nx-stage-one-action" onClick={()=>setCameraRequest(n=>n+1)}><Camera className="h-3.5 w-3.5"/>Cam</button>
              <button type="button" aria-label="Vault · Select content for Lens" className="nx-stage-one-action" onClick={()=>fileInput.current?.click()}><Upload className="h-3.5 w-3.5"/>Vault</button>
              <button type="button" aria-label="Multi" className="nx-stage-one-action" onClick={()=>fileInput.current?.click()}><Layers className="h-3.5 w-3.5"/>Multi</button>
              <button type="button" aria-label="+ Draft" className="nx-stage-one-action" onClick={props.onNewComposition}><Plus className="h-3.5 w-3.5"/>+ Draft</button>
              <button type="button" aria-label="Ext Edit · Chrono Editor" className="nx-stage-one-action" onClick={()=>void openChrono("track")}><Film className="h-3.5 w-3.5"/>Ext Edit ↗</button>
            </div>
            <StudioCapture onCapture={props.onCapture} onError={props.onCaptureError} openRequest={cameraRequest} hiddenWhenIdle/>
            {props.drafts.length>0&&<div className="mt-1.5 flex shrink-0 items-center gap-1.5 overflow-x-auto pb-0.5" aria-label="Recent drafts">{props.drafts.slice(0,4).map(draft=><button key={draft.id} type="button" onClick={()=>props.onRestoreDraft(draft.id)} title={draft.caption||"Untitled draft"} className="nx-chip nx-stage-one-draft-chip">{draft.caption||"Untitled draft"}</button>)}</div>}
            {props.selectedMediaCount>1&&props.advancedEditor&&<div data-testid="native-mixed-media-carousel" className="mt-1.5 min-h-0 shrink-0 space-y-1 overflow-x-auto"><div className="flex items-center justify-between"><b className="text-[10px] text-cyan-100">NEXORA mixed-media carousel</b><span className="text-[9px] text-cyan-300">{props.selectedMediaCount} slides</span></div>{props.advancedEditor}</div>}
          </div>
        </section>}

        {step === "lens" && <section className="flex min-h-0 flex-1 flex-col gap-2 pb-1">
          <div className="flex shrink-0 items-center justify-between"><div><p className="text-sm font-bold">Media editor</p><p className="text-[10px] text-slate-400">Frame · focus · inspect</p></div><div className="flex items-center gap-2"><span className="text-[9px] text-cyan-300">SAFE-ZONE HUD</span><button type="button" aria-label="Open Chrono Editor" className="nx-chip flex items-center gap-1 border-cyan-300/40 text-cyan-100" onClick={()=>void openChrono("track")}><Film className="h-3 w-3"/>Chrono</button>{props.cover && <button type="button" aria-label="Edit cover in Chrono" className="nx-chip flex items-center gap-1 border-white/15 text-slate-200" onClick={()=>void openChrono("cover")}>Edit cover</button>}</div></div>
          <div ref={canvasRef} onClick={pinHotspot} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={e=>{if(e.touches.length<2)pinchStart.current=null}} onTouchCancel={()=>{pinchStart.current=null}} className="nx-stage nx-lens-stage nx-aurora flex items-center justify-center touch-none p-2">
            <div className="nx-canvas-frame" style={{aspectRatio:props.frameRatio==="original"?"4 / 5":props.frameRatio.replace(":"," / ")}}>
              {props.media?(props.mediaType?.startsWith("video/")?<video src={props.media} controls playsInline preload={previewSettings.videoPreload} style={{filter:ghostPreviewFilter,transform:"scale("+previewZoom+")",objectFit:props.frameRatio==="original"?"contain":"cover",objectPosition:"center"}}/>:<img src={props.media} alt="Lens canvas preview" style={{filter:ghostPreviewFilter,transform:"scale("+previewZoom+")",objectFit:props.frameRatio==="original"?"contain":"cover",objectPosition:"center"}}/>):<div className="flex h-full items-center justify-center text-center text-slate-400"><ImagePlus className="mx-auto mb-2 h-8 w-8"/><p className="text-xs">Your media preview appears here</p></div>}
              <div className="nx-bracket tl"/><div className="nx-bracket tr"/><div className="nx-bracket bl"/><div className="nx-bracket br"/>
              <span className="absolute bottom-2 left-2 z-10 rounded-full bg-black/65 px-2 py-1 text-[8px] text-cyan-100">NEXORA HUD SAFE AREA</span>
              {hotspots.map((point,index)=><button key={index} type="button" onClick={e=>e.stopPropagation()} style={{left:(point.x*100)+"%",top:(point.y*100)+"%"}} className="absolute z-20 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-cyan-300 text-[10px] font-black text-slate-950 shadow-[0_0_14px_#22d3ee]">{index+1}</button>)}
            </div>
          </div>
          <div className="nx-zone shrink-0">
            <div className="flex items-center justify-between gap-2"><span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Output frame</span><span className="text-[9px] text-cyan-200">{props.frameRatio==="original"?"Original size":props.frameRatio==="1:1"?"Square · 1:1":props.frameRatio==="4:5"?"Portrait · 4:5":"Landscape · 16:9"}</span></div>
            <div className="mt-1 flex gap-1 overflow-x-auto">{FRAME_OPTIONS.map(frame=><button key={frame.value} type="button" onClick={()=>props.onFrameRatioChange(frame.value)} aria-pressed={props.frameRatio===frame.value} className={"nx-chip shrink-0 "+(props.frameRatio===frame.value?"active":"")}>{frame.label}</button>)}</div>
            <div className="nx-lens-zoom mt-2"><span className="text-[9px] text-slate-300">Zoom</span><input aria-label="Lens preview zoom" type="range" min="0.5" max="3" step="0.05" value={previewZoom} onChange={e=>setPreviewZoom(Number(e.target.value))}/><button type="button" className="nx-chip" onClick={()=>setPreviewZoom(1)}>{Math.round(previewZoom*100)}% · Reset</button></div>
          </div>
          <div className="nx-card flex shrink-0 items-center justify-between gap-2 p-2"><span className="text-[9px] text-slate-300">⌕ Pinch or slider to zoom</span><span className="text-[9px] text-cyan-300">{hotspots.length}/{hotspotLimit===Infinity?"∞":hotspotLimit} hotspots</span><button type="button" className="nx-chip" onClick={()=>setHotspots([])}>Clear</button></div>
          <div className="grid shrink-0 grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#0c1022] p-1">{(["filters","audio","studio"] as const).map(item=><button key={item} type="button" onClick={()=>setTab(item)} aria-pressed={tab===item} className={"rounded-lg py-2 text-[10px] font-semibold capitalize "+(tab===item?"bg-violet-500/25 text-white":"text-slate-400")}>{item}</button>)}</div>
          <div className="nx-card nx-lens-tools min-h-0 shrink-0 p-2.5">
            {tab==="filters"&&<><div className="mb-1 flex justify-between text-[10px]"><span>Ghost filter preview · {props.filter}</span><b>{ghostIntensity}%</b></div><input aria-label="Filter intensity preview" type="range" min="0" max="100" value={ghostIntensity} onChange={e=>setGhostIntensity(Number(e.target.value))}/><div className="mt-1 flex gap-1 overflow-x-auto">{["original","vivid","mono","cinema","soft"].map(value=><button key={value} type="button" onClick={()=>props.onFilterChange(value)} className={"nx-chip shrink-0 capitalize "+(props.filter===value?"active":"")}>{value}</button>)}</div><button type="button" className="nx-chip mt-2 w-full" onClick={()=>planCaps.filterCommit?props.onFilterIntensityChange(ghostIntensity):void navigate({to:"/subscriptions"})}>Commit filter{planCaps.filterCommit?"":" · Pro unlock"}</button></>}
            {tab==="audio"&&<><div className="mb-1 flex justify-between text-[10px]"><span>Ghost audio balance</span><b>{ghostVoice}%</b></div><input aria-label="Audio mix preview" type="range" min="0" max="100" value={ghostVoice} onChange={e=>setGhostVoice(Number(e.target.value))}/><p className="mt-1 text-[9px] text-slate-400">Preview voice / soundtrack balance. Multi-stem export is available on Studio.</p><button type="button" className="nx-chip mt-2 w-full" onClick={()=>planCaps.audioBalance?undefined:void navigate({to:"/subscriptions"})}>Commit audio balance{planCaps.audioBalance?" · Pro+":" · Pro unlock"}</button><p className="mt-1 text-[9px] text-slate-400">{planCaps.multiStem?"Studio multi-stem tools enabled.":"Multi-stem separation and ducking · Studio."}</p></>}
            {tab==="studio"&&<><p className="text-[10px]">Carousel composition · Branching takes · Beat-snap · Provenance seal</p><p className="mt-1 text-[9px] text-slate-400">{isStudio?"Studio tools ready for this project.":"Carousel editing is available; premium export tools unlock with Studio."}</p>{props.media&&<button type="button" className="nx-chip mt-2 w-full border-cyan-300/40 text-cyan-200" onClick={()=>fileInput.current?.click()}>＋ Add slide</button>}<div className="mt-2">{props.advancedEditor??<button type="button" className="nx-chip w-full" onClick={()=>void navigate({to:"/subscriptions"})}>Open Studio tools</button>}</div></>}
          </div>
        </section>}

        {step === "publish" && <section className="nx-publish-layout">
          <div className="nx-publish-preview-fixed" data-testid="review-preview-fixed-header">
          <div className="flex shrink-0 items-center justify-between gap-2"><div><p className="text-base font-bold">Review your post</p><p className="text-[11px] text-slate-400">Check the media preview, caption and sharing before publishing.</p></div><span className="rounded-full border border-cyan-300/25 bg-cyan-300/10 px-2.5 py-1 text-[9px] font-bold text-cyan-200">{planCaps.label} PLAN</span></div>
          <div className="nx-card nx-aurora nx-publish-preview shrink-0">
            <span className="nx-bracket tl" aria-hidden="true"/><span className="nx-bracket tr" aria-hidden="true"/><span className="nx-bracket bl" aria-hidden="true"/><span className="nx-bracket br" aria-hidden="true"/>
            <div className="nx-review-surface-switch" role="group" aria-label="Preview destination">
              {(["deck", "feed", "reel"] as const).map((surface) => <button key={surface} type="button" className={"nx-chip " + (reviewSurface === surface ? "active" : "")} aria-pressed={reviewSurface === surface} onClick={() => { setReviewSurface(surface); setActiveReviewSlide(0); if (reviewScrollerRef.current && typeof reviewScrollerRef.current.scrollTo === "function") reviewScrollerRef.current.scrollTo({ left: 0, behavior: "smooth" });
                else if (reviewScrollerRef.current) reviewScrollerRef.current.scrollLeft = 0; }}>{surface === "deck" ? "Deck" : surface === "feed" ? "Feed" : "Reel"}</button>)}
              <span className="ml-auto text-[8px] text-cyan-200">{previewAspectRatio}</span>
            </div>
            <div className="nx-publish-preview-media" data-testid="review-deck-viewport" style={{ aspectRatio: previewAspectRatio, maxHeight: "20dvh", maxWidth: "min(100%, " + Math.round(20 * previewRatioValue) + "dvh)" }}>
              <div ref={reviewScrollerRef} className="nx-review-scroller" data-testid="review-deck-scroller" onScroll={syncReviewSlide}>
                {reviewSlides.map((url, index) => {
                  const file = reviewSlideFiles[index];
                  const isVideo = file ? file.type.startsWith("video/") : index === 0 && props.mediaType?.startsWith("video/");
                  const focal = props.slideFocalPoints?.[index] ?? { x: 50, y: 50 };
                  const slideZoom = props.slideZooms?.[index] ?? (index === 0 ? previewZoom : 1);
                  const slideFilter = props.previewFilter || ghostPreviewFilter;
                  const mediaStyle = { objectFit: "cover" as const, objectPosition: `${focal.x}% ${focal.y}%`, transform: `scale(${slideZoom})`, filter: slideFilter };
                  return <div className="nx-review-slide" key={url + "-" + index} data-testid="review-deck-slide">
                    {isVideo ? <video src={url} controls muted playsInline preload="metadata" aria-label={`Slide ${index + 1} video preview`} style={mediaStyle}/> : <img src={url} alt={index === 0 ? "Full post preview" : `Slide ${index + 1} preview`} loading={index === 0 ? "eager" : "lazy"} style={mediaStyle} onLoad={index === 0 ? (event) => { const image = event.currentTarget; if (coverFrameRatio === "original" && image.naturalHeight) setOriginalAspectRatio(image.naturalWidth / image.naturalHeight); } : undefined}/>}
                  </div>;
                })}
                {!reviewSlides.length && <div className="grid h-full w-full place-items-center"><ImagePlus className="h-8 w-8 text-slate-500"/><span className="text-[10px] text-slate-500">Select a photo or video</span></div>}
              </div>
              {reviewSlides.length > 1 && <><span className="nx-review-counter">{activeReviewSlide + 1} / {reviewSlides.length}</span><div className="nx-review-dots" aria-label="Slide indicators">{reviewSlides.map((_, index) => <button key={index} type="button" aria-label={`Go to slide ${index + 1}`} aria-current={activeReviewSlide === index ? "true" : undefined} className={activeReviewSlide === index ? "active" : ""} onClick={() => updateReviewSlide(index)}/>)}</div></>}
            </div>
            {reviewSlides.length > 1 && <div className="nx-publish-thumbnails" aria-label="Selected media thumbnails">{reviewSlides.map((url,index)=>{const file=reviewSlideFiles[index];return <button type="button" key={url + "-thumb-" + index} className={"nx-publish-thumbnail " + (activeReviewSlide === index ? "active" : "")} aria-label={`Select review slide ${index + 1}`} aria-pressed={activeReviewSlide === index} onClick={() => updateReviewSlide(index)}>{file?.type.startsWith("video/")?<video src={url} muted playsInline preload="metadata"/>:<img src={url} alt={`Thumbnail ${index + 1}`} loading="lazy"/>}</button>})}</div>}
            <div className="min-w-0"><div className="flex items-center gap-1.5"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-cyan-300 text-[10px] font-black text-slate-950">N</span><span className="truncate text-[12px] font-bold">Your NEXORA profile</span><span className="ml-auto text-[9px] text-emerald-300">● READY</span></div><p className="mt-1 text-[12px] text-slate-300">{props.caption||"Your caption will appear here."}</p><div className="mt-2 flex flex-wrap gap-1 text-[9px] text-cyan-200"><span className="nx-chip">{props.media?"MEDIA ATTACHED":"MEDIA REQUIRED"}</span><span className="nx-chip">{props.contentType.toUpperCase()}</span><span className="nx-chip">DRAFT V1</span></div></div>
          </div>
          </div>
          <div className="nx-publish-details-scroll" data-testid="review-details-scroll">
          <label className="nx-card nx-publish-caption block shrink-0 text-[10px] font-bold">Caption
            <CaptionField value={props.caption} onChange={props.onCaptionChange} rows={2} placeholder="Write a short, engaging caption…" className="mt-1 w-full resize-none rounded-xl border border-white/10 bg-white/[.04] p-2 text-xs font-normal text-white outline-none"/>
            <div className="mt-1 flex items-center justify-between text-[8px] text-slate-400"><span>Hook score · guidance only</span><b className="text-cyan-300">{hookScore}/100</b></div><div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-300" style={{width:hookScore+"%"}}/></div>
          </label>
          <div className="nx-publish-options">
            <details className="nx-card"><summary><span>＃ Hashtags</span><b className="text-cyan-300">{tagCount}/{planCaps.hashtags}</b></summary><input type="text" className="mt-2" value={props.tags} onChange={e=>updateTagsWithinLimit(e.target.value)} aria-label="Hashtags" placeholder="creators, nexora"/><p className="mt-2 text-[8px] text-slate-400">Suggested tags</p><div className="mt-1 flex flex-wrap gap-1">{suggestedTags.map(tag=><button key={tag} type="button" className="nx-chip" onClick={()=>{const current=props.tags.split(",").map(value=>value.trim()).filter(Boolean);if(!current.some(value=>value.replace(/^#/,"").toLowerCase()===tag))updateTagsWithinLimit([...current,tag].join(", "));}}>＋ {tag}</button>)}</div></details>
            <details className="nx-card"><summary><span>＋ Collaborators</span><b className="text-cyan-300">{props.selectedCollaboratorIds.length}/{collaboratorLimit===Infinity?"∞":collaboratorLimit}</b></summary>{props.userId&&<div className="mt-2"><CollabInvitePicker userId={props.userId} selectedIds={props.selectedCollaboratorIds} onChange={updateCollaborators} maxSelected={collaboratorLimit}/></div>}<p className="mt-1 text-[8px] text-slate-500">Invitations are sent after the post is created. {planCaps.label} allowance applies.</p></details>
            <details className="nx-card"><summary><span>◉ Audience</span><b className="text-cyan-300">{props.audience==="public"?"PUBLIC":"PRIVATE"}</b></summary><select value={props.audience} onChange={e=>props.onAudienceChange(e.target.value==="private"?"private":"public")} className="mt-2 w-full rounded-lg border border-white/10 bg-[#10152a] p-2 text-[10px]"><option value="public">Public</option><option value="private">Only me</option></select><p className="mt-1 text-[8px] text-slate-500">{props.uploadLimits}</p></details>
            <details className="nx-card"><summary><span>◎ Timing & visibility</span><b className="text-cyan-300">PUBLISH NOW</b></summary><div className="mt-2 grid grid-cols-3 gap-1"><span className="nx-chip active text-center">Now</span><span className="nx-chip text-center opacity-50">Queue Slot</span><span className="nx-chip text-center opacity-50">Quiet Window</span></div><p className="mt-2 text-[8px] text-amber-200">{planCaps.schedule?"Your plan includes scheduling, but the production scheduler is not connected yet.":"Scheduling requires Pro or Studio; the production scheduler is not connected yet."} Posts publish immediately.</p>{!planCaps.schedule&&<button type="button" className="nx-chip mt-1" onClick={()=>void navigate({to:"/subscriptions"})}>View Pro & Studio plans</button>}<div className="mt-2 flex flex-wrap gap-1"><span className="nx-chip">Geo visibility · unavailable</span><span className="nx-chip">Campus targeting · unavailable</span></div><p className="mt-1 text-[8px] text-slate-500">No location is collected or attached to this post.</p></details>
            <div className="nx-card p-2"><p className="mb-1 text-[9px] font-bold">Destination sync matrix</p><div className="grid grid-cols-2 gap-1 text-[9px]"><div className="nx-chip active">✓ Feed · profile post</div><div className="nx-chip active">{props.contentType==="reel"?"✓ Reels · selected":"— Reels · format dependent"}</div><label className="nx-chip flex items-center gap-1"><input type="checkbox" checked={props.shareToAcademicHub} onChange={e=>props.onShareToAcademicHubChange(e.target.checked)}/>Academic Hub</label><span className="nx-chip opacity-60">Broadcast Channel · not connected</span></div><p className="mt-1 text-[8px] text-slate-500">Feed and Reels placement follows the selected content type. Academic Hub adds the existing education discovery tag.</p><p className="mt-1 text-[8px] text-amber-200">Aspect review: {props.contentType==="reel"?"9:16 vertical framing is recommended.":props.contentType==="video"?"16:9 landscape framing is recommended.":"Check the preview crop on each surface."} Broadcast delivery requires a channel publishing service.</p></div>
            <details className="nx-card"><summary><span>◇ Provenance & remix rights</span><b className="text-cyan-300">REVIEW</b></summary><label className="mt-2 flex items-start gap-2 text-[9px]"><input type="checkbox" className="mt-0.5" checked={rightsConfirmed} onChange={e=>setRightsConfirmed(e.target.checked)}/><span><b>Creator rights confirmation</b><br/>I own this content or have permission to publish it, including any music, images and people shown.</span></label><div className="mt-2 flex items-center justify-between gap-2 text-[8px]"><span>Remix permissions</span><b className="text-slate-400">Off · not stored by current backend</b></div><p className="mt-1 text-[8px] text-slate-500">This confirmation is a publishing check; it does not create a legal ownership certificate or change download/remix settings.</p></details>
          </div>
          <div className="nx-card shrink-0 p-2"><div className="flex items-center justify-between text-[9px]"><span className="font-bold">Pre-flight diagnostics</span><span className={props.caption.trim().length>=1&&!!props.media&&rightsConfirmed?"text-emerald-300":"text-amber-300"}>{props.caption.trim().length>=1&&!!props.media&&rightsConfirmed?"● READY TO SUBMIT":"● REVIEW REQUIRED"}</span></div><div className="mt-1 flex flex-wrap gap-1">{[{id:"caption",label:"Caption",ok:props.caption.trim().length>=1},{id:"media",label:"Media",ok:!!props.media},{id:"safe-zone",label:"Safe-zone",ok:props.frameRatio!=="original"},{id:"hotspots",label:"Hotspots",ok:hotspots.length>0}].map(item=><button key={item.id} type="button" aria-expanded={activeDiagnostic===item.id} onClick={()=>setActiveDiagnostic(activeDiagnostic===item.id?null:item.id)} className={"nx-chip "+(item.ok?"active":"")}>{item.ok?"✓":"○"} {item.label}</button>)}</div>{activeDiagnostic&&<p className="mt-1 text-[8px] text-slate-300">{activeDiagnostic==="caption"?(props.caption.trim().length>=1?"Caption check passed.":"Add a caption to continue.") : activeDiagnostic==="media"?(props.media?"Media is attached and ready for the existing upload pipeline.":"Choose a photo or video in Media selection.") : activeDiagnostic==="safe-zone"?(props.frameRatio==="original"?"Review the original crop on Feed and Reels before publishing.":"A framing preset is active; check the crop in Media editor.") : (hotspots.length?hotspots.length+" hotspot(s) are present in this session.":"No hotspots added. This check is informational.")}</p>}</div>
          </div>
        </section>}

        {props.error&&<p role="alert" className="shrink-0 truncate text-[10px] text-rose-300">{props.error}</p>}
      {saveNotice&&<div role="status" data-testid="draft-save-toast" className="nx-glass fixed left-3 right-3 top-[max(12px,env(safe-area-inset-top))] z-[90] mx-auto max-w-md rounded-xl border border-emerald-300/30 bg-emerald-950/90 px-3 py-2 text-center text-[11px] font-semibold text-emerald-100 shadow-lg">{saveNotice}</div>}
      {props.note&&!isDraftSavedNote&&!props.error&&<p role="status" className="shrink-0 truncate text-[10px] text-slate-300">{props.note}</p>}
      </main>

      {props.uploadProgress!==null&&<div className="nx-glass shrink-0 px-3 pt-2"><CreatorPublishProgress progress={props.uploadProgress} status={props.uploadStatus||"Publishing content..."} className="border-white/10 bg-white/[0.04] text-white"/></div>}
      <footer className="nx-glass" data-testid="creator-forge-action-dock">
        <div className="nx-dock-meta"><span>{step==="launch"?"01 · Media":step==="lens"?"02 · Edit":"03 · Review"} · {props.selectedMediaCount} selected</span><span className="nx-chip">DRAFT V1</span></div>
        <div className="nx-dock-actions"><button type="button" aria-label="Previous stage" onClick={goBack} disabled={step==="launch"} className="nx-chip grid shrink-0 place-items-center disabled:opacity-30"><ArrowLeft className="h-4 w-4"/></button>{step==="publish"?<><Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={props.onSaveDraft} disabled={props.saveDraftDisabled}><Save/><span>Save draft</span></Button><Button type="button" size="sm" className="gap-1.5 bg-gradient-to-r from-violet-500 to-cyan-300 font-extrabold text-slate-950 shadow-[0_0_18px_rgba(34,211,238,.22)] disabled:opacity-40" onClick={props.onPublish} disabled={props.publishDisabled||!rightsConfirmed}><Send/><span>Publish post</span></Button></>:<button type="button" aria-label={step==="launch"?"Continue to edit":"Review post"} className="nx-forward col-span-2 justify-center" disabled={step==="launch"&&props.selectedMediaCount<1} onClick={goNext}><span>{step==="launch"?"Continue to edit":"Review post"}</span><ArrowRight className="h-4 w-4"/></button>}</div>
      </footer>

    </div>
  );
}
