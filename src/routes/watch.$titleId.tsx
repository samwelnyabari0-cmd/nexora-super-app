import { createFileRoute } from "@tanstack/react-router";
import { FreeEntertainmentLibrary } from "@/components/nexora/FreeEntertainmentLibrary";

export const Route = createFileRoute("/watch/$titleId")({
  component: WatchTitle,
});

function WatchTitle() {
  const { titleId } = Route.useParams();

  return (
    <main className="mx-auto w-full max-w-5xl px-3 py-4 sm:px-5">
      <FreeEntertainmentLibrary initialSelectedId={titleId} detailOnly />
    </main>
  );
}
