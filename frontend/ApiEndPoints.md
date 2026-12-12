# CyberShield frontend API contract

This document specifies the browser-facing API, the local Midnight member prover, and the warning WebSocket. The live backend and server-side mock share the account and intelligence wire contracts where indicated. The [shared stage schemas](../schemas/README.md) describe internal records. Project those records into the browser-facing shapes below before returning them.

Sources for current behavior are the [mock route handler](mock/http.ts), [frontend response types](lib/contracts.ts), [HTTP client](lib/api.ts), and [API integration tests](tests/workspace.test.mjs). Architecture and privacy decisions follow the [root README](../README.md) and [frontend build analysis](frontend_build_analysis.md).

## Protocol and authorization

- **Base path.** The browser calls same-origin `/api/…`. The planned WebSocket uses `/ws/alerts`. Path IDs are opaque, case-sensitive strings and should be URL-encoded as one path segment.
- **JSON.** Write requests with a body use `Content-Type: application/json`. The mock validates typed write bodies as strict objects. Every GET below has no request body. The mock does not interpret query parameters. Collection filters currently run over records already authorized by the service.
- **Success.** Return the object or array as the response body. The current client parses JSON on every response, including logout. A `204`, HTML error response, or new wrapper such as `{ "data": … }` requires a client change.
- **Errors.** The current format is `{ "error": "Safe message for the user." }`. The client uses the HTTP status independently of the text. Use `400` for invalid payloads, `401` for missing or invalid authentication, `403` for insufficient permission or an incomplete first login, `404` for an unavailable record, and `409` for a conflict. The mock may reject a cross-origin write with `403` before endpoint-specific validation.
- **Account session.** Sign-in, first-login password change, and the demo endpoint issue an opaque `shield_session` cookie. The mock uses `HttpOnly`, `SameSite=Strict`, `Path=/`, and `Secure` over HTTPS. Lifetime defaults to 3,600 seconds and is configurable. The server resolves the cookie to the account and role on each protected request.
- **Anonymous intake and tracking.** Submission sends the IOC and proof using `credentials: "omit"`. Subsequent tracking requests use `Authorization: Bearer <trackingToken>` with account credentials omitted. The token is scoped to the submission and its authorized linked records. Keep it out of URLs, audit entries, and application logs. The browser saves up to 25 tracking capabilities per analyst in local storage on this browser profile. Signing out preserves that history. Demo sessions use tab storage.
- **Authorization and caching.** Authorize records and individual fields before returning them. This includes dashboard aggregates, nested indicators, graph evidence, list entries, and receipt links. The mock sends `Cache-Control: no-store`. For record detail, return the same unavailable response for unknown and unauthorized IDs after the required credential check, as the mock does.

## Endpoint inventory

| Method and path | Access | Request body | Success body |
| --- | --- | --- | --- |
| `POST /api/join-requests` | Public | [Join request](#join-requests-and-approval) | `202 { "id": string, "status": "pending" }` |
| `GET /api/admin/join-requests` | Admin | None | `200 JoinRequest[]` |
| `POST /api/admin/join-requests/:id/approve` | Admin | `{}` | `201` [invitation result](#join-requests-and-approval) |
| `GET /api/admin/users` | Admin | None | `200` [user list](#user-list-and-revocation) |
| `POST /api/admin/users/:username/revoke` | Admin | `{}` | `200 { "revoked": true }` |
| `GET /api/account/midnight-enrollment` | Active analyst | None | `200 { "status": "available" \| "enrolled" \| "unavailable" }` |
| `POST /api/account/midnight-enrollment` | Active analyst | [Device commitment](#midnight-enrollment-and-membership-sync) | `201` first enrollment or `200` repeat |
| `GET /api/midnight/membership` | Public, live only | None | `200` [membership snapshot](#midnight-enrollment-and-membership-sync) |
| `POST /api/auth/login` | Public | [Login](#login) | `200 Account` + session cookie |
| `POST /api/auth/logout` | Public, clears an existing session | Empty JSON object `{}` | `200 { "ok": true }` + expired cookie |
| `POST /api/auth/register` | Admin | [Registration](#registration-and-invitations) | `201 InvitationPreview` in mock |
| `POST /api/admin/invitations` | Admin | Same as registration | `201 InvitationPreview` in mock |
| `POST /api/auth/change-password` | First-login session | [Password change](#first-login-password-change) | `200 Account` + replacement cookie |
| `GET /api/account/me` | Session, including first login | None | `200 Account` |
| `PATCH /api/account/me` | Active session | [Profile update](#profile-update) | `200 Account` |
| `POST /api/demo` | Public in mock environment only | `{ "role": "analyst" }` or `{ "role": "admin" }` | `200 Account` + session cookie |
| `GET /api/health` | Public | None | `200 { "status": "available", "mode": "mock" }` |
| `GET /api/companion` | Public | None | `200` [companion download manifest](#companion-installers) |
| `GET /api/companion?download=<platform>` | Public | None | `200` installer attachment or `302` release redirect |
| `HEAD /api/companion?download=<platform>` | Public | None | Installer response headers |
| `POST /api/threats/submit` | Midnight proof only | [Indicator submission](#indicator-submission) | `202 SubmissionAccepted` |
| `GET /api/submissions/:id` | Admin or submission tracking token | None | `200 Submission` |
| `GET /api/admin/submissions` | Admin | None | `200 Submission[]` |
| `GET /api/threats/feed` | Admin | None | `200 Indicator[]` |
| `GET /api/campaigns/:id` | Authorized session or linked tracking token | None | `200 Campaign` |
| `GET /api/receipts/:id` | Authorized session or linked tracking token | None | `200 Receipt` |
| `GET /api/warnings` | Active session | None | `200 Warning[]` |
| `GET /api/warnings/:id` | Active session with access to the warning | None | `200 Warning` |
| `GET /api/admin/activity` | Admin | None | `200 Activity[]` |
| `GET /api/workspace` | Active session | None | `200 WorkspaceSummary` |
| `WS /ws/alerts` | Planned, authorized company warning scope | No HTTP JSON body | [Warning stream contract to agree](#planned-warning-stream) |

**Active session** means a valid session whose account has completed first-login password change. An admin must have an active session unless an endpoint expressly allows first login.

## Companion installers

The Next.js server handles these requests even when the workspace is connected to the live backend. The manifest returns `{ "downloads": { "windows-x64": "/api/companion?download=windows-x64" }, "linuxFilename": "CyberShield Companion-0.2.0.AppImage" }` for a deployment offering only the Windows installer. Supported platform values are `linux-x64`, `windows-x64`, `macos-arm64`, and `macos-x64`. The manifest omits unavailable platforms. An unknown platform or missing local installer returns `404`.

The frontend also generates a `.cybershield` site file locally for the setup wizard. Its payload is `{ "version": 1, "origin": "https://cybershield.example.com" }`. The origin comes from the browser address, including any non-default port. This action requires no backend endpoint.

An installer served locally uses `Content-Type: application/octet-stream` and an attachment filename in `Content-Disposition`. A configured external release returns a `302` to its HTTPS URL. The manifest and successful downloads use `Cache-Control: no-store`. These routes have no request body and require no account or device credentials.

## Account, invitation, and profile requests

### Join requests and approval

`POST /api/join-requests` accepts this public request body.

```json
{
  "organization": "Example Hospital",
  "username": "analyst.example",
  "displayName": "Example Analyst",
  "email": "analyst@example.test",
  "sector": "Healthcare"
}
```

All fields are required. Organization is trimmed and must contain 2–120 characters. The other fields follow the registration rules below. Invalid or extra fields, including `role`, return `400`. Existing requests or accounts for the username return `409`.

`GET /api/admin/join-requests` returns pending requests with an additional `id` field. `POST /api/admin/join-requests/:id/approve` creates the analyst and records approval in one transaction. Unknown or already approved requests return `404`. An accepted email delivery returns `{ "delivery": "sent" }`. When mail is unconfigured or fails, the response includes `delivery: "manual"` or `"failed"` and the invitation fields below. The invitation link uses `/sign-in#invite=<token>` so the browser keeps the token out of the initial HTTP request.

### User list and revocation

`GET /api/admin/users` returns an array containing `username`, `displayName`, `email`, `role`, `sector`, `revokedAt` (ISO 8601 timestamp or null), and `enrolled` (boolean). These fields are admin-only. `POST /api/admin/users/:username/revoke` invalidates the analyst's sessions and removes their commitment from the active membership tree if enrolled. Repeating a successful revocation returns `200`. An invalid target returns `404`. A concurrent membership change can return `409`.

### Midnight enrollment and membership sync

`GET /api/account/midnight-enrollment` returns the signed-in analyst's enrollment status. `available` means the account can enroll, `enrolled` means it already has a device, and `unavailable` means live enrollment is disabled. An enrolled response also contains the signed-in analyst's public `commitment`, which the browser compares with the local companion's public commitment. The frontend offers setup only while the account is eligible and the companion is reachable.

`POST /api/account/midnight-enrollment` accepts `{ "commitment": "<64 lowercase hex characters>" }`. It requires an active, non-demo analyst session. The local prover computes the public commitment from the device's secret. First enrollment returns `201 { "enrolled": true }`. A repeat with the same commitment returns `200` with the same body. A conflicting credential or full tree returns `409`. Live membership unavailable returns `503`.

`GET /api/midnight/membership` takes no account credentials and returns `{ "merkleRoot": "<64 hex characters>", "leaves": ["<64 hex characters>"], "epoch": 1 }`. Leaves are ordered and can be empty. Use the snapshot as a unit. An unavailable live registry returns `503`.

The loopback helper on the analyst's machine exposes two routes. The browser sends JSON and its configured frontend origin. The helper only listens on `127.0.0.1:6301` by default.

| Local route | Request body | Success |
| --- | --- | --- |
| `POST /status` | `{}` | `200 { "ready": true, "commitment": "<64 hex characters>" }` or `null` in the commitment field before setup |
| `POST /enrollment` | `{}` | `200 { "commitment": "<64 hex characters>" }` |
| `POST /proof-jobs` | Same payload as `/proof` | `202 { "id": "<local job id>" }` |
| `POST /proof-jobs/status` | `{ "id": "<local job id>" }` | `202 { "pending": true }` or `200 { "proof": "<serialized proof>" }` |
| `POST /proof` | `{ "type": "domain", "value": "example[.]test", "category": "phishing", "leaves": [], "merkleRoot": "<64 hex characters>", "contractAddress": "<64 hex characters>" }` | `200 { "proof": "<serialized proof>" }` |

Fetch `contractAddress` from `GET /api/health` under `dependencies.midnight`. A missing local membership or mismatched root returns `409`. A busy prover returns `429`. A local proving or credential service failure returns `503`. The secret stays on the device.

### Login

`POST /api/auth/login`

```json
{
  "username": "analyst.demo",
  "password": "<password>",
  "invitation": "<first-login-token>"
}
```

| Field | Mock rules |
| --- | --- |
| `username` | Required string, 1–40 characters. Lookup lowercases the value. |
| `password` | Required string, 1–128 characters. |
| `invitation` | Optional string, at most 128 characters. Required for an account whose `firstLogin` is true. Omit for routine sign-in. |

Success returns `Account` and replaces the previous browser session. Invalid fields, wrong credentials, or an invalid or expired first-login token return `401` with the same generic message. The mock invitation expires after 24 hours. The frontend obtains its token from the first-login link, then sends it in the login body.

### Logout and account lookup

- `POST /api/auth/logout` sends `{}`. It invalidates the session if present, expires the cookie, and returns `200 { "ok": true }` even if the session is already absent.
- `GET /api/account/me` accepts the session cookie and returns `Account`. A first-login session can call this endpoint and inspect `firstLogin`. An absent or expired session returns `401`.

### Registration and invitations

`POST /api/auth/register` and `POST /api/admin/invitations` are compatible direct analyst invitation routes for administrators. Both take the same body. The consortium access screen uses join-request approval. It does not resend an invitation for an existing account.

```json
{
  "username": "analyst.demo",
  "displayName": "Demo Analyst",
  "email": "analyst@example.test",
  "role": "analyst",
  "sector": "Healthcare"
}
```

All fields are required in the mock. `username` is trimmed and lowercased. It must have 3–40 ASCII letters, digits, dots, underscores, or hyphens. `displayName` is trimmed and must contain 1–100 characters. `email` is a valid email address up to 200 characters. `role` must be `"analyst"` and `sector` uses the enum below. Success creates an account with `firstLogin: true` and returns:

```json
{
  "invitation": "<first-login-token>",
  "initialPassword": "<generated-initial-password>",
  "username": "analyst.demo",
  "email": "analyst@example.test"
}
```

The two direct invitation routes return credentials for administrator delivery. The join-request approval flow handles automated email when configured. Errors are `400` invalid fields, `401` missing session, `403` wrong role or incomplete first login, and `409` duplicate username.

### First-login password change

`POST /api/auth/change-password`

```json
{ "password": "<new-password>" }
```

Requires the first-login session cookie and a password of 12–128 characters in the mock. Password confirmation is a local form field. On success, invalidate the invitation and prior sessions, return the updated `Account` with `firstLogin: false`, and issue a fresh session cookie. Errors are `400` invalid password, `401` absent or expired session, and `409` no pending first-login change.

### Profile update

`PATCH /api/account/me`

```json
{
  "displayName": "Updated Analyst Name",
  "email": "updated@example.test"
}
```

The current form sends both fields. Both are required under the mock's strict body validator and use the registration field rules. The server updates the session owner's profile and returns `Account`. Attempts to send role, username, sector, or other extra fields fail validation. Errors are `400` invalid fields, `401` absent session, and `403` incomplete first login.

### Demo session and health check

- `POST /api/demo` accepts one required field, `role`, from the role enum. It creates a synthetic account in the mock Healthcare workspace, returns `Account` with `demo: true`, and sets the session cookie. Invalid role or body returns `400`. Keep this off the production API. The client-side Bank A, Telco B, and Hospital C selector supplies example IOC input and is independent of this endpoint.
- `GET /api/health` accepts no credentials, body, or query inputs in the mock. Its `200` response identifies the mock as available. Define production health and any degraded dependency behavior before changing this JSON contract.

## Threat, campaign, warning, and admin requests

### Indicator submission

`POST /api/threats/submit`

The optional `Idempotency-Key` request header accepts 32–96 letters, digits, underscores, or hyphens. Generate a fresh random key for each new attempt. After a timeout or retryable response, send the same key with the same validated request fields. The backend returns the original submission ID and tracking token. Reusing the key with changed fields returns `409`. In the live backend, the supplied key becomes the tracking credential. Keep it out of URLs and logs.

```json
{
  "type": "domain",
  "value": "account-verify[.]example",
  "category": "phishing",
  "detectedAt": "2026-12-11T10:30:00.000Z",
  "sector": "Healthcare",
  "techniques": ["T1566", "T1078.001"],
  "proof": "mock:00000000-0000-4000-8000-000000000001"
}
```

| Field | Required | Mock rules |
| --- | --- | --- |
| `type` | Yes | Indicator type enum. |
| `value` | Yes | Sanitized observable, trimmed, 1–512 characters. |
| `category` | Yes | Threat category enum. |
| `detectedAt` | Yes | ISO 8601 UTC timestamp. The browser sends `Date.toISOString()`. |
| `sector` | No | Sector enum. Omit when unspecified. |
| `techniques` | No | Array of up to 20 MITRE ATT&CK IDs matching `^T\d{4}(\.\d{3})?$`. |
| `proof` | Yes | Mock string with the `mock:` prefix followed by 36 hex or hyphen characters. The live Midnight proof package and canonical-hash handoff remain open. |

Submit anonymously. The browser sends no account cookie, account credential, company name, or per-company API key. The backend validates and canonicalizes data, verifies membership against the active Midnight root, and handles member-scoped duplicate prevention. The mock checks the proof's shape and rejects reuse of the same proof string. It does not perform cryptographic verification or simulate member-scoped nullifiers.

`202 Accepted` returns `{ "id": "sub-…", "stage": "RECEIVED", "trackingToken": "<opaque-token>" }`. Acceptance means processing has started. The mock returns `400` for malformed inputs, missing or invalid-shaped proof, and extra fields. It returns `409` for replay of a mock proof. Production needs agreed safe outcomes for invalid, expired, or revoked membership proofs, duplicate indicators, retries, and idempotency.

### Records and collections

GET requests below have no JSON body. `:id` is the only implemented path input where applicable. Collection controls listed here are requirements for the production contract or existing client-side filters. The current mock takes no server-side filter or pagination inputs.

| Endpoint | Record selection and ordering | Endpoint-specific behavior |
| --- | --- | --- |
| `GET /api/submissions/:id` | Submission ID returned by intake. Admin session or its bearer tracking token. | Admins can inspect all authorized records. The token gives only scoped access. Return the current stage and safe optional fields. Return `404` when the record is unavailable after credential checks. The status screen polls about every 1.2 seconds. |
| `GET /api/admin/submissions` | Admin collection. Mock returns newest submissions first. | Client filters by stage. Agree pagination, stage filters, sorting, and retry or failure filters for live use. The current view polls about every 2 seconds. |
| `GET /api/threats/feed` | Admin collection of sanitized indicators. Mock includes published submissions and fixtures. | Client searches observable value and hash, and filters type, category, confidence, sector, and minimum observation date. Agree live search, sort, and pagination inputs. Include an authorized `campaignId` when a drill-down is available. |
| `GET /api/campaigns/:id` | Campaign ID from an authorized warning, indicator, or submission. | The mock grants admins visibility across campaigns, analysts session visibility through their scoped warnings, and bearer-token visibility to the linked published campaign. After credential checks, unknown or inaccessible IDs return `404`. |
| `GET /api/receipts/:id` | Receipt ID from an authorized warning or submission. | The mock grants admin, scoped warning, or matching submission-token access. A generated receipt becomes available at `ANCHORED`. Unavailable details return `404`. The client constructs a Cardanoscan Preprod link only for a valid 64-character hex hash and a receipt that is not marked `demo`. |
| `GET /api/warnings` | Server-scoped company warning feed or admin warning list. The mock includes the analyst's company sector plus `All sectors`; admins see all mock warnings. | Client filters by title, severity, sector, and confidence. The feed and notification checks poll about every 3 seconds. Define live ordering, pagination, and a replay cursor before relying on the list for notification catch-up. |
| `GET /api/warnings/:id` | Warning ID from the feed, dashboard, notification, or activity log. | Uses the same scope as the warning list. Unknown or unauthorized IDs return `404` after session validation. Returns the authorized campaign reference and an optional receipt reference. |
| `GET /api/admin/activity` | Admin-only list of account events, anonymous submission status summaries, and created warnings. Mock returns descending timestamp order. | The warning entries supply the created-warning log. The client filters by event type and minimum date. Agree live pagination, filters, and retention. The mock projects current submission status and does not persist a full transition history. The view polls about every 3 seconds. |
| `GET /api/workspace` | Snapshot for the signed-in analyst or admin. | Return scoped warnings, campaigns, counts, and seven daily warning buckets. Calculate all aggregates under the caller's access scope. The mock dashboard polls about every 3 seconds. |

### State and record references

- The mock stage order is `RECEIVED → VALIDATED → PRIVACY_VERIFIED → ANCHORED → CORRELATED → PUBLISHED`. The UI also supports terminal `REJECTED`. The root architecture puts anchoring before correlation. Confirm the backend's final stage semantics where older planning documents show a different order.
- Keep a submission's `id` stable across retries. Supply `retrying: true` alongside the current stage when authorized, with a safe reason if available. The mock advances on elapsed time and has no real retry engine.
- A missing optional proof flag, graph, receipt ID, or campaign ID is represented by an omitted field. The browser displays unavailable states or hides actions that require the missing value. Define what makes a live receipt submitted versus confirmed and what proof outcome means on a multi-submission warning.
- Use stable IDs across endpoint relationships. `Warning.campaignId` resolves via the campaign detail route. `Warning.receiptId` and `Submission.receiptId` resolve via the receipt route. `Activity.reference` resolves by kind. Include only references the caller may follow.

## Response shapes

The following is TypeScript-style notation for JSON. `?` indicates an omittable field. All date-time values are ISO 8601 UTC strings. Use coarse buckets for public submission-related timestamps and on-chain time windows as defined by the privacy requirements.

```ts
type Role = "analyst" | "admin";
type Sector = "Banking" | "Telecom" | "Healthcare" | "Government"
  | "Energy" | "Enterprise" | "Other";
type WarningSector = Sector | "All sectors";
type Severity = "critical" | "high" | "medium" | "low";
type Confidence = "unverified" | "corroborated" | "validated";
type IndicatorType = "domain" | "ip" | "url" | "file_hash" | "email_pattern" | "asn" | "other";
type Category = "phishing" | "malware" | "c2" | "ransomware"
  | "credential_stuffing" | "ddos" | "other";
type Stage = "RECEIVED" | "VALIDATED" | "PRIVACY_VERIFIED" | "ANCHORED"
  | "CORRELATED" | "PUBLISHED" | "REJECTED";

type Account = {
  username: string; displayName: string; email: string; role: Role; sector: Sector;
  firstLogin?: boolean; demo?: boolean;
};
type InvitationPreview = {
  invitation: string; initialPassword: string; username: string; email: string;
};
type SubmissionAccepted = {
  id: string; stage: "RECEIVED"; trackingToken: string;
};
type Submission = {
  id: string; stage: Stage; timeWindow: string; proofVerified?: boolean;
  failureReason?: string; retrying?: boolean; campaignId?: string; receiptId?: string;
};
type Indicator = {
  type: IndicatorType; category: Category; value: string; detectedAt: string;
  sector?: Sector; techniques?: string[];
  hash: string; campaignId?: string; corroboration: number; confidence: Confidence;
};
type Evidence = { id: string; relation: string; summary: string; weight: number };
type Campaign = {
  id: string; name: string; category: string; summary: string; confidence: Confidence;
  score: number; firstSeen: string; lastSeen: string; sector: WarningSector;
  indicators: Indicator[]; evidence: Evidence[];
  zkVerified?: boolean; transactions?: { txHash: string; demo?: boolean }[];
  graph?: {
    nodes: { id: string; label: string; type: string }[];
    edges: { id: string; source: string; target: string; evidenceId?: string }[];
  };
};
type Receipt = {
  id: string; txHash: string; commitment: string; timeWindow: string; demo?: boolean;
};
type Warning = {
  id: string; title: string; summary: string; sector: WarningSector; severity: Severity;
  confidence: Confidence; issuedAt: string; expiresAt?: string; campaignId: string;
  mitigations: string[]; proofVerified?: boolean; receiptId?: string;
};
type Activity = {
  id: string; kind: "Account" | "Submission" | "Warning";
  description: string; at: string; reference?: string;
};
type WorkspaceSummary = {
  warnings: Warning[]; campaigns: Campaign[];
  volume: { day: string; high: number; other: number }[];
  counts: { warnings: number; critical: number; campaigns: number; verified: number };
};
```

- `Indicator.hash`, `Receipt.txHash`, and `Receipt.commitment` are 64-character hexadecimal values in the mock. Return the safe defanged indicator in `Indicator.value`. `corroboration` and counts are nonnegative integers. `Campaign.score` and `Evidence.weight` are 0–1 fractions.
- Campaign detail may include the server-projected `zkVerified` result and authorized `transactions`. For a session, the mock uses explicit outcomes and receipts from visible warnings. For an anonymous tracking token, the mock exposes only its linked submission’s proof result and receipt. The UI labels simulated hashes and derives Cardanoscan Preprod URLs from valid transaction hashes.
- Graph edge `source` and `target` are IDs from `nodes`. If `evidenceId` is provided, it resolves to an entry in the same campaign's `evidence` array. If per-edge evidence is unavailable, campaign-level evidence remains usable.
- In the dashboard, `volume` runs oldest to newest and `day` is a short weekday label. `high` counts high and critical warnings, and `other` counts medium and low warnings. `counts.verified` counts warnings whose `proofVerified` is true. The mock includes synthetic historical chart data.
- For `Activity.kind: "Submission"`, `reference` is a submission ID. For `"Warning"`, it is a warning ID. The mock account rows omit a reference. Keep account audit entries separate from anonymous submission data.

### Mapping from internal stage records

| Internal schema | Projected frontend fields |
| --- | --- |
| [IOC](../schemas/ioc.schema.json) | `iocHash → hash`, `iocType → type`, `canonicalValue → value`, `timestamp → detectedAt`, `targetSector → sector`, `mitreTechniques → techniques`, `corroborationCount → corroboration`, and `confidenceState → confidence`. The browser currently expects `value`, `corroboration`, and `confidence`; agree a fallback or update the model if any is unavailable. |
| [Submission](../schemas/submission.schema.json) | `submissionId → id`, `status → stage`, authorized verification result `→ proofVerified`. Derive the coarse `timeWindow` and attach authorized links server-side. Exclude raw proof, nullifier, Merkle root, and exact internal timestamps from browser payloads. |
| [Campaign](../schemas/campaign.schema.json) | `campaignId → id`, `primaryCategory → category`, `confidenceState → confidence`, and `confidenceScore → score`. Resolve `iocHashes` to permitted `indicators`. Agree the summary, single display sector, and stable edge and evidence IDs because the internal schema does not supply them in the browser format. |
| [Warning](../schemas/warning.schema.json) | `warningId → id`, `targetSector → sector`, `confidenceState → confidence`, `recommendedMitigations → mitigations`, and `zkVerified → proofVerified`. Map an authorized transaction reference to a `receiptId` if available. |
| [Receipt](../schemas/receipt.schema.json) | `receiptId → id` and `iocCommitment → commitment`. Preserve `txHash` and safe `timeWindow`. The browser derives the explorer link; the internal submission ID and nullifier stay out of this response. |

Internal sector enum values use lowercase names. The current frontend uses display-case sectors and represents `all` as `All sectors`. Agree the mapping for `Other`, which exists in the IOC and frontend sector enums and is absent from the shared warning schema.

## Planned warning stream

`WS /ws/alerts` is described in the implementation plan. The current frontend does not connect to it. It refreshes `GET /api/warnings` and shows a company notification when it sees a new warning ID after its initial read. Admins see the created-warning log.

The live client and backend need to agree on handshake authentication, subscription frames if any, warning event payloads, stable event identity, update and ordering semantics, and a reconnect cursor or replay policy. The server must determine who receives each warning. Maintain the REST list and detail endpoints for historical access. The frontend's current ID-based polling behavior does not represent updates to a known warning as new notifications.

## Production integration decisions

1. **Proof intake.** Agree the real proof envelope, canonical IOC hash preparation, privacy-safe retry behavior, and machine-readable validation and rejection codes. Simulated proofs and the demo session route belong in the mock environment.
2. **Account onboarding.** Agree delivery responses, invitation expiry and resend behavior, first-admin provisioning, session renewal, and whether a dedicated invitation route is warranted. Email verification and account recovery are outside the current build.
3. **Privacy and audit.** Normal intake logs omit caller IP, User-Agent, contributor identities, raw proofs, and tracking tokens. The internal submission audit allowlist is `submissionId`, `iocHash`, `zkNullifier`, `merkleRoot`, `status`, and `timeWindow`, plus the encrypted `auditorTag` only if the optional investigation capability ships. The frontend receives a smaller authorized activity projection. Cardano commits only the salted IOC commitment, category, coarse time window, and nullifier through the consortium relayer.
4. **Collection contracts.** Agree cursor and page size conventions, stable sorting, filter names, and whether a new response envelope is needed. Update the frontend along with any change from raw arrays. A submission-history API keyed to a company account would conflict with anonymous intake; current tracking is by capability.
5. **Backend verification scenarios.** Reuse the [integration tests](tests/workspace.test.mjs) for account and admin boundaries, anonymous intake and tracking, and warning-to-campaign-to-receipt links. Replace demo proof and invitation helpers with live test fixtures before running against live services.
