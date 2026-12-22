import TierGatedCreatorStudio from "@/components/nexora/src/components/nexora/src/components/nexora/TierGatedCreatorStudio";
import CreatorStudioMobileFlow from "@/components/nexora/creator-studio/CreatorStudioMobileFlow";
import { CREATOR_STUDIO_ACTION_HOST_CLASS } from "@/components/nexora/creator-studio/creatorStudioActionHost";
import { triggerCreatorPublish } from "@/components/nexora/creator-studio/triggerCreatorPublish";
import { CreatorPublishProgress } from "@/components/nexora/creator-studio/CreatorPublishProgress";
import { CreatorMediaCarouselEditor } from "@/components/nexora/creator-studio/CreatorMediaCarouselEditor";
import AdvancedVideoStudioEditor from "@/components/nexora/AdvancedVideoStudioEditor";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Upload, Save, Trash2, Image, FileText, ShieldCheck, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/lib/session";
import { useApp } from "@/features/core/store";
import { useWorkspace } from "@/features/core/workspace";

import { PageHeader } from "@/components/nexora/ui";
import { StudioCapture } from "@/components/nexora/StudioCapture";
import { CoverPicker } from "@/components/nexora/src/components/nexora/src/components/nexora/CoverPicker";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { accountTierFromUser, DAILY_¶»§q«^