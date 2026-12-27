import { createFileRoute } from "@tanstack/react-router";
import ReelsEditorWorkspace from "@/components/nexora/chrono/ReelsEditorWorkspace";

export const Route = createFileRoute("/reels-editor")({
  component: ReelsEditorWorkspace,
});
