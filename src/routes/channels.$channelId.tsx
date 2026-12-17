import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ChannelDetail } from "@/components/nexora/ChannelDetail";
export const Route = createFileRoute("/channels/$channelId")({
  validateSearch: (search: Record<string, unknown>) => ({ invite: typeof search.invite === "string" ? search.invite : "" }),
  head: () => ({ meta: [{ title: "Channel — NEXORA" }] }),
  component: ChannelRoute,
});
function ChannelRoute() {
  const { channelId } = Route.useParams();
  const { invite } = Route.useSearch();
  const navigate = useNavigate();
  return <ChannelDetail channelId={channelId} invite={invite} onBack={() => void navigate({ to: "/channels" })} />;
}
