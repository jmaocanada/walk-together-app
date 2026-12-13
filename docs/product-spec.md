# Walk Together | 在主里同行 — product specification

Status: draft for iterative review. This specification uses the [pastoral vision](2027年国语堂以弗所书祷伴计划.docx) as the ministry source and the requested feature set as the product scope.

## Purpose and interface

Help church members memorize Scripture, build relationships, and pray for one another. The participant home shows the current assignment, the three check-in activities, partner or pending status, and unread activity. Plan history, profile settings, and the notification inbox remain easy to reach. Administrators get a separate workspace for setup and reporting. A dual-role account can switch between the two views.

Support English and Simplified Chinese on every screen, including sign-in. Use translation catalogs, localized dates, and a language switch that preserves the current task. Scripture translation is a separate setting from interface language. Use the supplied [open Bible artwork](Open%20Bible,%20Walking%20Together.png) as the proposed logo, with readable app text beside it. Design for phones first and support keyboard navigation, visible focus, and accessible form labels.

## Accounts, invitations, and organization membership

One Firebase Auth identity can hold the Participant role, the Administrator role, or both for an organization. Start with one church and scope memberships, invitations, seasons, plans, and access checks by organization ID. Organization creation and switching can come later.

| Invitation type | Access after redemption |
| --- | --- |
| User | Participant |
| User + administrator | Participant and Administrator |
| Administrator | Administrator |

Use three invitation **types**, with individual expiring, revocable codes as the proposed default. An authorized backend issues codes and redeems them after sign-in, granting only the roles embedded in the invitation. An existing membership can add roles with another invitation. Use hashed codes, rate limits, and a transaction that records redemption and grants membership together. An authenticated account without a redeemed invitation has access only to onboarding. Bootstrap the first administrator through a maintainer-controlled process.

Offer email/password with verification and password reset, plus Google, Apple, and Microsoft. Keep linked sign-in providers under one account through an authenticated linking flow. During onboarding collect email, phone, preferred language, and a pairing group labeled **Brothers / 弟兄** or **Sisters / 姊妹**. Prefill provider email or phone when supplied and let the person confirm or complete the fields. A provider email may be an Apple relay address. If a phone number is supplied manually, treat it as an unverified contact number. Keep contact details private by default. Remember the signed-in identity through Firebase Auth persistence and remember the preferred locale on the device. Offer session-only sign-in for shared devices and clear the authenticated session on sign-out. [Firebase Auth persistence](https://firebase.google.com/docs/auth/web/auth-state-persistence), [Apple sign-in](https://firebase.google.com/docs/auth/web/apple), [Microsoft sign-in](https://firebase.google.com/docs/auth/web/microsoft-oauth)

## Seasons, plans, cycles, and Scripture

- **Season** is the annual container. It has a title, start date, end date, and ordered plans. **Plan** is a dated period within a season. It can follow a calendar quarter or use custom dates, as Ephesians does.
- Each plan has an organization time zone and one cadence: daily, weekly, or every two weeks. Generate a draft schedule from the plan start date, preview the dates and any shortened final cycle, then let the administrator review and adjust boundaries before publishing. Cycle dates must stay inside the plan, stay ordered, and avoid overlaps. Dates are inclusive in the UI. Preserve past schedules and completed records when a plan changes or is archived. Apply edits to future work with a review step when people have already enrolled.
- Each cycle has an ordered list of one or more Scripture references. Support individual verses, ranges, and multiple passages without a three-passage limit. Store references independent of translated text. Start by displaying localized references. Later resolve the selected language and approved Bible edition through a server-side adapter, display required attribution, and fall back to the reference if the text is unavailable. Keep API credentials on the server and cache only as edition terms permit. [API.Bible version availability and licensing](https://care.api.bible/article/382-which-bible-versions-are-available)

## Enrollment, matching, and check-ins

Participants browse published seasons, select a plan, and join it. Season participation is derived from plan enrollment. Enroll and match within the same organization, plan, and Brothers or Sisters group. Use a trusted server operation to choose randomly among eligible unmatched people. For Ephesians, prefer a different partner from earlier plans and someone from a different small group when that information is available. If the eligible pool is empty, show **Partner pending / 等待配对** and try again on a compatible enrollment or an administrator action. Joining again must return the existing enrollment. A transaction prevents two concurrent joins from claiming the same person. Notify both participants once a pair is assigned.

Administrators can override a match within the same pairing group, review who is affected, and record the effective change. Reassignment closes the former pairing for new activity and opens a new pairing. Preserve existing check-ins and isolate each pairing's history. Notify affected participants. Changes to pairing group or withdrawals must be handled explicitly so an active pairing is never silently reassigned.

Each person can record writing Scripture from memory, reciting it together, and praying for one another. For Ephesians, encourage a roughly ten-minute call for recitation, a brief reflection, and prayer. Each participant controls their own completion. Their assigned partner can see progress and acknowledge it. Acknowledgment or a media upload alone does not complete the cycle. Show pending status and allow self check-ins while someone waits for a partner. Prayer requests are shared directly during the call.

## Private partner communication and notifications

- The first scheduling screen lets an active pair suggest a date and time, confirm, decline, counter with a different time, or cancel. The server validates the proposed time against the cycle using the church calendar. Each participant sees the time in their device’s time zone. The proposal belongs to its exact pairing and cycle. Replacement partners start with a blank schedule. Notifications link to the cycle without including the proposed time.
- For a cycle, a participant can capture or upload a photo, record audio by holding the microphone control, or share both. Include an accessible start/stop control, recording/preview status, and a deliberate Send action. Provide a fallback when device permissions are denied or recording is unavailable. Apply file type and size rules, strip image location metadata where practical, and clean up failed or abandoned uploads. Send a partner notification after successful sharing.
- Provide a private pairing chat for arranging the phone call. A proposed date/time can be a simple message or an explicitly labeled local time. When a pairing ends, its thread is read-only for the original two participants for 30 days, then the messages and media are deleted. A sender can delete their own message, photo, or recording for both participants. A replacement partner and administrators have no access to the ended pairing's content.
- Only the author and their partner for that specific pairing may access its media and chat. Administrators have no access through their admin role. Authorize every media read using the signed-in identity and pairing, including when fetching the actual object. Do not distribute persistent public or bearer download links. Keep content and contact details out of notifications, analytics, logs, fixtures, and reports. Cloud Storage for Firebase requires Blaze for a live project. [Firebase Storage billing requirements](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024)
- For the web app, use a private Firestore-backed inbox with an unread indicator for pairing, reassignment, evidence, and new chat activity. Write events on the server, make retries idempotent, and show messages in the recipient's chosen language. Firebase In-App Messaging currently supports iOS, Android, and Flutter. Web push can use Firebase Cloud Messaging later if approved. SMS and email are later channels. [Firebase In-App Messaging platforms](https://firebase.google.com/docs/in-app-messaging), [Firebase Cloud Messaging for web](https://firebase.google.com/docs/cloud-messaging/web/get-started)

For chat and media, test the 30-day retention window and sender deletion policy against synthetic content. Store media objects under the same pairing as the attachment record, and check identity, the original pairing, and expiry on each read. Expire both the record and its object so deletion cannot leave a directly accessible copy. Run phone capture tests over trusted HTTPS because browsers require a secure context for camera and microphone access. The current Wi-Fi HTTP preview can be used for call scheduling. [MDN camera and microphone requirements](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia#privacy_and_security)

## Administrator reporting

Show enrolled, paired, and pending counts and per-activity and overall completion for each cycle, with plan and season rollups. A participant completes a cycle when all three activities are checked. Proposed denominator is participants eligible for that cycle, including those pending a partner and excluding cycles before enrollment or after withdrawal. Exclude future cycles from plan and season completion totals. Sum eligible and completed participant-cycle counts for rollups, display both numbers, and show no rate for a zero denominator. Count distinct people separately where useful. Show organization-scoped statistics without publishing rankings or including uploads, messages, contact details, or prayer content.

## Decisions before affected releases

Confirm the ministry calendar and preferences for repeat and cross-group matches before publishing the Ephesians schedule. Confirm the church time zone, signup windows, and how late enrollment and withdrawals affect reports. Confirm approved English and Simplified Chinese editions and distribution terms. Before collecting real profile or partner content, confirm phone visibility and consent, media and chat access, retention, deletion, and support procedures. Live deployment, billing, and shared Firebase changes require maintainer approval.
