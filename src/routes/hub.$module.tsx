import { createFileRoute } from "@tanstack/react-router";
import { HubModulePage } from "./hub";
import type { ModuleId } from "@/features/hub/logic";

export const Route = createFileRoute("/hub/$module")({
  component: HubMiniAppRoute,
});

function HubMiniAppRoute() {
  const { module } = Route.useParams();
  const validModules: ModuleId[] = ["tasks", "notes", "budget", "deals", "tools", "focus", "workflow", "bible"];
  if (!validModules.includes(module as ModuleId)) {
    return <div className="mx-auto max-w-3xl p-6">Mini-app not found. <a className="underline" href="/hub">Back to Mini-App Store</a></div>;
  }
  return <HubModulePage moduleId={module as ModuleId} />;
}
