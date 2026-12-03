import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { FreeEntertainmentLibrary } from "@/components/nexora/FreeEntertainmentLibrary";

export const Route = createFileRoute("/watch/$titleId")({
  component: WatchTitle,
});

function WatchTitle() {
  const { titleId } = Route.useParams();

  return (
    <main className="mx-auto w-full max-w-5xl space-y-4 px-3 py-4 sm:px-5">
      <Link to="/videos" className="inline-flex min-h-10 items-center gap-2 rounded-full border px-4 text-sm font-semibold hover:bg-muted">
        <ArrowLeft className="h-4 w-4" />
        Back to Movies & Episodes
      </Link>
      <FreeEntertainmentLibrary initialSelectedId={titleId} detailOnly />
    </main>
  );
}
