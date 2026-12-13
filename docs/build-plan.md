# Walk Together | 在主里同行 — build plan

Review this plan alongside the [product specification](product-spec.md). Each increment ends with a local demo and specific checks. Use React, TypeScript, and Vite for the web app. Add Firebase services through emulators as needed and use fictional accounts and content throughout development.

| Increment | Build and demo | Ready when |
| --- | --- | --- |
| 1. Bilingual local prototype | Use the supplied logo, render the 2027 season and its three plans, let people switch languages, and record the three check-ins in local storage. Use sample cycle dates, clearly identified, and Scripture references from the pastoral document. | The app builds, works at a phone viewport and with a keyboard in both languages, and remembers locale and check-ins after reload. Prior plans and their check-ins can still be opened. |
| 2. Invitations and accounts | Connect Auth, Firestore, and the trusted backend through emulators. Seed one fictional church and bootstrap its first admin. Implement email/password, onboarding, and admin/participant navigation. Issue three reusable 30-day codes at a time. | A single identity can hold both roles. Verify email verification, concurrent code reuse, expiry, revocation, role restrictions, and remembered versus shared-device sessions. |
| 3. Plan administration | Add draft, preview, publish, and archive flows for seasons, plans, and cycles. Add ordered passage editing and fixture-based 2027 plan import. | The server rejects out-of-range dates, invalid cadence, overlapping cycles, and empty assignments. Verify daily, weekly, and every-two-week previews, shortened final cycles, and preservation of recorded history. Verify that only organization administrators can publish. |
| 4. Enrollment, pairing, and check-ins | Implement idempotent enrollment, same-group matching, pending status, administrator reassignment, the pair's check-in view, and the notification inbox. | Concurrent enrollments never create duplicate matches. Test odd counts, plan and church isolation, the different-partner preference, reassignment history, and one assignment notification per recipient. Confirm the user and assigned partner see the intended check-in state. |
| 5. Reports and Scripture text | Add organization-scoped completion reports and live GetBible lookup for the public-domain English and Simplified Chinese editions. Show text in participant cycles and admin previews. | Fixtures verify denominators and rollups, including pending, late enrollment, withdrawal, and zero eligible participants. Verify multi-passage display, attribution, and reference fallback during provider failure. |
| 6. Partner chat and media | After reviewing privacy and access rules, add scheduling chat and image/audio sharing against Firestore and Storage emulators. Test camera, upload, recording, deliberate send, playback, notification, and cleanup. | Both original participants can use the content under the agreed policy. Signed-out users, unrelated users, replacement partners, and admins outside that pair are denied direct document and object access, including known paths. Check upload failure, deletion, permission denial, and real-device recording behavior. |
| 7. Release preparation | Prepare the local HTTPS walkthrough and prioritize current cycle work on the participant overview. Follow with separate hosted staging settings, email authentication, scheduled cleanup, and pilot support procedures. | Run the full invitation-to-acknowledgment flow on hosted staging with fictional accounts. Verify access rules, deletion and retention, email links, and phone flows before using live data. |

For increments that touch Firebase, test signed-out access, incomplete onboarding, owners, assigned partners, unrelated participants, admin-only and dual-role accounts, and membership in a different organization. Cover both reads and writes, including list queries and trusted backend authorization. Keep credentials, real identities, media, and emulator exports out of Git. Use branches and pull requests for shared work.

## Remaining work

### Before a church pilot

1. Approve a separate Firebase staging project and billing. Configure HTTPS Hosting, Auth, Firestore, Functions, and Storage. Wire the staging app to those services, retain the invitation gate, and schedule media cleanup.
2. Run the [pilot walkthrough](staging-pilot.md) with fictional accounts on the intended phones. Verify delivered verification and password reset emails, role access, private media, reassignment, and retention on staging.
3. Confirm the exact Ephesians cycle dates and the preferred English and Simplified Chinese editions. The local preview uses GetBible’s public-domain World English Bible and Simplified Chinese Union Version. Assign owners for account support, privacy requests, and participant withdrawals.

### Later features

- Add Google, Apple, and Microsoft sign-in and provider linking, with invitation enforcement during onboarding.
- Add opt-in web push notifications if the pilot needs them. SMS and email reminders follow separately from account verification emails.
- Add small group preferences for matching after confirming how the congregation wants to collect and use that information.
- Add organization setup and switching for additional churches. Verify isolation of memberships, invitations, schedules, reports, and private media before onboarding a second church.

## First iteration handoff

Build increment 1 first. Use one annual season, three ordered Ephesians plans, a plan and cycle selector, and a check-in screen with three toggles. Give each sample cycle a stable ID and store completion under that ID. Keep fixtures and both translation catalogs separate from the components. Verify the production build, both languages on a small viewport, and check-in persistence across reload and navigation. Review the prototype before connecting accounts or private content.

The complete Scripture references are ready to seed from the [first plan brief](first-plan.md). The prototype can use a small subset while exact dates remain under review. For the published calendar, ask the ministry lead to confirm how to handle weeks that meet or cross the April/May and August/September plan boundaries and whether repeat pairings are allowed when alternatives are exhausted.
