# CyberShield Exchange frontend

**Owner:** Person 5

## Run the mock workspace

Run `npm ci` and `npm run dev` from this directory, then open [localhost:3000](http://localhost:3000). Open [the workspace](http://localhost:3000/workspace) directly to start an analyst demo session with sample data. The public sign-in page is for account credentials.

- Open **Join with your organization** from sign-in and submit sample organization details. Use a signed-in administrator to review applications under **Consortium access**. The frontend integration suite exercises the same approval and first-login flow against the mock service.
- To exercise the three-company scenario, select **Bank A**, then **Telco B**, and log each context's demo indicator with the same category and Healthcare target sector. Switch to **Hospital C** and watch the warning feed after both submissions publish. The selector changes only local demo input. The mock service delivers warnings according to the session's authorized scope.
- Run `npm run lint`, `npm run typecheck`, and `npm run build` to validate the frontend. With the server running on port 3000, run `npm test` for the API integration suite. Set `TEST_BASE_URL` to test a different port.

The mock service uses process memory and resets on restart. Use sample data only. Warning updates are polled, invitation email is previewed, and proof and transaction outcomes are simulated. `MOCK_SESSION_SECONDS` overrides the one-hour default session duration.

## Implementation and integration boundaries

The [frontend build analysis](frontend_build_analysis.md) governs the implemented flows. Analysts apply to join with their organization. An administrator approves the request and issues a first-login invitation. The recipient changes the initial password before accessing the workspace. Anonymous intake sends the proof package independently of the account session. The Next.js route handler runs the mock APIs on the server. Browser code displays service-projected records, and the mock server owns authorization and simulated proof outcomes. Set `BACKEND_URL` on the Next.js server to route to the live backend.

The frontend is a Next.js and Tailwind CSS workspace for consortium company analysts and platform administrators. The [root architecture](../README.md) places Cardano anchoring before campaign correlation and early-warning publication.

## Company analysts

| Functionality | Requirements |
| --- | --- |
| Login and profile | Accept the invitation for an administrator-created account, change the initial password at first login, sign in and out, and view or edit permitted profile fields. Midnight proof eligibility is independent of the account. |
| Log threat events and track submissions (P0-2, P0-3) | Log an event by submitting a sanitized indicator of compromise (IOC). Collect the indicator type and value, threat category, detection time, and optional sector and MITRE ATT&CK techniques. Preview what peers will see and what Cardano will record. Show progress for the analyst's own submission, including rejection reasons and retry states. My submissions keeps the 25 most recent tracking credentials for the same analyst in this browser profile across sign-outs. |
| SOC dashboard and live warnings (P0-1) | Load recent warnings and receive live updates. Default to the company's sector and include alerts marked for all sectors. Filter by sector, severity, and confidence within the account's access scope. Show the summary, linked indicators and campaign, recommended mitigations, and issue and expiry times where available. |
| Campaign graph and explanations (P0-5) | Open a campaign from a warning or submission status. Explore its interactive graph and inspect the evidence behind each relationship, such as shared infrastructure or an external feed match. Provide a table view of the same evidence and show campaign confidence, affected sectors, and first and last seen dates. |
| Proof and transaction receipts (P0-6) | Show Midnight membership verification and Cardano anchoring as separate statuses. Display the Cardano transaction hash and link to Cardanoscan Preprod when a receipt is available. |

## Administrators

| Functionality | Requirements |
| --- | --- |
| Consortium access and profile | Review join requests, approve analyst accounts, issue invitations, view users, and revoke analyst access. Sign in and out and edit permitted profile fields. |
| Consortium activity | Provide a searchable activity view across the consortium. Include account registration, sign-ins and sign-outs, profile changes, administrator actions, submission lifecycle transitions, proof outcomes, correlation updates, anchoring and retries, and warning publication. Show timestamps, outcomes, and safe record references. Keep account audit records and anonymous intelligence activity unlinkable in the admin interface. |
| SOC dashboard and live warnings (P0-1) | View warnings across all sectors, use the warning filters and details, and follow warnings into their campaigns and receipts. |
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
| `POST /api/join-requests` | Submit an organization’s join application without signing in. |
| `GET /api/admin/join-requests`, `POST /api/admin/join-requests/:id/approve` | List pending requests and approve an analyst invitation. |
| `GET /api/admin/users`, `POST /api/admin/users/:username/revoke` | Inspect users and revoke analyst sessions and membership. |
| `POST /api/account/midnight-enrollment`, `GET /api/midnight/membership` | Register the device's public commitment using an active analyst session, then sync the public membership snapshot independently. |
| `POST /api/auth/login`, `POST /api/auth/logout` | Start or end a session for either role. |
| `GET /api/account/me`, `PATCH /api/account/me` | Read the current profile, role, and applicable membership status. Update editable profile fields. |
| First-login password change | Complete the required credential rotation before accessing the workspace. The mock route is `POST /api/auth/change-password`. |
| `GET /api/submissions/:id` | Return a privacy-safe status projection with current stage, safe failure reason, retry information, and authorized campaign and receipt references. Require the submission's tracking credential or admin access. The frontend can poll this route until publication or rejection. |
| `GET /api/admin/submissions` | Return a paginated, filterable list of submission statuses across the consortium. |
| `GET /api/admin/activity` | Return paginated activity across the consortium with filters for activity type, outcome, and time range. |
| `GET /api/receipts/:id` | Return the commitment, Cardano transaction hash, explorer link, and available anchoring timestamp for a receipt visible to the caller. |

## Key design decisions

- **Separate account access from submission eligibility.** The backend authorizes all REST and WebSocket requests. An approved analyst enrolls one device for anonymous submissions. Administrators monitor submissions across the consortium. The company profile and its sector help personalize the dashboard.
- **Give admins operational visibility while preserving contributor anonymity.** Admins can inspect each submission's lifecycle and outcomes. Shared and admin intelligence views omit contributor identity, raw proof artifacts, and pre-sanitization data. Keep tracking credentials out of URLs and audit records, and keep account audit records free of links to anonymous submissions.
- **Use the backend state machine as the source of truth.** The mock reports `RECEIVED → VALIDATED → PRIVACY_VERIFIED → ANCHORED → CORRELATED → PUBLISHED`, with a separate `REJECTED` presentation state. Live failure and retry fields remain part of the API integration.
- **Explain verification at the correct layer.** The live backend waits for a matching confirmation from the Midnight Preview contract. The Cardano Preprod transaction records a privacy-safe commitment submitted by the consortium relayer. The UI exposes the backend verification result and a separately inspectable transaction receipt.
- **Show evidence alongside confidence.** Distinguish warning severity from campaign confidence. Show the evidence-backed confidence state and label an experimental GNN score separately when present.
- **Keep the three-organization demo.** Use isolated demo identities for a bank, telco, and hospital. The bank and telco submit related indicators, and the hospital receives a warning with evidence, mitigations, and transaction links while contributor identities stay private.
- **Use the shared schemas at the integration boundary.** Derive frontend payloads from the [shared schemas](../schemas/README.md) for indicators, submissions, campaigns, warnings, and receipts. Return only role-appropriate fields to the browser, particularly for submission status and receipts.

### Live Midnight submissions from a member device

When live enrollment is available, approved analysts without an enrolled workstation see the Companion setup wizard on entry to the workspace. They can choose **Set up later** and reopen **Companion setup** from the sidebar. **Log event → Companion setup and troubleshooting** also provides installer instructions and a device check. On Windows, **Open companion for this site** passes the frontend origin directly to the first-run wizard. The site configuration file is available on every platform. The wizard checks local Docker and downloads the pinned Midnight image when needed. The app serves completed installers from the sibling `desktop/release` directory or the absolute path configured with `COMPANION_RELEASE_DIR`. `COMPANION_LINUX_APPIMAGE` can still point directly to a Linux AppImage. For an externally hosted installer, set the corresponding `COMPANION_LINUX_X64_URL`, `COMPANION_WINDOWS_X64_URL`, `COMPANION_MACOS_ARM64_URL`, or `COMPANION_MACOS_X64_URL` to its HTTPS download URL. The [CyberShield Companion deployment guide](../desktop/README.md) lists the expected filenames and native release checks. The standalone commands below remain available for local development.

1. Configure the backend using the [live testnet setup](../README.md#run-the-full-live-testnet-flow). Set the frontend server's `BACKEND_URL` to that backend. For invitation email, set `CYBERSHIELD_PUBLIC_URL` to the HTTPS frontend URL and `INVITATION_MAIL_FROM` to the relay sender. The backend calls `/usr/sbin/sendmail`. If mail is unavailable, **Consortium access** displays an invitation the admin can deliver.
2. On the analyst's device, build the matching Midnight SDK and run Midnight Proof Server 9.0.2 on loopback port 6300. Install backend dependencies. For standalone development, start the helper from the repository root on the device where the browser runs.

   ```bash
   npm run member-prover --prefix backend
   ```

3. The analyst completes first login, opens Companion, and selects **Set up this device** in the setup wizard or under **Log event**. The helper generates a random 32-byte secret and stores it under the current OS user's `~/.local/share/cybershield/member-secret` with file mode `0600`. The enrollment request sends only the public commitment. Setup is disabled once a device is enrolled for the account. The helper accepts `http://localhost:3000` and `http://127.0.0.1:3000` by default. For a frontend hosted elsewhere, set `MEMBER_PROVER_ORIGIN` to its exact origin, including its port where applicable. Grant local network access if the browser prompts for it.
4. Each live submission fetches the ordered public leaves and active root, then generates the proof on the device. Public membership fetches and anonymous intake omit account credentials. When delivery is uncertain, **Retry original submission** reuses the same payload and key while the Log event view stays open.

The membership tree supports 16 device credentials. Midnight Preview confirms enrollment, revocation, and report submissions. The backend stores its membership projection in SQLite and checks that the confirmed commitment matches the report before continuing to Cardano settlement. See [API contracts](ApiEndPoints.md) for payloads and status codes.
