import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  AudioLines,
  Check,
  Download,
  Film,
  FolderOpen,
  ImagePlus,
  Layers,
  LoaderCircle,
  Music2,
  Pause,
  Play,
  Plus,
  Save,
  Scissors,
  Settings2,
  Upload,
  Video,
  Volume2,
  X,
  Undo2,
  Redo2,
  Copy,
  Shapes,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSession } from "@/lib/session";
import {
  createChronoProject,
  type ChronoClip,
  type ChronoProject,
  type ChronoTrack,
  type ChronoTrackType,
} from "@/lib/chrono-project";
import {
  createChronoHistory,
  pushChronoHistory,
  undoChronoHistory,
  redoChronoHistory,
  type ChronoHistory,
} from "@/lib/chrono-history";
import { getChronoAudioGain, getChronoClipRenderState } from "@/lib/chrono-render";
import {
  loadChronoAsset,
  loadLocalChronoProject,
  loadCloudChronoProjects,
  saveChronoAsset,
  saveLocalChronoProject,
  syncChronoProject,
} from "@/lib/chrono-project-store";
import {
  exportChronoImage,
  exportChronoTimeline,
  saveChronoExportToDevice,
} from "@/lib/chrono-export";
import { readChronoHandoff, saveChronoReturn, type ChronoHandoff } from "./ChronoCreatorBridge";

const DEFAULT_TRACKS: ChronoTrack[] = [
  { id: "track-video", type: "video", name: "VIDEO 1", order: 0, muted: false, clips: [] },
  { id: "track-overlay", type: "overlay", name: "OVERLAYS", order: 1, muted: false, clips: [¶»§q«^