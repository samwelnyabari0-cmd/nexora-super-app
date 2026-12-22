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
  ¶»§q«^