# CyberShield Exchange frontend

**Owner:** Person 5

The frontend is a Next.js and Tailwind CSS workspace for consortium company analysts and platform administrators. It follows the workflow in the [CyberShield implementation plan](../cybershield_implementation_plan.md), from indicator submission and Midnight membership verification through campaign correlation, Cardano anchoring, and early-warning publication.

## Company analysts

| Functionality | Requirements |
| --- | --- |
| Registration, login, and profile | Register a company analyst account, sign in and out, and view or edit profile fields such as display name and contact details. Show consortium membership status separately from account status. A registered account can submit an event only with a valid Midnight membership proof. |
| Log threat events and track submissions (P0-2, P0-3) | Log an event by submitting a sanitized indicator of compromise (IOC). Collect the indicator type and value, threat category, detection time, and optional sector and MITRE ATT&CK techniques. Preview what peers will see and what Cardano will record. Show progress for the analyst's own submission, including rejection reasons and retry states. |
| SOC dashboard and live warnings (P0-1) | Load recent warnings and receive live updates. Default to the company's sector and include alerts marked for all sectors. Filter by sector, severity, and confidence within the account's access scope. Show the summary, linked indicators and campaign, recommended mitigations, and issue and expiry times where available. |
| Campaign graph and explanations (P0-5) | Open a campaign from a warning or submission status. Explore its interactive graph and inspect the evidence behind each relationship, such as shared infrastructure or an external feed match. Provide a table view of the same evidence and show campaign confidence, affected sectors, and first and last seen dates. |
| Proof and transaction receipts (P0-6) | Show Midnight membership verification and Cardano anchoring as separate statuses. Display the Cardano transaction hash and link to Cardanoscan Preprod when a receipt is available. |

## Administrators

| Functionality | Requirements |
| --- | --- |
| Registration, login, and profile | Register through an invitation issued by an authorized administrator. Sign in and out, and view or edit personal profile fields. Provision the first administrator through deployment setup. |
| Consortium activity | Provide a searchable activity view across the consortium. Include account registration, sign-ins and sign-outs, profile changes, administrator actions, submission lifecycle transitions, proof outcomes, correlation updates, anchoring and retries, and warning publication. Show timestamps, outcomes, and safe record references. Keep account audit records and anonymous intelligence activity unlinkable in the admin interface. |
| SOC dashboard and live warnings (P0-1) | View warnings across all sectors, use the same filters and details as company analysts, and follow warnings into their campaigns and receipts. |
| Submit sanitized indicators (P0-2) | Use the same submission form and disclosure preview as company analysts. An administrator who submits an event must present a valid Midnight membership proof. |
| Monitor submissions (P0-3) | Inspect processing stages across all submissions, including rejected, stalled, and retrying records, without revealing the submitting companies. |
| Search the indicator feed (P0-4) | Look up indicators by sanitized value or hash and filter by type, category, sector, date, and confidence. Inspect corroboration counts and pivot to associated campaigns. |
| Investigate campaigns (P0-5) | Use the graph, table, and evidence explanations across consortium campaigns. |
| Inspect verification and receipts (P0-6) | Inspect privacy-safe verification outcomes and Cardano receipts across submissions and warnings. |

## Required API endpoints

### Routes in the implementation plan

| Endpoint | Frontend contract |
| --- | --- |
| `POST /api/threats/submit` | Accept a sanitized IOC and a Midnight membership proof. Return a submission ID, initial state, and an opaque tracking credential for the submitter. Both roles can use this route under the same proof policy. |
| `GET /api/threats/feed` | Provide a paginated indicator feed with value or hash lookup and filters for administrators. Return sanitized indicator data, corroboration counts, and related campaign references where available. |
| `GET /api/campaigns/:id` | Return an authorized campaign with its indicators, evidence, confidence, and graph when available. |
| `GET /api/warnings` | Return warning history within the caller's access scope. Support sector, severity, and confidence filters and cursor-based catch-up after a stream interruption. |
| `WS /ws/alerts` | Deliver newly published warnings to authenticated clients within their authorized scope. Use warning IDs to deduplicate live events and REST catch-up results. |
| `GET /api/health` | Return basic service availability for connection and outage states. |

### Additional routes required by the frontend

| Endpoint | Frontend contract |
| --- | --- |
| `POST /api/auth/register` | Register a company analyst account or complete administrator registration with a valid invitation. The server determines the assigned role. |
| `POST /api/auth/login`, `POST /api/auth/logout` | Start or end a session for either role. |
| `GET /api/account/me`, `PATCH /api/account/me` | Read the current profile, role, and applicable membership status. Update editable profile fields. |
| `POST /api/admin/invitations` | Let an authorized administrator issue an invitation for a new administrator. |
| `GET /api/submissions/:id` | Return a privacy-safe status projection with current stage, safe failure reason, retry information, and authorized campaign and receipt references. Require the submission's tracking credential or admin access. The frontend can poll this route until publication or rejection. |
| `GET /api/admin/submissions` | Return a paginated, filterable list of submission statuses across the consortium. |
| `GET /api/admin/activity` | Return paginated activity across the consortium with filters for activity type, outcome, and time range. |
| `GET /api/receipts/:id` | Return the commitment, Cardano transaction hash, explorer link, and available anchoring timestamp for a receipt visible to the caller. |

## Key design decisions

- **Separate account access from submission eligibility.** The backend authorizes all REST and WebSocket requests. Midnight proof verification against the active membership root controls submission eligibility for both roles. The company profile and its sector help personalize the dashboard.
- **Give admins operational visibility while preserving contributor anonymity.** Admins can inspect each submission's lifecycle and outcomes. Shared and admin intelligence views omit contributor identity, raw proof artifacts, and pre-sanitization data. Keep tracking credentials out of URLs and audit records, and keep account audit records free of links to anonymous submissions.
- **Use the backend state machine as the source of truth.** Display `RECEIVED → VALIDATED → PRIVACY_VERIFIED → CORRELATED → ANCHORED → PUBLISHED`, with `REJECTED` as a terminal failure. Show downstream retries alongside the current stage and distinguish a repeated submission by the same member from independent corroboration.
- **Explain verification at the correct layer.** CyberShield's backend verifies Midnight membership proofs. The Cardano Preprod transaction records a privacy-safe commitment submitted by the consortium relayer. The UI exposes the backend verification result and a separately inspectable transaction receipt.
- **Show evidence alongside confidence.** Distinguish warning severity from campaign confidence. Show the evidence-backed confidence state and label an experimental GNN score separately when present.
- **Keep the three-organization demo.** Use isolated demo identities for a bank, telco, and hospital. The bank and telco submit related indicators, and the hospital receives a warning with evidence, mitigations, and transaction links while contributor identities stay private.
- **Use the shared schemas at the integration boundary.** Derive frontend payloads from the [shared schemas](../schemas/README.md) for indicators, submissions, campaigns, warnings, and receipts. Return only role-appropriate fields to the browser, particularly for submission status and receipts.
