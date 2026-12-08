import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/nexora/ui";
import { Button } from "@/components/ui/button";
import { BusinessSuite } from "@/components/nexora/BusinessSuite";

export const Route = createFileRoute("/business-suite")({
  head: () => ({ meta: [{ title: "Business Suite — NEXORA" }] }),
  component: BusinessSuitePage,
});

function BusinessSuitePage() {
  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <div className="flex items-center gap-3">
        <Button asChild variant="outline" size="icon">
          <Link to="/profile-settings" aria-label="Back to profile settings"><ArrowLeft className="h-4 w-4" /></Link>
        </Button>
        <PageHeader title="Business Suite" subtitle="Commerce, customers, campaigns and business operations." />
      </div>
      <BusinessSuite />
    </div>
  );
}
