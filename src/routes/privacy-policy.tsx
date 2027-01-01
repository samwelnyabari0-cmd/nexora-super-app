import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/privacy-policy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy | NEXORA" },
      { name: "description", content: "How NEXORA collects, uses, shares and protects personal information." },
    ],
  }),
  component: PrivacyPolicyPage,
});

function PrivacyPolicyPage() {
  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-3xl px-4 py-8 text-foreground">
      <Link to="/" className="text-sm text-primary hover:underline">← Back to NEXORA</Link>
      <header className="mt-6 border-b pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">NEXORA · Privacy</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Privacy Policy</h1>
        <p className="mt-3 text-sm text-muted-foreground">Version 1.0 · Last updated 1 January 2027</p>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">This notice explains the personal information NEXORA processes when you use the social, messaging, media, creator, marketplace and payment features. Feature availability and providers can vary by country and configuration.</p>
      </header>
      <div className="space-y-7 py-7 text-sm leading-7 text-muted-foreground">
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">1. Who is responsible for your information</h2>
          <p>NEXORA is operated by Samwel Nyabari using the trading name S&amp;D Nex. For privacy questions or requests, contact <a className="text-primary underline" href="mailto:nexoratech@gmail.com">nexoratech@gmail.com</a>.</p>
          <p>This notice should be read with our <Link to="/terms" className="text-primary underline">Terms of Use</Link>, <Link to="/community-guidelines" className="text-primary underline">Community Guidelines</Link> and <Link to="/child-safety" className="text-primary underline">Child Safety Standards</Link>.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">2. Information we process</h2>
          <ul className="list-disc space-y-2 pl-5">
            <li><strong className="text-foreground">Account and profile information:</strong> sign-in identifiers, email address, phone number where supplied or verified, display name, handle, avatar, biography, account type, profile settings and account status.</li>
            <li><strong className="text-foreground">Content and communications:</strong> posts, photos, videos, stories, comments, captions, channel and group content, direct messages, attachments, support requests and related timestamps or delivery information.</li>
            <li><strong className="text-foreground">Device and service information:</strong> IP/network information received by service infrastructure, browser/device details, app diagnostics, security events, service logs and notification preferences.</li>
            <li><strong className="text-foreground">Push notification data:</strong> browser push endpoint and subscription keys when you explicitly enable browser notifications. You can disable push notifications in settings or browser permissions.</li>
            <li><strong className="text-foreground">Safety preferences:</strong> account IDs you block and creator IDs you mute, so NEXORA can apply your safety choices across supported feeds and messaging.</li>
            <li><strong className="text-foreground">Payments and commerce:</strong> order and subscription records, transaction references, amounts, currencies, payment status, payment channel, fee records, merchant/creator identifiers and payout eligibility information. Payment providers handle checkout credentials through their own checkout systems.</li>
            <li><strong className="text-foreground">Location:</strong> precise device location is accessed only when you choose a location feature and grant browser permission. A one-time location can be sent in a chat; live sharing is designed for 15 minutes or 1 hour and can be stopped by you. Place searches may send the search text or selected search area to map providers.</li>
            <li><strong className="text-foreground">AI feature inputs:</strong> when you choose an AI feature, the text or audio needed for that request is sent to the AI provider. NEXORA records limited job metadata such as operation, input size and status. The server-side transcription job record is not intended to store the raw audio or transcript; you may choose to save generated captions or other output in your own project.</li>
            <li><strong className="text-foreground">Offline data:</strong> saved media, thumbnails, drafts, feed snapshots and related app data may be stored on your device using browser storage, IndexedDB, Cache Storage and the service worker so supported features can work offline.</li>
          </ul>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">3. Identity verification information</h2>
          <p>NEXORA's manual identity-verification feature is currently paused for new submissions in production while privacy and retention safeguards are completed. When available, it may process government ID images, document type, legal name, date of birth, verification category and consent for manual identity and age review. Documents are intended to be stored in a restricted private Cloudflare R2 bucket; verification metadata and review records are held in the NEXORA database.</p>
          <p>The separate <Link to="/privacy" className="text-primary underline">Identity Verification Privacy Notice</Link> describes the specific retention rule: document images are scheduled for deletion 90 days after the final verification decision, while a minimal audit record may be retained where necessary for security, disputes, fraud prevention or legal obligations. New submissions remain unavailable until the production feature is enabled.</p>
          <p>Do not email identity documents or send them in a chat. Use only an in-app verification flow when it is visibly enabled. The separate <Link to="/privacy" className="text-primary underline">identity-verification privacy notice</Link> describes the manual review flow.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">4. How we use information</h2>
          <ul className="list-disc space-y-2 pl-5">
            <li>Create and secure accounts, authenticate users and maintain account settings.</li>
            <li>Host, deliver and process content, messages, calls, channels, media playback and offline features.</li>
            <li>Personalise feed ordering, search, recommendations, creator discovery and relevant sponsored placements using content and interaction signals.</li>
            <li>Process purchases, subscriptions, merchant orders, creator earnings, refunds, fraud checks and financial records.</li>
            <li>Provide optional AI features, captions, transcription, translation, summaries and editing assistance when you choose to use them.</li>
            <li>Send notifications you enable, respond to support requests, investigate reports and enforce safety policies.</li>
            <li>Apply block and mute choices, hide blocked accounts from supported feeds and prevent new direct messages between blocked accounts.</li>
            <li>Detect abuse, protect platform integrity, troubleshoot errors, comply with legal obligations and resolve disputes.</li>
          </ul>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">5. Service providers and sharing</h2>
          <p>NEXORA uses service providers to operate the features you request. Depending on the feature and configuration, these may include:</p>
          <ul className="list-disc space-y-2 pl-5">
            <li><strong className="text-foreground">Supabase:</strong> authentication, database, application records and supported storage services.</li>
            <li><strong className="text-foreground">Vercel:</strong> application hosting, server functions, delivery and operational logs.</li>
            <li><strong className="text-foreground">Cloudflare:</strong> R2 object storage and Stream media delivery for supported uploads and playback.</li>
            <li><strong className="text-foreground">Paystack:</strong> payment initiation, verification and transaction processing. Safaricom M-Pesa services may be used for specific payment or payout flows where enabled.</li>
            <li><strong className="text-foreground">Geoapify and Google Maps:</strong> place search, geocoding or map display when you use map features.</li>
            <li><strong className="text-foreground">Groq:</strong> optional AI text and audio processing when you explicitly start an AI task.</li>
            <li><strong className="text-foreground">hCaptcha:</strong> abuse prevention on supported authentication flows.</li>
            <li><strong className="text-foreground">Browser push services:</strong> delivery of notifications after you grant permission and subscribe.</li>
          </ul>
          <p>We also share information with the people and businesses you choose to interact with: public posts may be visible to the selected audience; messages and shared locations are delivered to the recipients or group you select; merchants receive information needed to fulfil orders; and creators or campaign partners receive the information needed to deliver a transaction or campaign.</p>
          <p>We may disclose information when required by law, to respond to valid legal requests, protect users, investigate fraud or protect NEXORA's rights and security. We do not publish private account information as part of a public profile response unless it is intended to be public or is needed for the feature you requested.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">6. Messages, calls and encryption</h2>
          <p>NEXORA processes messages and call information to deliver communications, support moderation and protect the service. NEXORA does not currently claim WhatsApp- or Signal-style end-to-end encryption for direct messages, groups or calls. Do not assume that only you and the intended recipient can access information you send through these features.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">7. Location and notifications</h2>
          <p>Location sharing is optional and requires device permission. Live location sessions have a defined 15-minute or 1-hour duration and can be stopped. If permission is denied or revoked, location features may not work. Push notifications are optional; disabling them prevents future browser push delivery but does not delete messages or notifications already stored in your account.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">8. Storage, retention and deletion</h2>
          <p>We keep account and service information while it is needed to provide the service, maintain security, resolve disputes, complete transactions or meet legal obligations. Transaction, fraud-prevention, security and audit records may be retained where required even after an account deletion request. Backup copies may take time to expire. Offline media and drafts stored on a device may remain on that device until removed or browser storage is cleared.</p>
          <p>NEXORA is still completing a category-by-category retention schedule and processor inventory. This notice does not promise a fixed deletion period for every data type. We will update it as those schedules and operational arrangements are finalised.</p>
          <p>You can request account deletion in the app or through the public <Link to="/account-deletion" className="text-primary underline">account deletion page</Link>. Deleting your account does not automatically erase copies other users have already downloaded or information that must lawfully be retained.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">9. International processing and security</h2>
          <p>Our infrastructure and service providers may process information in countries outside the country where you live. Where required, NEXORA will use appropriate contractual, technical or legal safeguards for cross-border processing.</p>
          <p>We use access controls and security measures appropriate to the service, including server-side handling of payment and storage credentials. No internet service or storage method can be guaranteed completely secure. Please use a strong, unique password and report suspected account compromise promptly.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">10. Your choices and rights</h2>
          <ul className="list-disc space-y-2 pl-5">
            <li>Review and update profile information and privacy settings in the app.</li>
            <li>Choose the audience for content where the feature provides audience controls.</li>
            <li>Stop live location sharing and revoke location permission in your device settings.</li>
            <li>Disable browser push notifications in NEXORA settings or browser permissions.</li>
            <li>Review or change blocked accounts in Settings. Blocking hides their posts from Home, Reels and Videos and prevents new direct messages; it does not yet prevent every interaction on profile or comment surfaces, remove old messages or erase copies already downloaded.</li>
            <li>Request access, correction or deletion of personal information by emailing <a className="text-primary underline" href="mailto:nexoratech@gmail.com">nexoratech@gmail.com</a>.</li>
          </ul>
          <p>We may need to verify your identity before responding to a privacy request. Your rights depend on the data-protection laws that apply to you.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">11. Children and young people</h2>
          <p>NEXORA prohibits child sexual exploitation and abuse. The service is not intended for anyone below the minimum age permitted by the laws that apply to them. Some features, including creator payouts and identity checks, have additional adult-only eligibility requirements. If you believe a child has provided personal information inappropriately, contact <a className="text-primary underline" href="mailto:nexoratech@gmail.com">nexoratech@gmail.com</a> and see our <Link to="/child-safety" className="text-primary underline">Child Safety Standards</Link>.</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-foreground">12. Changes and contact</h2>
          <p>We may update this notice as features, providers and legal requirements change. The version and update date will appear at the top of this page. For questions, requests or complaints, contact <a className="text-primary underline" href="mailto:nexoratech@gmail.com">nexoratech@gmail.com</a>.</p>
          <p>This is the current product privacy notice, not a substitute for jurisdiction-specific legal advice. Before general Play Store release, NEXORA must finish its data-retention schedule, full SDK/data-sharing inventory and Play Console Data Safety declaration, and obtain appropriate legal review.</p>
        </section>
      </div>
      <footer className="flex flex-wrap gap-x-4 gap-y-2 border-t pt-5 text-xs text-muted-foreground">
        <Link to="/terms" className="underline">Terms of Use</Link>
        <Link to="/community-guidelines" className="underline">Community Guidelines</Link>
        <Link to="/child-safety" className="underline">Child Safety</Link>
        <Link to="/privacy" className="underline">Identity verification notice</Link>
        <Link to="/account-deletion" className="underline">Account deletion</Link>
      </footer>
    </main>
  );
}
