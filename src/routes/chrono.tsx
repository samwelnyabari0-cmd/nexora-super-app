import { createFileRoute } from "@tanstack/react-router";
import ChronoWorkspace from "@/components/nexora/chrono/ChronoWorkspace";

export const Route = createFileRoute("/chrono")({
  component: ChronoWorkspace,
});
