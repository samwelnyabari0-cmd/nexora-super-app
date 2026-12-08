export function assertCampaignAcceptsApplications(
  status: string,
  visibility: string,
  applicationDeadline: string | null,
  now = Date.now(),
): void {
  if (status !== "published" || visibility !== "public") {
    throw new Error("This campaign is not accepting public applications.");
  }
  if (applicationDeadline && new Date(applicationDeadline).getTime() <= now) {
    throw new Error("The application deadline has passed.");
  }
}

export function assertInvitationCanBeAnswered(
  status: string,
  expiresAt: string | null,
  now = Date.now(),
): void {
  if (status !== "pending") throw new Error("This invitation is no longer awaiting your response.");
  if (expiresAt && new Date(expiresAt).getTime() <= now) throw new Error("This invitation has expired.");
}

export function assertApplicationCanBeReviewed(status: string): void {
  if (!["submitted", "shortlisted"].includes(status)) {
    throw new Error("This application cannot be reviewed.");
  }
}
