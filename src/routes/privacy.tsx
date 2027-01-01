import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Verification Privacy Notice | NEXORA" },
      { name: "description", content: "How NEXORA processes identity verification and age-assurance information." },
    ],
  }),
  component: VerificationPrivacyNotice,
});

function VerificationPrivacyNotice() {
  return (
    <main className="mx-auto min-h-screen w-full max-w-3xl px-4 py-10 text-foreground">
      <Link to="/" className="text-sm text-primary hover:underline">← Back to NEXORA</Link>
      <header className="mt-6 border-b pb-6">
        <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">NEXORA · Privacy</p>
        <h1 className="mt-2 text-3xl font-bold">Identity Verification Privacy Notice</h1>
        <p className="mt-3 text-sm text-muted-foreground">Version manual-kyc-v1 · Applies to people who submit identity documents for manual verification.</p>
      </header>

      <div className="space-y-7 py-7 text-sm leading-7">
        <section>
          <h2 className="text-lg font-semibold">1. Who is responsible</h2>
          <p><strong>Data controller:</strong> Samwel Nyabari, operating Nexora under the trading name S&amp;D Nex.</p>
          <p><strong>Privacy contact:</strong> <a className="text-primary underline" href="mailto:nexoratech@gmail.com">nexoratech@gmail.com</a>.</p>
          <p>S&amp;D Nex is stated as a trading name only; this notice does not claim that it is a registered company. No postal address is currently provided. Please use the email address above for privacy questions and requests.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">2. Information collected</h2>
          <p>For manual identity and age review, Nexora collects your full legal name, date of birth, selected document type, front and (where applicable) back images of your identity document, consent record, submission time, review decision, reviewer details and limited review notes. The form does not ask you to type your identity document number. Avoid adding unnecessary information to review notes.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">3. Why the information is used</h2>
          <p>Information is used to assess whether a document reasonably matches the applicant, assess age requirements (including 18+ requirements for certain financial features), help prevent impersonation and fraud, and maintain an auditable verification decision. Identity verification alone does not guarantee payouts, monetisation or marketplace access; separate account-standing and payout-destination checks apply.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">4. Storage and access</h2>
          <p>Identity document images are intended to be held in a private Cloudflare R2 bucket. Verification metadata and review records are held in Nexora's Supabase database. Access is intended to be restricted to authorised reviewers and protected server-side services. Document previews use short-lived access links. Cloudflare and Supabase may process or store information outside Kenya; details of provider locations and applicable transfer safeguards should be confirmed before KYC is enabled and can be requested using the privacy contact above.</p>
          <p>Nexora does not intend to make identity document images public or use them for advertising.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">5. Retention and deletion</h2>
          <p>The approved operational retention rule is to delete identity document images 90 days after the final verification decision (approval or rejection). If there is no final decision, this 90-day period has not started. A minimal verification and audit record may be retained where necessary for security, disputes, fraud prevention, legal obligations or accountability. Any retained record should be limited to what is necessary and should not include document images or full document numbers.</p>
          <p>Deletion is subject to lawful preservation requirements. An automated retention worker is configured to run hourly, process document images whose 90-day retention period has ended, record deletion outcomes, and retry failures. The worker's operation does not remove the need to investigate failed deletions or honour lawful preservation requirements.</p>
          <p>For requests to delete your NEXORA account and associated account data, use the <Link to="/account-deletion" className="text-primary underline underline-offset-4">public account and data deletion page</Link>.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">6. Your choices and rights</h2>
          <p>You may choose not to submit identity documents. Features that require identity or age verification may remain unavailable if you do not submit them. Subject to applicable law, you may request access to, correction of or deletion of your personal information, or raise an objection or complaint. Contact <a className="text-primary underline" href="mailto:nexoratech@gmail.com">nexoratech@gmail.com</a>. Some limited records may need to be retained where a lawful exception applies.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">7. Security</h2>
          <p>Nexora's intended safeguards include access controls, private object storage, short-lived document access links and restricted reviewer workflows. No online storage or transmission method can be guaranteed completely secure. Report suspected unauthorised access using the privacy contact above.</p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">8. Changes and legal review</h2>
          <p>This notice may be updated when the verification process or legal obligations change. Material changes should be explained before further collection, and consent records should identify the notice version accepted. This notice is an operational draft and is not legal advice or a representation that the process has been certified as compliant. It should be reviewed under Kenya's Data Protection Act and applicable regulations before live KYC collection.</p>
        </section>
      </div>
      <footer className="border-t pt-5 text-xs text-muted-foreground">NEXORA · Verification privacy notice · manual-kyc-v1</footer>
    </main>
  );
}
