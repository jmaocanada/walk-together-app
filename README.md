# Walk Together | 在主里同行

**一起背经，彼此代祷**

**Learn Scripture by heart. Pray for one another.**

Walk Together is a volunteer-run bilingual web app for Scripture memorization and prayer partnerships. The first season is the 2027 Mandarin congregation Ephesians program. See the [pastoral plan brief](docs/first-plan.md), [product specification](docs/product-spec.md), and [build plan](docs/build-plan.md).

## Start developing

Install Git and Node.js 22.12 or a newer supported LTS release. From the project folder in PowerShell, run:

```powershell
npm.cmd ci
npm.cmd ci --prefix functions
npm.cmd run emulators
```

In a second PowerShell window, from the same folder:

```powershell
npm.cmd run emulators:bootstrap
npm.cmd run dev
```

Open the URL that Vite prints. To test on a phone, connect it to the same trusted Wi-Fi as the computer, run `npm.cmd run dev -- --host`, and open the **Network** URL in the phone browser. Vite passes the account requests to the emulators on the PC. Sample check-ins are stored per account in each browser. The original anonymous prototype check-ins stay separate.

### Try invitation-only onboarding

1. Keep the seven-character code printed by `emulators:bootstrap`. Select **Create account** in the app and validate the invitation first. Then enter a fictional email such as `volunteer@example.test` and a test password.
2. Open the verification link printed in the emulator PowerShell window **on the PC**. Back in the app, select **I’ve verified my email**.
3. Enter a fictional display name and contact number such as `416-555-0101`, choose Brothers or Sisters and a preferred language, and complete onboarding. The invitation is already linked to the new account. The default bootstrap invitation grants both roles.
4. Switch to **Administrator** to create participant, administrator, or combined invitations. For local testing, you can also run `npm.cmd run emulators:bootstrap -- user`, `npm.cmd run emulators:bootstrap -- admin`, or `npm.cmd run emulators:bootstrap -- both`. Test another account in a separate browser profile or after signing out. Accounts without a verified email and a redeemed invitation cannot open the participant workspace. A participant-only account should see an access message at `/admin`.
5. Reload after sign-in to check the selected language and session. For a shared device, clear **Remember me on this device** at sign-in. To try password reset, request a reset link and open the link printed by the emulator on the PC.

Run `npm.cmd run build` to check types and build the UI. While the emulators are running, run `npm.cmd run test:onboarding` to verify permissions and invitation behavior. Tests add fictional records to the emulators. Account and invitation data reset when the suite stops unless imported separately.

### Draft and publish Scripture schedules

In **Administrator → Plan administration**, choose **Import 2027 Ephesians** to open a draft with the three plans and all 52 ordered references. The imported cycle dates are provisional. Confirm them with the ministry lead before using the schedule with participants.

For a new season, enter its dates and titles in both languages, then add a plan. Set its cadence and choose **Generate cycle dates**. Short intervals at the end are shown in the date preview. Select the default Bible book, then open **Paste passage list**. Use one line per cycle, separate multiple passages in a cycle with semicolons, or paste a single comma-separated list. For example, `1:3; 1:4` assigns two passages to the same cycle, while a new line moves to the next cycle. Preview the mapping before applying. Existing assignments stay in place unless you explicitly choose to replace them.

Edit individual cycle passages and dates as needed. **Save draft** keeps the schedule private to administrators. **Review and publish** shows the complete schedule before it becomes visible to participants. Publishing requires passages in every cycle and valid, ordered dates. Published schedules are read-only. **Archive season** keeps the schedule and its browser-saved check-ins available for review. The emulator test command also checks this schedule lifecycle and access rules.

### Test pairing with a PC and phone

1. Start the local emulators and run `npm.cmd run dev -- --host` on the PC. Open Vite’s **Network** URL on both devices, on the same trusted Wi-Fi. Two separate browser profiles on the PC also work.
2. In the administrator view, publish a test schedule and create two participant invitations. Register a different fictional account on each device. Pick the same pairing group for both. Keep the administrator account in a separate browser profile if you want to test reassignment.
3. On the PC, open a published plan and choose **Join this plan**. It shows **Waiting for a partner**. On the phone, join the same plan. Both accounts should show the other person’s display name and a pairing notification within a few seconds. Existing accounts can add or change a name under **Profile**.
4. Check off an activity on one device. The other participant should see it under **Partner check-in** and can acknowledge it. A third participant in the same group stays pending until there is someone available. Joining a different plan or pairing group uses a separate waiting list.
5. In **Administrator → Prayer partner management**, choose a plan, select two participants by display name, review who will return to the waiting list, and confirm. Codes distinguish duplicate or missing names. Former partners keep their own check-ins. Newly assigned partners see completion after it is shared in their current pairing. Earlier browser-only progress is carried into the account when its owner first updates or shares it.

The current profile only records the Brothers or Sisters pairing group. Matching prefers someone the participant has not been paired with earlier in the season. Matching across small groups can be added once that information is collected. No contact details or prayer requests appear in the partner view or notifications.

### Review completion reports and preview Scripture text

Open **Administrator → Completion reports**. The latest published season is selected by default. Archived seasons are available in the selector. Expand a plan to see each cycle and use **Refresh report** after checking in on another device. To test completion totals today, publish a fictional schedule that includes today’s date and have two test accounts join and check in. The 2027 Ephesians cycles remain marked upcoming while their dates are in the future. Report dates use the demo church’s `America/Toronto` time zone. Cycle pairing counts reflect current assignments for the people eligible in that cycle. Season enrollment counts distinct people, while completion totals count eligible participant-cycles.

On a published assignment, the **Scripture text** selector starts at **References only**. English and Simplified Chinese preview editions use clearly labeled fictional text for Ephesians 1:3 and 2:4–5 to demonstrate lookup and attribution. Other assignments keep their references visible. Approved Bible editions and a live text provider can be connected to the server lookup after distribution terms are confirmed.

### Schedule a prayer call

With two paired test accounts, open the same cycle of a published plan. On one device, choose **Suggest a time** under **Plan a prayer call**. Use a future time within the cycle. The form uses your device’s local time, and the server checks the cycle dates in the demo church’s `America/Toronto` time zone.

On the other device, look for the notification or open the same cycle. Confirm, decline, or suggest another time. Confirmation and cancellation appear on both devices. Notifications announce changes without including the proposed date or time. Archived cycles are read-only. When a pairing changes, the old call proposal is no longer visible, and the new pair starts with a blank schedule for that cycle.

### Message and share a memorization check-in

With paired test accounts, open the same published cycle and expand **Private partner chat**. Send a text message; the partner should receive an in-app inbox item and see it in the conversation. To share a photo, use the camera or choose a fictional test image. To share audio, hold the recording button or select a test audio file. Open the attachment from the other account. The sender can choose **Delete for both**; the item and its stored file are removed for both accounts. Use only synthetic test content.

When an administrator reassigns a participant, the former pair can read its old conversation for 30 days, but cannot send new messages or attachments. The replacement partner cannot open the former thread. After the 30-day window, the local cleanup task deletes messages and media. A participant with an admin role does not gain access through that role. Phone camera and live microphone access requires trusted HTTPS; selecting an existing file works in the local HTTP preview.

## Firebase emulators

For Windows, install Git, Node.js 22.12 or a newer supported LTS release, and [Eclipse Temurin Java 21](https://adoptium.net/temurin/releases/?version=21). Make sure `git`, `node`, and `java` are on your PATH. The emulator launcher also accepts a portable Java installation under `.firebase/java/` with `bin/java.exe` inside its extracted directory.

After installing the web and Functions dependencies as shown above, start the emulators from the project folder:

```powershell
npm.cmd run emulators
```

The first start downloads the emulator binaries. Open the dashboard at <http://127.0.0.1:4000>. Authentication uses port 9099, Firestore 8080, Functions 5001, and Storage 9199. Press Ctrl+C to stop the suite. The launcher uses the local demo project `demo-walk-together`, which needs no Firebase login or cloud project. Firestore denies direct client reads and writes. Storage denies direct client access; the local Functions backend validates each participant and pairing before returning private media. A local cleanup task runs every five minutes while the emulator launcher is open. Use fictional data in the emulators.

The [first build increment](docs/build-plan.md#first-iteration-handoff) is a local React, TypeScript, and Vite prototype with bilingual navigation, sample plan cycles, and completion-only check-ins.

## Volunteer workflow

Use a branch and pull request for each change. Describe what changed and how you verified it. For interface changes, check both languages and a phone-sized viewport. Confirm Firebase setup changes with the maintainers who operate the hosted environment.
