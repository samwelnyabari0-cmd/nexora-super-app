import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/account-deletion")({
  head: () => ({
    meta: [
      { title: "Account and Data Deletion | NEXORA" },
      {
        name: "description",
        content: "How to request deletion of your NEXORA account and associated personal data.",
      },
    ],
  }),
  component: AccountDeletionPage,
});

const requestHref =
  "mailto:nexoratech@gmail.com?subject=NEXORA%20account%20and%20data%20deletion%20request&body=Hello%20NEXORA%20Support%2C%0A%0AI%20request%20permanent%20deletion%20of%20my%20NEXORA%20account%20and%20associated%20personal%20data.%0A%0AAccount%20email%3A%20%5Benter%20the%20email%20used%20for%20NEXORA%5D%0AUsername%20(if%20known)%3A%20%5Boptional%5D%0A%0APlease%20confirm%20receipt%20and%20tell%20me%20if%20you%20need%20any%20additional%20information%20to%20verify%20ownership.%0A";

function AccountDeletionPage() {
  return (
    <main className="mx-auto min-h-[100dvh] w-full max-w-3xl px-4 py-10 text-foreground">
      <Link to="/" className="text-sm text-primary hover:underline">
        ← Back to NEXORA
      </Link>
      <header className="mt-7 border-b pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          NEXORA · Privacy controls
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Account and data deletion</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
          You can request permanent deletion of your NEXORA account and the personal data associated
          with it without reinstalling or signing in to the app.
        </p>
      </header>

      <section className="space-y-5 py-7 text-sm leading-7">
        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4">
          <h2 className="font-semibold">Before you submit</h2>
          <p className="mt-1 text-muted-foreground">
            Account deletion is permanent. Your profile, posts and account-owned uploads are
            intended to be deleted. Data that must be retained for a lawful reason, such as
            security, fraud prevention, disputes or financial recordkeeping, may be retained only as
            required and described in the applicable privacy notice.
          </p>
        </div>

        <section>
          <h2 className="text-lg font-semibold">How to request deletion</h2>
          <ol className="mt-2 list-decimal space-y-2 pl-5 text-muted-foreground">
            <li>
              Send the request using the button below, preferably from the email address registered
              to your NEXORA account.
            </li>
            <li>Include your NEXORA account email. A username is optional.</li>
            <li>
              Support may ask you to verify account ownership before processing the request. You do
              not need to reinstall the app.
            </li>
            <li>
              We will confirm receipt and communicate any lawful retention exceptions or additional
              steps needed to complete the request.
            </li>
          </ol>
        </section>

        <section>
          <h2 className="text-lg font-semibold">Request deletion by email</h2>
          <p className="mt-1 text-muted-foreground">
            The request opens an email addressed to NEXORA Support. Review the message and send it
            to submit your request.
          </p>
          <a
            href={requestHref}
            className="mt-4 inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-5 py-3 font-semibold text-primary-foreground transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            Email NEXORA to delete my account
          </a>
          <p className="mt-3 text-xs text-muted-foreground">
            Support contact:{" "}
            <a className="underline underline-offset-4" href="mailto:nexoratech@gmail.com">
              nexoratech@gmail.com
            </a>
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">Already signed in to NEXORA?</h2>
          <p className="mt-1 text-muted-foreground">
            You can also use the in-app permanent deletion control under Account settings →
            Security. Both paths are available to help you exercise your deletion rights.
          </p>
          <Link
            to="/account"
            className="mt-2 inline-block text-primary underline underline-offset-4"
          >
            Open account settings
          </Link>
        </section>

        <section className="border-t pt-5">
          <h2 className="font-semibold">Questions about personal data</h2>
          <p className="mt-1 text-muted-foreground">
            For access, correction, retention or other privacy requests, contact the same support
            address. See the{" "}
            <Link to="/privacy" className="text-primary underline underline-offset-4">
              identity-verification privacy notice
            </Link>{" "}
            for information about identity-document processing. See our{" "}
            <Link to="/privacy-policy" className="text-primary underline underline-offset-4">Privacy Policy</Link>,{" "}
            <Link to="/terms" className="text-primary underline underline-offset-4">Terms of Use</Link>,{" "}
            <Link to="/community-guidelines" className="text-primary underline underline-offset-4">Community Guidelines</Link>{" "}
            and <Link to="/child-safety" className="text-primary underline underline-offset-4">Child Safety Standards</Link>{" "}
            for other platform policies.
          </p>
        </section>
      </section>
      <footer className="border-t pt-5 text-xs text-muted-foreground">
        NEXORA · Account and data deletion request resource
      </footer>
    </main>
  );
}
