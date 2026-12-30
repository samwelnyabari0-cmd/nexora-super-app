import { createFileRoute } from "@tanstack/react-router";
import ChronoVideoWorkspace from "@/components/nexora/chrono/ChronoVideoWorkspace";

export const Route = createFileRoute("/chrono")({
  component: ChronoVideoWorkspace,
});
