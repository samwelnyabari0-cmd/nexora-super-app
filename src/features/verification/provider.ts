import type {
  VerificationCheckStatus,
  VerificationCheckType,
} from "./policy";

export type VerificationProviderName = "smile_id" | "sumsub";

export type VerificationSubjectKind = "person" | "business";

export type VerificationBusinessStructure =
  | "registered_company"
  | "sole_proprietor"
  | "individual_entrepreneur"
  | "partnership"
  | "cooperative"
  | "nonprofit_association"
  | "other_lawful_structure";

export type ProviderRoutingRequest = {
  subjectKind: VerificationSubjectKind;
  subjectCountry: string;
  businessCountry?: string;
  businessStructure?: VerificationBusinessStructure;
  requiredChecks: VerificationCheckType[];
  minimumAssuranceLevel: string;
};

export type HostedVerificationSessionRequest = ProviderRoutingRequest & {
  subjectReference: string;
  consentRecordId: string;
  externalCaseReference: string;
  returnUrl: string;
};

export type HostedVerificationSession = {
  provider: VerificationProviderName;
  providerCaseId: string;
  captureUrl: string;
  expiresAt: string;
};

export type NormalizedProviderCheck = {
  type: VerificationCheckType;
  status: VerificationCheckStatus;
  reasonCodes: string[];
  providerReference: string;
  completedAt: string | null;
};

export type VerifiedProviderWebhook = {
  provider: VerificationProviderName;
  eventId: string;
  eventType: string;
  providerCaseId: string;
  occurredAt: string;
};

/**
 * Provider adapters must verify the raw webhook signature before returning an
 * event. Raw request bodies and vendor payloads must not be persisted by this
 * interface; callers store only the verified event envelope and normalized
 * check results.
 */
export interface VerificationProviderAdapter {
  readonly provider: VerificationProviderName;

  supports(request: ProviderRoutingRequest): boolean;

  createHostedSession(
    request: HostedVerificationSessionRequest,
  ): Promise<HostedVerificationSession>;

  /** Fetch authoritative status from the provider API, not from webhook data. */
  fetchResults(providerCaseId: string): Promise<NormalizedProviderCheck[]>;

  /** Verify the provider signature against the exact raw body before parsing. */
  verifyWebhook(
    rawBody: Uint8Array,
    headers: Headers,
  ): Promise<VerifiedProviderWebhook>;

  cancelCase(providerCaseId: string): Promise<void>;
}
