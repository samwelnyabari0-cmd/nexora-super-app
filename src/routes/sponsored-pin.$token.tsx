import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/nexora/ui";
import { useSession } from "@/lib/session";
import { recordSponsoredPinClick } from "@/lib/sponsored-pin.functions";

export const Route = createFileRoute("/sponsored-pin/$token")({
  head: () => ({ meta: [{ title: "Sponsored Pin — NEXORA" }] }),
  component: SponsoredPinReferralPage,
});

function SponsoredPinReferralPage() {
  const { token } = Route.useParams();
  const { user, ready } = useSession();
  const navigate = useNavigate();
  const recordClick = useServerFn(recordSponsoredPinClick);
  const started = useRef(false);
  const [message, setMessage] = useState("Checking this promoter link…");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!ready || !user?.id || started.current) return;
    started.current = true;
    setMessage("Recording your visit securely…");

    let deviceId = localStorage.getItem("nexora.attribution-device-id");
    if (!deviceId || !/^[0-9a-f-]{36}$/i.test(deviceId)) {
      deviceId = crypto.randomUUID();
      localStorage.setItem("nexora.attribution-device-id", deviceId);
    }

    void recordClick({ data: { token, deviceId } })
      .then((result) => {
        if (!result.success) throw new Error(result.error ?? "This promoter link could not be verified.");
        if (!result.ownerId || !result.postId) throw new Error("The promoted post is no longer available.");
        return navigate({
          to: "/profile/id/$userId",
          params: { userId: result.ownerId },
          search: { post: result.postId },
        });
      })
      .catch((error) => {
        setFailed(true);
        setMessage(error instanceof Error ? error.message : "This promoter link could not be verified.");
      });
  }, [ready, user?.id, token, recordClick, navigate]);

  if (!ready || (user?.id && !failed)) {
    return <main className="mx-auto flex min-h-[60vh] max-w-lg items-center justify-center p-5"><Panel className="w-full space-y-3 text-center"><Loader2 className="mx-auto h-7 w-7 animate-spin text-primary" /><p className="font-semibold">{message}</p><p className="text-xs text-muted-foreground">Verified visits are recorded once per promoter and visitor. Self-clicks do not qualify.</p></Panel></main>;
  }

  if (!user?.id) {
    return <main className="mx-auto flex min-h-[60vh] max-w-lg items-center justify-center p-5"><Panel className="w-full space-y-3 text-center"><AlertCircle className="mx-auto h-7 w-7 text-primary" /><h1 className="text-lg font-bold">Sign in to continue</h1><p className="text-sm text-muted-foreground">Sign in to Nexora to open this creator post. Eligible visits are counted only after account and campaign checks.</p><Button asChild className="w-full"><Link to="/auth">Sign in</Link></Button><Button asChild variant="outline" className="w-full"><Link to="/explore">Back to Explore</Link></Button></Panel></main>;
  }

  return <main className="mx-auto flex min-h-[60vh] max-w-lg items-center justify-center p-5"><Panel className="w-full space-y-3 text-center"><AlertCircle className="mx-auto h-7 w-7 text-destructive" /><h1 className="font-bold">Link unavailable</h1><p className="text-sm text-muted-foreground">{message}</p><Button asChild className="w-full"><Link to="/explore">Explore Nexora</Link></Button></Panel></main>;
}
