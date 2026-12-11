# CyberShield Exchange frontend

**Owner:** Person 5

## Run the mock workspace

Run `npm ci` and `npm run dev` from this directory, then open [localhost:3000](http://localhost:3000). The home page opens a synthetic analyst workspace. Choose **Sign out** to reach the sign-in page and use **Admin demo** to open the administrator workspace.

- Register a sample user from **Register user**. The mock outbox shows the first-login link and generated credentials. Open the invitation in a separate browser profile to preserve the admin session while testing first login.
- To exercise the three-company scenario, select **Bank A**, then **Telco B**, and log each context's demo indicator with the same category and Healthcare target sector. Switch to **Hospital C** and watch the warning feed after both submissions publish. The selector changes only local demo input. The mock service delivers warnings according to the session's authorized scope.
- Run `npm run lint`, `npm run typecheck`, and `npm run build` to validate the frontend. With the server running on port 3000, run `npm test` for the API integration suite. Set `TEST_BASE_URL` to test a different port.

The mock service uses process memory and resets on restart. Use sample data only. Warning updates are polled, invitation email is previewed, and proof and transaction outcomes are simulated. `MOCK_SESSION_SECONDS` overrides the one-hour default session duration.

## Implementation and integration boundaries

The [frontend build analysis](frontend_build_analysis.md) governs the implemented flows. Registration is admin-only, invitation recipients change their initial password on first login, and anonymous intake sends the proof package independently of the account session. The Next.js route handler runs the mock APIs on the server. Browser code displays service-projected records, and the mock server owns authorization and simulated proof outcomes. Live integration requires a Midnight client adapter and real service endpoints for proof verification, notification delivery, email, and receipt data.

The frontend is a Next.js and Tailwind CSS workspace for consortium company analysts and platform administrators. The [root architecture](../README.md) places Cardano anchoring before campaign correlation and early-warning publication.

## Company analysts

| Functionality | Requirements |
| --- | --- |
| Login and profile | Accept the invitation for an administrator-created account, change the initial password at first login, sign in and out, and view or edit permitted profile fields. Midnight proof eligibility is independent of the account. |
| Log threat events and track submissions (P0-2, P0-3) | Log an event by submitting a sanitized indicator of compromise (IOC). Collect the indicator type and value, threat category, detection time, and optional sector and MITRE ATT&CK techniques. Preview what peers will see and what Cardano will record. Show progress for the analyst's own submission, including rejection reasons and retry states. |
| SOC dashboard and live warnings (P0-1) | Load recent warnings and receive live updates. Default to the company's sector and include alerts marked for all sectors. Filter by sector, severity, and confidence within the account's access scope. Show the summary, linked indicators and campaign, recommended mitigations, and issue and expiry times where available. |
| Campaign graph and explanations (P0-5) | Open a campaign from a warning or submission status. Explore its interactive graph and inspect the evidence behind each relationship, such as shared infrastructure or an external feed match. Provide a table view of the same evidence and show campaign confidence, affected sectors, and first and last seen dates. |
| Proof and transaction receipts (P0-6) | Show Midnight membership verification and Cardano anchoring as separate statuses. Display the Cardano transaction hash and link to Cardanoscan Preprod when a receipt is available. |

## Administrators

| Functionality | Requirements |
| --- | --- |
| Registration, login, and profile | Create accounts and assign company sectors, prepare first-login invitations, sign in and out, and view or edit personal profile fields. The mock workspace also offers an admin demo session. |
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
| `POST /api/threats/submit` | Accept a sanitized IOC and a Midnight membership proof independently of any account session. Return a submission ID, initial state, and an opaque tracking credential. |
| `GET /api/threats/feed` | Provide a paginated indicator feed with value or hash lookup and filters for administrators. Return sanitized indicator data, corroboration counts, and related campaign references where available. |
| `GET /api/campaigns/:id` | Return an authorized campaign with its indicators, evidence, confidence, and graph when available. |
| `GET /api/warnings` | Return warning history within the caller's access scope. Support sector, severity, and confidence filters and cursor-based catch-up after a stream interruption. |
| `WS /ws/alerts` | Deliver newly published warnings to authenticated clients within their authorized scope. Use warning IDs to deduplicate live events and REST catch-up results. |
| `GET /api/health` | Return basic service availability for connection and outage states. |

### Additional routes required by the frontend

| Endpoint | Frontend contract |
| --- | --- |
| `POST /api/auth/register` | Create an account through the admin registration flow. The mock API returns a first-login invitation preview. |
| `POST /api/auth/login`, `POST /api/auth/logout` | Start or end a session for either role. |
| `GET /api/account/me`, `PATCH /api/account/me` | Read the current profile, role, and applicable membership status. Update editable profile fields. |
| First-login password change | Complete the required credential rotation before accessing the workspace. The mock route is `POST /api/auth/change-password`. |
| `GET /api/submissions/:id` | Return a privacy-safe status projection with current stage, safe failure reason, retry information, and authorized campaign and receipt references. Require the submission's tracking credential or admin access. The frontend can poll this route until publication or rejection. |
| `GET /api/admin/submissions` | Return a paginated, filterable list of submission statuses across the consortium. |
| `GET /api/admin/activity` | Return paginated activity across the consortium with filters for activity type, outcome, and time range. |
| `GET /api/receipts/:id` | Return the commitment, Cardano transaction hash, explorer link, and available anchoring timestamp for a receipt visible to the caller. |

## Key design decisions

- **Separate account access from submission eligibility.** The backend authorizes all REST and WebSocket requests. Midnight proof verification against the active membership root controls submission eligibility for both roles. The company profile and its sector help personalize the dashboard.
- **Give admins operational visibility while preserving contributor anonymity.** Admins can inspect each submission's lifecycle and outcomes. Shared and admin intelligence views omit contributor identity, raw proof artifacts, and pre-sanitization data. Keep tracking credentials out of URLs and audit records, and keep account audit records free of links to anonymous submissions.
- **Use the backend state machine as the source of truth.** The mock reports `RECEIVED → VALIDATED → PRIVACY_VERIFIED → ANCHORED → CORRELATED → PUBLISHED`, with a separate `REJECTED` presentation state. Live failure and retry fields remain part of the API integration.
- **Explain verification at the correct layer.** CyberShield's backend verifies Midnight membership proofs. The Cardano Preprod transaction records a privacy-safe commitment submitted by the consortium relayer. The UI exposes the backend verification result and a separately inspectable transaction receipt.
- **Show evidence alongside confidence.** Distinguish warning severity from campaign confidence. Show the evidence-backed confidence state and label an experimental GNN score separately when present.
- **Keep the three-organization demo.** Use isolated demo identities for a bank, telco, and hospital. The bank and telco submit related indicators, and the hospital receives a warning with evidence, mitigations, and transaction links while contributor identities stay private.
- **Use the shared schemas at the integration boundary.** Derive frontend payloads from the [shared schemas](../schemas/README.md) for indicators, submissions, campaigns, warnings, and receipts. Return only role-appropriate fields to the browser, particularly for submission status and receipts.
