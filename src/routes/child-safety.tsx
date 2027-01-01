import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/child-safety")({
  head: () => ({
    meta: [
      { title: "Child Safety Standards | NEXORA" },
      { name: "description", content: "NEXORA's standards against child sexual exploitation and abuse." },
    ],
  }),
  component: ChildSafetyPage,
});

function ChildSafetyPage() {
  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-3xl px-4 py-8 text-foreground">
      <Link to="/" className="text-sm text-primary hover:underline">← Back to NEXORA</Link>
      <header className="mt-6 border-b pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">NEXORA · Trust & safety</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Child Safety Standards</h1>
        <p className="mt-3 text-sm text-muted-foreground">Version 1.0 · Last updated 1 January 2027</p>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">NEXORA prohibits child sexual exploitation and abuse across every feature, including profiles, posts, comments, private messages, groups, channels, livestreams and creator or merchant tools.</p>
      </header>
      <div className="space-y-7 py-7 text-sm leading-7 text-muted-foreground">
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">Zero tolerance for child sexual exploitation</h2>
          <p>Do not create, upload, request, possess, distribute, advertise, link to or facilitate child sexual abuse material (CSAM). Do not sexualise minors, groom or solicit children, engage in sextortion, facilitate trafficking, or use the service to arrange exploitation or abuse.</p>
          <p>Do not ask a child to move to another service, share intimate images, disclose private contact details or meet in person for a sexual or exploitative purpose.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">How to report an urgent concern</h2>
          <ol className="list-decimal space-y-2 pl-5">
            <li>Use the in-app report control on the account, content or conversation when available.</li>
            <li>For a child-safety concern or when the in-app report control is unavailable, email <a className="text-primary underline" href="mailto:nexoratech@gmail.com">nexoratech@gmail.com</a> with the relevant link, a short description and the word “URGENT CHILD SAFETY” in the subject.</li>
            <li>Do not download, copy, forward or attach suspected CSAM. Provide a URL or identifying details only where safe and lawful.</li>
            <li>If a child is in immediate danger, contact local emergency services or the relevant child-protection authority without waiting for a platform response.</li>
          </ol>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">Platform response principles</h2>
          <p>Reports involving suspected child exploitation should be treated as urgent. Appropriate actions may include restricting access to the reported material or account, preserving relevant records where lawful, escalating to competent child-protection or law-enforcement authorities when legally required or appropriate, and taking steps to prevent repeat abuse.</p>
          <p>Any review must protect the privacy and safety of the child, restrict access to sensitive evidence, and avoid unnecessary circulation of harmful material. NEXORA will not notify a suspected offender in a way that could increase risk to a child or compromise a lawful investigation.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">Reporting, blocking and prevention</h2>
          <p>Users should report suspected exploitation and block accounts that threaten, harass or solicit them. Adults must not use creator, messaging, livestream or community features to pursue sexual or exploitative contact with minors. Do not attempt to investigate suspected offenders yourself or publicly identify a child who may be a victim.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">Safety contact and operational transparency</h2>
          <p>Child-safety reports can be sent to <a className="text-primary underline" href="mailto:nexoratech@gmail.com">nexoratech@gmail.com</a>. The current public contact is an email channel; a dedicated staffed child-safety team, designated named contact, continuous monitoring coverage and response-time commitment have not been independently verified. NEXORA must establish and document those operational arrangements before representing them as available.</p>
          <p>These standards are not a substitute for compliance with applicable child-protection, online-safety, privacy and reporting laws in every jurisdiction where NEXORA operates.</p>
        </section>
      </div>
      <footer className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-5 text-xs text-muted-foreground">
        <Link to="/terms" className="underline">Terms of Use</Link>
        <Link to="/community-guidelines" className="underline">Community Guidelines</Link>
        <Link to="/account-deletion" className="underline">Account deletion</Link>
      </footer>
    </main>
  );
}
