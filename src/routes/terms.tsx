import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of Use | NEXORA" },
      { name: "description", content: "Terms governing access to and use of NEXORA." },
    ],
  }),
  component: TermsPage,
});

function PolicySection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="space-y-2 text-sm leading-7 text-muted-foreground">{children}</div>
    </section>
  );
}

function TermsPage() {
  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-3xl px-4 py-8 text-foreground">
      <Link to="/" className="text-sm text-primary hover:underline">← Back to NEXORA</Link>
      <header className="mt-6 border-b pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">NEXORA · Platform terms</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Terms of Use</h1>
        <p className="mt-3 text-sm text-muted-foreground">Version 1.0 · Last updated 1 January 2027</p>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">These terms explain the rules for using NEXORA's social, messaging, video, creator and commerce features. Please read them before using the service.</p>
      </header>
      <div className="space-y-7 py-7">
        <PolicySection title="1. Who operates NEXORA">
          <p>NEXORA is operated by Samwel Nyabari using the trading name S&amp;D Nex. The contact for account, privacy and service questions is <a className="text-primary underline" href="mailto:nexoratech@gmail.com">nexoratech@gmail.com</a>.</p>
          <p>These terms are a product policy statement and should be reviewed by a qualified lawyer for the jurisdictions where NEXORA operates.</p>
        </PolicySection>
        <PolicySection title="2. Eligibility and accounts">
          <p>You must meet the minimum age and legal-capacity requirements that apply where you live. Some features, including identity verification, creator earnings and payouts, may have additional age, identity, location and eligibility requirements.</p>
          <p>Provide accurate account information, protect your sign-in credentials, keep recovery details current and promptly report suspected account compromise. You are responsible for activity carried out through your account, except where applicable law provides otherwise.</p>
          <p>Do not impersonate another person, create accounts to evade enforcement, or use another person's identity or payment details without authorisation.</p>
        </PolicySection>
        <PolicySection title="3. Your content and our limited service licence">
          <p>You retain ownership of content you create or lawfully upload. You give NEXORA a non-exclusive, worldwide, royalty-free licence to host, store, reproduce, process, transcode, display, distribute and technically adapt that content only as reasonably necessary to operate, secure, improve and promote the features you choose to use, subject to your audience and privacy settings.</p>
          <p>This licence ends when the content is deleted from active service systems, except for limited copies retained in backups, dispute records, security logs or where the law requires retention. You confirm that you have the rights and permissions needed to upload the content and grant this licence.</p>
          <p>Do not upload confidential information, personal data about others, music, video, photographs or other material unless you have a lawful basis and the required permissions.</p>
        </PolicySection>
        <PolicySection title="4. Acceptable use and safety">
          <p>You may not use NEXORA to distribute illegal content, child sexual abuse material, threats, targeted harassment, hateful abuse, non-consensual intimate imagery, scams, malware, deceptive impersonation, spam, artificial engagement, or content that infringes another person's rights.</p>
          <p>You must not exploit, groom, sexualise, endanger or solicit minors; facilitate violence or exploitation; manipulate monetisation or advertising systems; interfere with platform security; scrape or access data without permission; or circumvent account, rate, payment or safety controls.</p>
          <p>Read the <Link to="/community-guidelines" className="text-primary underline">Community Guidelines</Link> and <Link to="/child-safety" className="text-primary underline">Child Safety Standards</Link>. Use in-app reporting and blocking controls where available. For urgent safety concerns, contact the relevant emergency or child-protection authority as well as NEXORA.</p>
        </PolicySection>
        <PolicySection title="5. Moderation and enforcement">
          <p>NEXORA may review reports and available signals, remove or restrict content, limit reach or features, suspend monetisation, preserve relevant records, or suspend and terminate accounts where reasonably necessary to protect users, comply with law, enforce these terms or respond to credible safety risks.</p>
          <p>Enforcement may be automated, human-reviewed or a combination. We may restrict access immediately where a serious or urgent risk requires it. Where appropriate and lawful, you may contact support to request a review of an enforcement decision. Do not assume every report receives an immediate individual response.</p>
        </PolicySection>
        <PolicySection title="6. Purchases, subscriptions and creator earnings">
          <p>Prices, billing periods, renewal terms, cancellation steps, applicable taxes and refund conditions must be shown at the point of purchase. Subscription benefits depend on the plan and may change prospectively with notice where required by law.</p>
          <p>Digital goods and app features are sold through the payment method presented in the relevant app store or eligible checkout. Physical goods and merchant orders may use separate payment methods. A payment receipt does not by itself establish that a creator payout, refund or merchant settlement has completed.</p>
          <p>Creator earnings, commissions, fees, eligibility, identity checks, reserves, chargebacks and payout timing are governed by the applicable product terms shown in the relevant earning or checkout flow. Never share payment passwords, one-time codes or full card credentials with another user.</p>
        </PolicySection>
        <PolicySection title="7. Intellectual property and complaints">
          <p>If you believe content on NEXORA infringes your copyright, trademark, privacy or other rights, email <a className="text-primary underline" href="mailto:nexoratech@gmail.com">nexoratech@gmail.com</a> with the content URL, a description of the right involved, your contact details and the action requested. Include enough information for us to identify the material. Knowingly false complaints may create legal liability.</p>
        </PolicySection>
        <PolicySection title="8. Availability, third-party services and security">
          <p>NEXORA depends on networks, devices and third-party providers. Features may be unavailable, delayed or changed for maintenance, security, legal or operational reasons. We do not promise uninterrupted service, zero loading time, permanent storage or compatibility with every device.</p>
          <p>Do not attempt to bypass security controls or interfere with the service. Report suspected vulnerabilities responsibly to the support address and do not access other users' data.</p>
        </PolicySection>
        <PolicySection title="9. Account suspension, closure and deletion">
          <p>You may stop using NEXORA and request account deletion through in-app settings or the public <Link to="/account-deletion" className="text-primary underline">account deletion page</Link>. Some information may be retained where required for legal compliance, fraud prevention, security, disputes or financial records. Deletion timing and exceptions are described in the applicable privacy information.</p>
          <p>We may suspend or terminate access for serious or repeated violations, security risks, legal requirements or misuse of the service. Where appropriate and lawful, we will provide information about the reason and available review route.</p>
        </PolicySection>
        <PolicySection title="10. Liability and applicable law">
          <p>Nothing in these terms excludes a consumer right or liability that cannot lawfully be excluded. To the extent permitted by law, NEXORA is provided on an availability basis and we are not responsible for indirect losses caused by factors outside our reasonable control. These terms do not remove rights available under the laws that apply to you.</p>
          <p>Questions or complaints may be sent to <a className="text-primary underline" href="mailto:nexoratech@gmail.com">nexoratech@gmail.com</a>. Any governing-law or dispute-resolution clause must be interpreted consistently with mandatory consumer and data-protection law.</p>
        </PolicySection>
        <PolicySection title="11. Updates">
          <p>We may update these terms as the service changes. We will update the version and date on this page and provide additional notice or obtain renewed agreement when required. Continued use does not override any mandatory requirement to obtain explicit consent.</p>
        </PolicySection>
      </div>
      <footer className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-5 text-xs text-muted-foreground">
        <Link to="/privacy-policy" className="underline">Privacy Policy</Link>
        <Link to="/community-guidelines" className="underline">Community Guidelines</Link>
        <Link to="/child-safety" className="underline">Child Safety</Link>
        <Link to="/privacy" className="underline">Identity privacy notice</Link>
        <Link to="/account-deletion" className="underline">Account deletion</Link>
      </footer>
    </main>
  );
}
