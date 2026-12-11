# CyberShield Exchange frontend build analysis

## GuideLines

1. Analyze all provided repository documentation, including [frontend/README.md](README.md), before planning development.
2. Review [OpenCTI](https://github.com/OpenCTI-Platform/opencti) and [MISP](https://www.misp-project.org/) for the basic structure of their application UI and UX. Preserve an original CyberShield design.
3. Explain the application's purpose and identify every documented user role.
4. Identify functional modules, required pages, relationships between pages, and reusable UI components.
5. Describe the expected user workflows and API integration requirements.
6. Put endpoints and required request bodies in a separate section.
7. Identify missing information, conflicting requirements, and technical challenges. Leave unresolved business rules explicit.
8. Save the structured analysis in this separate document. This phase is documentation only.

## 1. Purpose and scope

CyberShield Exchange is a consortium workspace for organizations to share sanitized indicators of compromise (IOCs), investigate related activity as a campaign, and receive actionable warnings. An IOC is the submitted observable. A submission is the processing record for that IOC. A campaign groups related indicators with evidence. A warning communicates a campaign's relevance and recommended defensive actions to a target sector. A receipt records the Cardano commitment associated with a submission.

The [root README](../README.md) controls architecture and scope. It places Cardano anchoring before campaign correlation and names reputation as a system capability. Apply the explicit privacy rules in section 10 to the submission and anchoring boundary. The frontend displays backend-reported stages, the Midnight verification outcome, and the Cardano transaction reference. The root README takes precedence where the [revised implementation plan](../cybershield_implementation_plan.md) gives a different orchestration order.

The [frontend README](README.md) supplements the root README with account and profile screens, admin indicator search, activity, and submission monitoring. The implementation plan describes the three-company demo, explainable graph, live warnings, and receipt links. The root README's mention of reputation does not provide a frontend workflow or API for it.

### Source review

| Source | What it establishes |
| --- | --- |
| [Root README](../README.md) and [implementation plan](../cybershield_implementation_plan.md) | The root README controls architecture and scope. The implementation plan supplies track responsibilities, service routes, delivery details, and the three-company acceptance scenario where compatible. |
| [Frontend README](README.md) | Supplementary frontend capabilities and routes, subject to the clarifications in section 10. |
| [Backend](../backend/README.md), [AI engine](../ai-engine/README.md), [Midnight](../contracts-midnight/README.md), and [Cardano](../contracts-cardano/README.md) track READMEs | Service ownership, proof and anchoring responsibilities, and evidence generation. |
| [Shared schemas](../schemas/README.md) | Stage records for IOCs, submissions, receipts, campaigns, and warnings. Browser request and response contracts still need to be agreed. |
| [System requirements](../REQUIREMENTS.md), [wallet setup](../wallets/README.md), and [ADRs](../docs/adr/README.md) | Tooling, development credentials, and the process for recording architecture decisions. The listed ADR defines the decision process. |

## 2. Roles and access

| Actor | Documented access and responsibilities |
| --- | --- |
| Company analyst | Receives an admin-created account with a company sector assigned at registration. Signs in with username and password, changes the initial password on first login, and can later update permitted profile information. Submits sanitized IOCs through proof-only intake and can track them using the authorized tracking flow. Receives notifications for warnings addressed to the user and investigates authorized campaigns and receipts. |
| Platform administrator | Signs in and manages their own profile. Registers new users, assigns the company sector during registration, and triggers first-login invitations. Inspects consortium activity, indicators, submission states, campaigns, and the log of created warnings. An admin with a valid Midnight proof can submit through the same proof-only intake. The first admin is provisioned through deployment setup per the frontend README. |
| Unauthenticated visitor | Can sign in or follow a valid first-login invitation. A client can send a submission using a valid Midnight proof without an account session. The product has two application roles. |
| Demo participant | Uses the simulated bank, telco, and hospital contexts in the documented demo. These are company contexts using the analyst workflow. |

The plan also refers to an administrator controlling the Midnight membership root and a backend-operated Cardano relayer. The relayer is a service identity. The documents do not define whether the contract administrator is the same actor as the web platform administrator or whether membership changes belong in the web UI.

## 3. Functional modules

| Module | Company analyst | Administrator |
| --- | --- | --- |
| Accounts and profiles | First login by invitation, password change, sign-in and sign-out, and permitted profile edits | Register users, assign company sector at registration, send first-login invitations, sign in and out, and edit own profile |
| Dashboard and early warnings (P0-1) | Authorized warning history, notifications for relevant new warnings, and mitigation guidance | Warning history and created-warning log across the authorized admin scope |
| Event logging (P0-2) | Structured IOC form, required-field validation, and proof-only submission | Same form and proof-only intake |
| Submission tracking (P0-3) | Own submission state, safe failures, and retry indicators | Consortium-wide status list and submission details |
| Indicator search (P0-4) | Sanitized indicator context within authorized warnings and campaigns | Dedicated searchable feed and pivots into connected records |
| Campaign investigation (P0-5) | Authorized campaign details, interactive graph, evidence table, and confidence | Consortium-wide campaign investigation |
| Verification and receipts (P0-6) | Proof outcome and transaction reference for authorized records | Privacy-safe verification and receipt inspection across submissions and warnings |
| Consortium activity | Own processing history to the extent supported by submission tracking | Search account events, administrative actions, and anonymous intelligence activity without exposing a contributor identity through the intelligence view |
| Three-company demo | Switch among the three documented demo contexts to run the acceptance scenario | No separate administrator workflow is defined for the demo |

Case management, external integrations, indicator exports, and configurable dashboards appear in reference platforms or earlier feature exploration. The current frontend README and revised plan contain no committed workflow or API for those modules.

## 4. UI structure and reference applications

- **MISP:** Its event and indicator views connect a browsable list, a record detail, correlation context, and sharing controls. CyberShield can use the same general progression from a warning or indicator list to a scoped detail view, with corroboration and disclosure context shown where the analyst needs it. [MISP project](https://www.misp-project.org/) · [MISP application walkthrough](https://www.misp-project.org/features/)
- **OpenCTI:** A dashboard leads into role-scoped navigation and consistent entity pages. Its graph tools support exploring related records through filters, selections, and detail panels. CyberShield can use a persistent workspace navigation and a campaign detail screen that keeps the selected relationship and its evidence in view. [OpenCTI repository](https://github.com/OpenCTI-Platform/opencti) · [Knowledge navigation](https://filigran.io/docs/opencti/use/explore/) · [Graph workflow](https://filigran.io/docs/opencti/use/analyze/graphs/)

For CyberShield, the suggested navigation is **Dashboard**, **Warnings**, and **Log event**, with **Profile** in the account menu. Administrators additionally need **Indicators**, **Submissions**, and **Activity**, plus a user registration action. Campaigns and receipts can open from their parent records. This is a page organization proposal. Final route names, placement, and visual design remain open.

## 5. Required pages and page relationships

A page below denotes a required user-facing surface. It may be implemented as a page, tab, or panel. Proposed placements have no effect on API or permissions.

| Page or surface | Audience | Content and navigation |
| --- | --- | --- |
| Sign-in | Unauthenticated | Sign in with username and password. Open the authorized dashboard after standard sign-in or continue to the required password change after first login. |
| User registration | Authorized admin | Register a new user, assign company sector at registration where applicable, and trigger an invitation email. |
| First login and password change | Invited user | Open the emailed first-login link, enter the emailed username and initial password, then change the password before accessing the workspace. |
| Profile | Both roles | View and update permitted fields. Show membership status when applicable. |
| SOC dashboard | Both roles | Summarize authorized recent warnings. Open the warning feed or a warning in context. |
| Warning feed | Both roles | Browse authorized warning history and open details. Company users receive notifications for applicable new warnings. Admins use the created-warning log instead of receiving every warning as a notification. |
| Warning detail | Both roles | Show severity, confidence, summary, mitigations, relevant timestamps, and linked indicators. Open the campaign and available transaction evidence. May be part of the feed. |
| Log event | Either role with a valid proof; intake also accepts proofs without a login | Enter IOC fields and show required-field errors before submitting. Any disclosure summary comes from the service that owns the policy. Open submission status on accepted intake. |
| Submission status | Submitter for own record, admin across records | Show lifecycle progress, failures, and retries. Open authorized campaign and receipt references once available. |
| Campaign detail | Both roles within access scope | Show campaign summary, timeline, confidence, graph and evidence table. Open selected IOC context and evidence within the view. |
| Verification and receipt detail | Both roles within access scope | Present the backend Midnight verification result alongside the distinct Cardano commitment status. Open Cardanoscan Preprod for the transaction when available. Can be embedded in submission and warning detail. |
| Indicator finder and detail | Admin | Search value or hash, filter results, and inspect sanitized IOC data and corroboration. Open connected campaigns where references exist. |
| Submission monitor | Admin | Browse consortium-wide processing records. Open a submission status view. |
| Consortium activity | Admin | Filter account and intelligence events by time, type, and outcome. Navigate through authorized references while preserving the separation between account and intelligence audit records. |
| Created-warning log | Admin | Inspect warnings as they are created and open authorized warning detail. This may be a filtered activity view or part of the admin dashboard. |
| Demo organization selector | Demo only | Switch among the three demo contexts and use the same dashboard and submission views. Its entry point and credentials depend on the demo setup. |

**Primary paths**

- Sign-in → dashboard → warning feed → warning detail → campaign graph or evidence table → authorized IOC context.
- Log event → disclosure preview → submission status → campaign detail and receipt → Cardanoscan.
- Admin indicator finder → indicator detail → campaign. Admin submission monitor → submission status → available receipt or campaign.
- Admin activity → authorized record, where a safe reference exists. Account audit entries and anonymous submission entries must remain separate.
- Admin user registration → invitation email → first-login link → username and initial password → required password change → authorized dashboard.

The documents do not define a campaign index endpoint, a warning detail endpoint, or an analyst submission-history endpoint. The scoped detail views are required. Standalone lists and persistent deep links need the contract support described below.

## 6. Reusable UI components

| Component | Reuse and behavior |
| --- | --- |
| Workspace shell and page header | Role-aware navigation, current location, account menu, and page actions. Server authorization still applies to each record and stream. |
| Search, filter, and list controls | Warning feed, admin indicator finder, submission monitor, and audit view. Share pagination controls, empty states, and filter summaries. |
| Status badges and timelines | Separate warning severity, campaign confidence, submission stage, connection state, and verification state. Include visible text alongside color. |
| Form controls and disclosure summary | Typed IOC input, date and time input, sector selection, MITRE ATT&CK input, and field errors. Render any authorized disclosure summary supplied by the service. Reuse form feedback in sign-in, registration, first-login password change, and profile forms. |
| Safe IOC display | Display defanged observable text or a hash when that is the available value. Use distinct treatment for approved explorer links. |
| Campaign graph and evidence panel | Graph legend, zoom and fit controls, node and edge selection, selected evidence, and a keyboard-accessible list or table. |
| Warning summary, notification, and mitigation list | Dashboard previews, feed rows, company notifications, and warning details. Admin activity can reuse the summary for created-warning log entries. |
| Verification card and receipt link | Consistent labels for the backend's proof result and the relayer's Cardano commitment. Include timestamps and copyable references where authorized. |
| State and feedback patterns | Loading, empty, unavailable, permission denied, stale data, reconnecting, expired, retrying, and rejected states. |

## 7. Expected workflows

1. **Account and membership.** An admin registers the new user and sets the company sector at registration. The backend sends the first-login link, username, and initial password by email. The user opens the link, enters the supplied credentials, and changes the password. Subsequent sign-ins use username and password. Users can edit permitted profile fields. The session duration defaults to one hour and is configurable. Account access and Midnight submission eligibility remain separate.
2. **Log and verify an event.** The user supplies the currently required IOC inputs. Missing required fields block submission and trigger field errors. A Midnight client integration supplies the proof. The request carries the IOC data and the proof without an account session or contributor identity. The server verifies the proof and determines disclosure, progress, and retry state. The UI renders the authorized result. Stage ordering must be confirmed against the root README's architecture.
3. **Receive and investigate a warning.** Load the user's authorized warning list. Deliver a notification when a new warning applies to a company user. From the warning, inspect recommended mitigations, campaign evidence, confidence, and available receipts. Admins inspect the created-warning log. The warning service owns recipient eligibility and delivery rules.
4. **Inspect consortium activity.** An admin filters the activity and submission views, checks safe failure reasons and retries, then opens allowed indicator, campaign, warning, or receipt details. The activity model must support this without joining contributor identities to anonymous submissions in the admin interface.
5. **Run the three-company acceptance scenario.** Select Bank A, Telco B, or Hospital C strictly within the client demo. The Midnight client generates proofs locally. Bank A and Telco B submit related domains through proof-only intake without sending their organization names. Hospital C receives a relevant warning and can inspect authorized evidence, mitigations, and transaction references.

## 8. API endpoints and request bodies

The routes below come from the implementation plan or frontend README, with first-login additions identified explicitly. Field names are used where documented by the schemas. Where no wire contract exists, the tables name the information the UI needs and identify the unresolved parts. GET operations use path or query parameters. The WebSocket uses a handshake and frames rather than an HTTP JSON body.

### Intake and intelligence routes

| Endpoint | Request body or other inputs | Response or integration requirement |
| --- | --- | --- |
| `POST /api/threats/submit` | **Body required.** Submit the sanitized IOC inputs and the Midnight proof package. Keep IOC type, value, category, and detection timestamp as the working required form fields, with sector and MITRE techniques optional. Omit account credentials, session headers and cookies, company identifiers, and per-company API keys. Exact serialization, hash input, and proof fields still need agreement. | Accepted intake needs a privacy-safe submission ID, initial status, and an anonymous tracking mechanism. The backend owns proof verification and rejection. |
| `GET /api/threats/feed` | No body. Admin queries by sanitized IOC value or hash and filters by type, category, sector, date, and confidence. Pagination and query names are open. | Paginated sanitized IOC records, corroboration counts when present, and campaign references where available. |
| `GET /api/campaigns/:id` | No body. Path input is campaign ID. | Authorized campaign, evidence, indicator references or summaries, and optional graph. The contract must support evidence selection by edge and a usable display when graph data is absent. |
| `GET /api/warnings` | No body. Scoped sector, severity, confidence, and pagination or catch-up queries as supported. Query names and cursor semantics are open. | Authorized list of warnings. The admin log also needs authorized created-warning records via the warnings or activity contract. |
| `WS /ws/alerts` | No HTTP JSON body. Authentication, subscription frames, and reconnect protocol remain open. | Candidate transport for authorized company notifications and warning-list updates. Admins receive a created-warning log. Define event ordering and update semantics for a repeated `warningId`. |
| `GET /api/health` | No body. | Service availability. Define the public response and any distinction between healthy and degraded dependencies. |

### Account and operations routes from the frontend README

| Endpoint | Request body or other inputs | Response or integration requirement |
| --- | --- | --- |
| `POST /api/auth/register` | **Body required.** Admin-only user creation inputs include the new user's username and email, assigned role, and company sector where applicable. Other required profile or organization fields and wire names remain open. | Created-account outcome and a defined handoff to email invitation delivery. The service enforces the admin permission and owns initial credentials. |
| `POST /api/auth/login` | **Body required.** Username and password. The first-login flow may also supply invitation context through a contract to be defined. | Session outcome, role, and a first-login password-change state where required. Session lifetime defaults to one hour and is configurable. |
| `POST /api/auth/logout` | Body unspecified. Session context identifies the session to end. | End the session and revoke or close related stream access as defined by the session contract. |
| `GET /api/account/me` | No body. Current session. | Profile, role, and applicable membership status. Define which fields can be shared with the browser. |
| `PATCH /api/account/me` | **Body required.** Only approved editable profile fields. The README gives display name and contact details as examples. The exact allowlist and clearing semantics are open. | Updated self-profile or field-level errors. |
| `POST /api/admin/invitations` | **Input required if exposed separately.** An admin identifies the registered user. The recipient and exact body are to be specified. | Send the first-login link, username, and initial password by email. Confirm whether registration triggers delivery or this separate route does. |
| First-login password change (route TBD) | **Body required.** New password and the agreed first-login context. Password confirmation can be checked in the form. Exact body and credential transport are open. | Rotate the initial password and resolve the first-login state before the user enters the workspace. |
| `GET /api/submissions/:id` | No body. Path input is submission ID. Require admin authorization or the agreed anonymous submitter tracking credential. | Return only authorized stage, safe failure or retry details, proof outcome, and available record references. Keep submitter tracking independent of account identity. |
| `GET /api/admin/submissions` | No body. Admin session, pagination, and filters such as processing outcome. Exact query contract is open. | Privacy-safe submission list across the consortium. |
| `GET /api/admin/activity` | No body. Admin session and supported filters such as time, event type, and outcome. | Authorized audit events and created-warning log entries if this route serves the log. Apply the separate submission audit allowlist in section 10. |
| `GET /api/receipts/:id` | No body. Path input is receipt ID and the caller must be authorized for the receipt. | Commitment, transaction hash, explorer URL and timestamp when available. Define how warnings supply a receipt ID or resolve their transaction hashes. |

### Schema-backed data and browser integration

| Stage schema | Documented fields and browser considerations |
| --- | --- |
| [IOC](../schemas/ioc.schema.json) | Requires `iocHash`, `iocType`, `category`, and `timestamp` in the canonical record. `canonicalValue`, sector, techniques, confidence and corroboration are optional. The form captures a sanitized value. Confirm who derives the canonical hash before a proof is generated. |
| [Submission](../schemas/submission.schema.json) | Requires internal proof fields and server-managed metadata, including `zkProof`, `zkNullifier`, `merkleRoot`, `verified`, `status`, and `submittedAt`. Intake and browser status need separate models, with an explicit allowlist for UI data. Retry metadata is absent from this schema. |
| [Campaign](../schemas/campaign.schema.json) | Requires campaign metadata, IOC hashes, and at least one evidence entry. `graph`, sectors, technique tags, and experimental GNN score are optional. Evidence entries have relation, summary, and weight. The schema has no edge-to-evidence reference. |
| [Warning](../schemas/warning.schema.json) | Requires `warningId`, `campaignId`, severity, confidence, target sector, title, summary, IOC hashes, recommended mitigations, and issue time. Expiry, transaction hashes, and `zkVerified` are optional. An absent verification flag carries no explicit outcome. |
| [Receipt](../schemas/receipt.schema.json) | Internal receipt includes submission ID, salted commitment, category, time window, nullifier, transaction hash, and `anchoredAt`. The explorer URL is optional. The UI needs a safe receipt model with unambiguous anchoring status. |

The integration plan calls for temporary backend mock adapters followed by live services. Browser contracts should cover response and error envelopes, status codes, authorization, paginated results, timestamps, and optional data in both environments. The AI engine routes and the blockchain SDK operations are backend integrations. The documents do not define any browser calls directly to those services.

## 9. Information still to be clarified

| Area | Open question | Frontend impact |
| --- | --- | --- |
| Release scope and workflow states | Which frontend modules must ship in the first release, and does the root README's reputation capability need a UI? What are the final backend stage order and names under the root architecture? | Determines navigation and the authoritative status progression. |
| Account and profile details | Which additional registration and editable profile fields are required? Can an admin change the company sector later? Will sign-in ever require email verification? Account recovery is undecided and outside this design pass. | Finalizes field lists and determines whether the reserved email verification designs are activated later. |
| First-login invitation and session contracts | Define the invitation token, expiry, replay behavior, resend flow, and exact first-login and password-change routes. Clarify which admin permissions apply to creating additional admins and how session expiry or renewal is reported to the client. | Determines validation, first-login routing, and expired-session UI. |
| Membership operations | Define credential provisioning and recovery, and which operator controls the Midnight membership root. Decide whether the optional encrypted auditor tag will ship. | Clarifies what the user sees when a credential is absent, expired, or revoked and which privileged tools belong outside the analyst workspace. |
| Anonymous tracking and audit operations | Define the anonymous tracking credential's issuance, scope, expiry, and cross-session behavior. Set retention and access rules for the allowed audit records and separate account audit data. If encrypted tags ship, define the consortium manager's separate investigation process. | Supports secure status recovery and usable admin activity views within the privacy boundaries. |
| Proof package and intake | Agree on final required submission fields, proof package format, canonicalization and defanging order, how the canonical hash is prepared before local proof generation, and the Midnight client integration contract. | Finalizes the request body and determines which field and proof errors the UI can represent. |
| Duplicate handling and retries | Define when verified contributions change counts, how public feed matches affect counts, and how same-member duplicates are reported. Define retry and terminal failure codes, polling and idempotency behavior, and completion when no warning is issued. | Prevents ambiguous corroboration counts and progress states. |
| Campaign evidence contract | Define stable edge and evidence identifiers, evidence for the first IOC, and how relations such as `co_occurring_ttp` map to the graph. | Determines when the UI can show evidence for a selected edge. |
| Warning targeting and delivery | Define recipient eligibility, the mapping for sector `other`, notification channels and read state, expiry rules, event replay, and updates to an existing warning. Confirm whether the admin warning log uses the activity or warnings endpoint. | Finalizes notification UX and recovery after a disconnect. |
| Verification semantics | Does `ANCHORED` mean submitted to Cardano or confirmed? How is `zkVerified` computed for a warning that spans multiple submissions? | Determines the exact proof and receipt labels when the service supplies values. |
| Navigation data | Define whether scoped responses embed IOC summaries and receipt references, plus support for warning deep links, campaign browse, and analyst submission-history lookup. | Determines whether these views can reload or be linked directly. |
| Enterprise acceptance criteria | Confirm measurable browser and viewport support, accessibility conformance target, localization, display time zone, and performance and deployment expectations. | Turns the enterprise baseline into verifiable acceptance criteria. |

## 10. Clarified requirements

| Area | Clarification |
| --- | --- |
| Architecture and scope | The root README has the final decision. Use the frontend README for missing detail and apply the explicit account, privacy, and notification decisions below. The root architecture puts Cardano anchoring before AI correlation. |
| Accounts and organization sector | Sign in with username and password. Current admins register new users and assign company sector during registration. Company users may later edit permitted profile information. Sessions default to one hour and the duration is configurable. Design the email verification components for possible future use and exclude them from the current build. Defer account recovery design. |
| Invitation and first login | After admin registration, the backend sends the first-login link, username, and initial password by email. First login asks the user to enter those credentials and then change the password. |
| Anonymous intake | `POST /api/threats/submit` requires a Midnight proof as its sole caller credential. Submit the sanitized indicator and proof without login credentials, session cookies, company identity, or a per-company API key. Membership uses the consortium Merkle root, the member-scoped nullifier limits each member to one submission per IOC, and updating the root revokes compromised memberships. |
| Authorized frontend data | The frontend receives only data the owning services authorize for the user. The Midnight integration supplies locally generated proofs, while the verification service decides proof validity. Backend and domain services decide sharing, recipient eligibility, and permitted fields. The UI renders their decisions and limits itself to input completeness checks and presentation. |
| Demo identity | Bank A, Telco B, and Hospital C switching stays inside the client-side demo. The Midnight integration generates the proof locally and the submit request carries no organization name. |
| Logs and audit | The privacy goal is contributor anonymity to the public, other companies, and routine server logs. The intake path logs no caller IP, User-Agent, or company name. Public and on-chain submission times use coarse windows, such as hourly buckets. Submission audit records contain only `submissionId`, `iocHash`, `zkNullifier`, `merkleRoot`, `status`, and `timeWindow`, with an encrypted `auditorTag` only if the optional P1 capability ships. Only the consortium manager can decrypt that tag for an abuse investigation. Ordinary admin views receive only authorized audit data. |
| Cardano anchoring | Use the single consortium relayer wallet to anchor only the salted `ioc_commitment`, `category`, `time_window`, and `zk_nullifier`. Contributor wallet keys, company names, and raw proof artifacts stay out of the on-chain record. |
| Form and optional evidence states | Use the current form defaults for required fields until the intake contract is finalized. Block submission and flag missing required fields in the form. Where an authorized response omits an optional proof or receipt field, show it as unavailable and omit any link that needs the missing data. A missing field alone supplies no failure or pending status. |
| Warnings | List authorized warnings and notify the relevant company user when a matching warning is created. Administrators use a log of created warnings and do not receive a notification for every warning. |
| Graph approach | Start with a campaign-level evidence table beside an optional graph. When the backend supplies a stable edge-to-evidence link, selecting an edge opens the linked evidence. When only campaign-level evidence is available, label it accordingly and keep it accessible in the table. |
| Enterprise UI baseline | Design for keyboard navigation, clear focus and status feedback, readable dense tables, accessible graph alternatives, and responsive layouts. Final support and measurable conformance criteria remain open in section 9. |

## 11. Technical challenges and verification

| Challenge | Verification focus |
| --- | --- |
| Synchronizing REST history with WebSocket alerts | Exercise initial load, disconnect, reconnect, duplicates, filter changes, and expired sessions. Check for gaps and unauthorized messages. |
| Asynchronous intake and downstream retries | Exercise malformed and duplicate submissions, invalid proof, pending Cardano confirmation, retry recovery, and successful publication. Verify refreshed views show the backend's state. |
| Data privacy across surfaces | Inspect API responses, stream frames, URLs, rendered views, and audit references for raw proofs, credentials, internal data, and contributor links. Exercise both roles and demo context switching. |
| Graph performance and accessibility | Test sparse or missing topology, multiple relationships of the same type, dense campaigns, keyboard interaction, and evidence access through the table. |
| Schema drift and optional fields | Run equivalent frontend flows against mocks and live adapters once available. Exercise absent proof flags, optional graphs and scores, warnings without receipts, and records that contain only IOC hashes. |
| Evidence and verification comprehension | Verify an analyst can explain why two indicators were linked, distinguish campaign confidence from warning severity, and distinguish Midnight verification from Cardano anchoring. |
| External dependency timing | Verify demo behavior with proof generation, correlation, and Preprod delays. The end-to-end acceptance flow requires two distinct contributors and a third organization's warning view. |

The remaining decisions that unblock live integration are the intake and anonymous tracking contract, first-login API details, warning notification and replay behavior, and the graph evidence mapping.
