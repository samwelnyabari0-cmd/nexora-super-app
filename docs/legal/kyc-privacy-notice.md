# Nexora Identity Verification Privacy Notice

**Version:** manual-kyc-v1  
**Effective date:** To be set before publication  
**Applies to:** Nexora users who submit identity documents for manual verification.

## 1. Who is responsible

- **Data controller:** Samwel Nyabari, operating Nexora under the trading name **S&D Nex**.
- **Privacy contact:** [nexoratech@gmail.com](mailto:nexoratech@gmail.com)

S&D Nex is identified here as an operating/trading name, not as a claim that it is a registered company. The data controller's appropriate postal or physical contact details must be confirmed and added before publication.

## 2. Information collected

For manual identity and age review, Nexora collects:
- Your full legal name;
- Your date of birth;
- The document type you select (for example, national identity card, passport or driver's licence);
- Images of the front and, where applicable, back of the document;
- Your consent record, submission time, review decision, reviewer, and limited review notes.

The manual KYC form does not ask you to type your identity document number. Do not include additional information in review notes unless it is necessary.

## 3. Why Nexora uses this information

Nexora uses the information to:
- Check that the submitted document reasonably matches the applicant;
- Assess whether the applicant meets an age requirement, including the 18+ requirement for eligible financial features;
- Prevent impersonation, fraud and misuse of financial or marketplace features;
- Record and audit the verification decision.

Identity verification alone does not guarantee access to payouts, monetisation or the Creator Marketplace. Those features have separate eligibility and account-safety checks.

## 4. Who can access it

Identity document images are intended to be stored in a private Cloudflare R2 bucket. Verification metadata and review records are stored in Nexora's Supabase database. Access to documents is restricted to authorised Nexora reviewers and protected server-side services. Document previews use short-lived access links.

Cloudflare and Supabase may process or store information in locations outside Kenya. The data controller must confirm the applicable provider locations and contractual safeguards and provide further transfer information on request.

Nexora does not intend to make identity document images public or use them for advertising.

## 5. Retention and deletion

Nexora's approved operational retention rule is to delete identity document images **90 days after the final verification decision** (approval or rejection). If no final decision has been made, the 90-day period has not started.

Nexora may retain a minimal verification and audit record after the images are deleted where necessary for security, dispute handling, fraud prevention, legal obligations or accountability. The retained record should avoid retaining document images or full document numbers and should be limited to the minimum necessary information.

Deletion is subject to any lawful preservation requirement. Nexora should record deletion outcomes and investigate failed or orphaned-object deletions.

## 6. Your choices and rights

You may choose not to submit identity documents. If you do not submit them, features that require identity or age verification may remain unavailable.

Subject to applicable law, you may request access to, correction of, or deletion of your personal information, or raise an objection or complaint. Contact the privacy contact listed in Section 1. The data controller may need to retain limited records where a lawful exception applies.

## 7. Security

Nexora uses access controls, private object storage, short-lived document access links and restricted reviewer workflows as safeguards. No online storage or transmission method can be guaranteed completely secure. Suspected unauthorised access should be reported using the privacy contact above.

## 8. Changes

Nexora may update this notice when its verification process or legal obligations change. Material changes should be explained before further collection, and consent records should identify the notice version accepted.

---

**Publication gate:** This draft now identifies Samwel Nyabari as the individual data controller, S&D Nex as the operating/trading name, and nexoratech@gmail.com as the privacy contact. Before enabling live KYC submissions, confirm and add the data controller's appropriate postal or physical contact details, confirm provider locations and international-transfer disclosures, publish this notice at a user-accessible URL, and ensure the KYC form links to that exact published version. This template is an operational draft, not a legal opinion or a substitute for review under Kenya's Data Protection Act and applicable regulations.
