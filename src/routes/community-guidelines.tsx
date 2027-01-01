import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/community-guidelines")({
  head: () => ({
    meta: [
      { title: "Community Guidelines | NEXORA" },
      { name: "description", content: "Safety and conduct standards for the NEXORA community." },
    ],
  }),
  component: CommunityGuidelinesPage,
});

const groups = [
  { title: "Protect people", items: ["No threats, stalking, doxxing, targeted harassment or encouragement of violence.", "No hate-based attacks or dehumanising abuse targeting protected or vulnerable groups.", "No non-consensual intimate imagery, sexual exploitation or sharing private images without permission."] },
  { title: "Protect children", items: ["Never create, request, store, share, promote or link to child sexual abuse material.", "No grooming, sexualisation of minors, sextortion, trafficking, child endangerment or attempts to move minors into unsafe private contact.", "Do not expose children to age-inappropriate sexual, violent or exploitative content."] },
  { title: "Be authentic", items: ["No impersonation, fake identities used to deceive, coordinated inauthentic behaviour or manipulated engagement.", "No scams, phishing, malware, fraudulent giveaways, deceptive promotions or undisclosed paid endorsements where disclosure is required.", "Do not misrepresent products, creator earnings, fundraising, medical claims or financial opportunities."] },
  { title: "Respect rights and privacy", items: ["Only upload content you own or have permission to use.", "Do not publish private contact details, precise location information or personal records without a lawful basis and permission.", "Respect copyright, trademarks, privacy, publicity and other legal rights."] },
  { title: "Keep the platform usable", items: ["No spam, repetitive mass posting, automated scraping, service disruption or attempts to bypass safety and rate limits.", "Do not manipulate ads, sponsored placements, creator commissions, subscriptions, gifts or payment systems.", "Do not sell prohibited goods or use NEXORA to facilitate illegal activity."] },
];

function CommunityGuidelinesPage() {
  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-3xl px-4 py-8 text-foreground">
      <Link to="/" className="text-sm text-primary hover:underline">← Back to NEXORA</Link>
      <header className="mt-6 border-b pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">NEXORA · Trust & safety</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Community Guidelines</h1>
        <p className="mt-3 text-sm text-muted-foreground">Version 1.0 · Last updated 1 January 2027</p>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">These standards apply to posts, comments, profiles, stories, livestreams, messages, channels, creator campaigns, shops and other user-generated content on NEXORA.</p>
      </header>
      <div className="space-y-7 py-7">
        {groups.map((group, index) => (
          <section key={group.title} className="space-y-2">
            <h2 className="text-lg font-semibold">{index + 1}. {group.title}</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-7 text-muted-foreground">
              {group.items.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </section>
        ))}
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">How to report and protect yourself</h2>
          <p className="text-sm leading-7 text-muted-foreground">Use the report control on the relevant content, account or conversation when available. You can block an account from a post or from Settings. Blocking hides that account's posts from your Home, Reels and Videos feeds and prevents new direct messages, but does not yet prevent every interaction on profile or comment surfaces. Existing messages and copies already downloaded may remain. Muting only changes feed visibility. Keep relevant URLs, dates and evidence when reporting a serious concern. Do not repost harmful material as evidence.</p>
          <p className="text-sm leading-7 text-muted-foreground">If a report control is unavailable or you need to report a serious safety issue, email <a className="text-primary underline" href="mailto:nexoratech@gmail.com">nexoratech@gmail.com</a> with the link, a concise description and the action requested. For immediate danger, contact local emergency services or the relevant protection authority first.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Review and enforcement</h2>
          <p className="text-sm leading-7 text-muted-foreground">NEXORA may remove content, limit features or distribution, suspend monetisation, preserve records where lawful, or suspend accounts. Decisions may consider severity, context, repetition, risk to a person and applicable law. You may contact support to request review where appropriate.</p>
          <p className="text-sm leading-7 text-muted-foreground">These published standards describe the rules and intended reporting routes. They do not by themselves establish moderator staffing levels, continuous monitoring, automated detection coverage or guaranteed response times. Those operational capabilities must be separately implemented and verified.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Appeals and questions</h2>
          <p className="text-sm leading-7 text-muted-foreground">For an appeal or policy question, email <a className="text-primary underline" href="mailto:nexoratech@gmail.com">nexoratech@gmail.com</a>. Include the affected content or account reference and any context you want considered. Do not send identity documents or sensitive personal information unless support explains a secure, necessary process.</p>
        </section>
      </div>
      <footer className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-5 text-xs text-muted-foreground">
        <Link to="/terms" className="underline">Terms of Use</Link>
        <Link to="/child-safety" className="underline">Child Safety Standards</Link>
        <Link to="/account-deletion" className="underline">Account deletion</Link>
      </footer>
    </main>
  );
}
