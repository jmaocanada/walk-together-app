# Walk Together staging pilot

Start with one administrator and two participants completing one cycle with fictional profiles and content. Use the local HTTPS preview for emulator testing, or use [hosted staging](https://walk-together-pilot-2027.web.app/) for verification emails and Canadian SMS.

## Local HTTPS preview on a phone

1. From the project folder, start the emulators and generate the three local invitation codes using the commands in the [README](../README.md). Install `mkcert` first if PowerShell cannot find it, or use existing local certificate files and skip certificate generation.
2. On the PC, use [mkcert](https://github.com/FiloSottile/mkcert) to create a certificate for the PC's Wi-Fi IP address. Use the IP printed by Vite or shown by `ipconfig`. This example uses `192.168.1.160`.

   ```powershell
   New-Item -ItemType Directory -Force .firebase/tls
   mkcert -cert-file .firebase/tls/preview.pem -key-file .firebase/tls/preview-key.pem 192.168.1.160 localhost 127.0.0.1
   $env:WALK_TOGETHER_TLS_CERT = '.firebase/tls/preview.pem'
   $env:WALK_TOGETHER_TLS_KEY = '.firebase/tls/preview-key.pem'
   npm.cmd run dev -- --host
   ```

3. On each test device, trust only the public `rootCA.pem` from the directory printed by `mkcert -CAROOT`. Keep `rootCA-key.pem` and `preview-key.pem` on the PC. For iPhones, follow Apple's [certificate trust instructions](https://support.apple.com/en-us/102390). Remove the test CA from the devices when finished.
4. On the same trusted Wi-Fi, open the HTTPS network URL printed by Vite and check that the browser accepts the certificate. The app proxies Auth and Functions to the emulators on the PC. Use the PC to open local email verification links.

## Two-person walkthrough

- Use the super user code for the administrator. Create a fictional season with a cycle that covers today, a second plan that starts within 14 days, and a later third plan. Confirm the landing page shows the first two plans. Reuse the participant code for two fictional accounts on separate devices. Check English and Simplified Chinese throughout.
- Have both participants join the same plan and pairing group. Verify the pending state, the partner's display name, the pairing notification, and partner acknowledgment of a check-in.
- Suggest a prayer call time on one phone, then confirm it on the other. Open a chat notification and verify it leads to the correct cycle.
- Check off one activity. Open **Review partner check-in** from the other account’s notification and confirm that activity. Check that the sender sees its confirmation. Confirm the other two and verify cycle completion in the administrator report. Uncheck one to verify that only its confirmation is cleared.
- Check off the activities on the overview. Use the top-right menu to open your profile, past cycles, invitation redemption, and the terms. Verify that an account with both roles can switch views and that each view displays its active role.
- Photo and recording controls are paused in the app, and the hosted backend rejects new uploads. The retention and access rules remain in effect for earlier content.
- Delete one sent attachment for both accounts. Reassign one participant with a third fictional account and verify the old chat is read-only for the original pair and hidden from the replacement. Use the emulator suite to verify expiry and cleanup without waiting 30 days.

## Hosted staging setup

**Walk Together Staging** uses the dedicated Firebase project `walk-together-pilot-2027` and the HTTPS site at [walk-together-pilot-2027.web.app](https://walk-together-pilot-2027.web.app/). To prepare a staging build, sign in to the Firebase CLI and run these commands from the project folder.

```powershell
npm.cmd run staging:config
npm.cmd run build:staging
```

The staging build writes to `dist-staging` and connects to the registered cloud app. The regular `npm.cmd run build` and local HTTPS preview continue to use the emulators.

Before the first deployment, approve the billing account and enable Blaze for Functions and Storage. Provision default Firestore and Storage in the chosen locations, set up the Functions service account, and keep Node.js 22 as the cloud runtime. Check the staging bucket’s retention and soft delete settings before treating a reset as irreversible. [Functions setup](https://firebase.google.com/docs/functions/get-started) · [Storage billing](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024) · [Cloud Storage soft delete](https://cloud.google.com/storage/docs/soft-delete)

Enable Email/Password in Firebase Auth and disable end-user account creation in Authentication settings. The invitation-checked Functions endpoint creates the account through the Admin SDK. Confirm `walk-together-pilot-2027.web.app` is an authorized domain and use Firebase’s verification and password reset templates. The hosted app sends both through Firebase Auth to the inbox. Check on a real test address and verify that direct signup fails before inviting pilot users. [Firebase account creation controls](https://firebase.google.com/docs/auth/users) · [Firebase verification emails](https://firebase.google.com/docs/auth/web/manage-users#send_a_user_a_verification_email)

After approval and provisioning, build the staging bundle and deploy using the dedicated config:

```powershell
npm.cmd exec -- firebase deploy --config firebase.staging.json --project walk-together-pilot-2027
```

This deploy includes the Firestore and Storage rules and the scheduled partner content cleanup. Check the complete role and media access rules with staging identities. Before involving the congregation, confirm the 2027 schedule and Scripture editions and assign owners for account support and privacy requests.

### Test phone signup on hosted staging

1. Open the staging site while signed out. Enter a valid invitation in **Create account**, select **Check invitation**, review the terms, then choose **Use phone number** after accepting.
2. Enter a Canadian mobile number you can access and select **Send text code**. Enter the six-digit code from the text and finish the profile. The verified number is filled in and kept private. Email and password are optional because phone sign-in has its own verification.
3. Reload to check the saved session. Sign out, then use **Sign in → Use phone number** to return to the same account. On a shared device, clear **Remember me on this device** when signing in.

The maintainer confirmed real SMS signup on a phone. Hosted smoke tests also verified returning sign-in, invitation redemption, and rejection of direct phone signup using fictional test numbers.

#### Deploy with phone signup enabled

The dedicated project has the **Phone** provider enabled, a Canada-only SMS region policy, and the staging site authorized for Firebase Auth. Keep end-user account creation disabled so that the invitation-checked backend creates new accounts. Firebase uses reCAPTCHA before sending a text. [Firebase web phone authentication](https://firebase.google.com/docs/auth/web/phone-auth)

Keep `WALK_TOGETHER_PHONE_AUTH_ENABLED=true` in the ignored Functions configuration file `functions/.env.walk-together-pilot-2027`. Run the following after approving the staging deployment.

```powershell
$env:VITE_ENABLE_PHONE_AUTH = 'true'
npm.cmd run build:staging
npm.cmd exec -- firebase deploy --config firebase.staging.json --project walk-together-pilot-2027 --only functions,hosting
```

Deploy Functions and Hosting together when changing signup or sign-in. For changes to Firestore or Storage rules, use the full deployment command above.

### Review and version the terms

Before inviting the congregation, confirm the ministry operator, privacy contact, and retention policy. Update both languages of the [Terms of Use and Privacy Notice](Walk_Together_Terms_and_Privacy_EN_ZH.md) and bump the version in [terms-version.json](../functions/terms-version.json) whenever the agreement changes. Git preserves the earlier wording. Deploy Functions and Hosting together so the version displayed by the app matches the version the backend accepts.

Use the emulator to verify an unchecked box after invitation validation and that signup stays blocked until acceptance. A successful registration has an entry at `organizations/{organizationId}/termsAcceptances/{uid}/versions/{version}`, with the version, locale, and Firestore server timestamp. Normal client accounts cannot read or write these entries. The staging reset removes them with the test organization’s other records. Earlier accounts keep their existing sign-in access, and acceptance is recorded only when a person explicitly agrees in the new registration flow.

### Install and test device notifications

On Android, use Chrome’s **Install app** or **Add to Home screen** command. On iPhone or iPad running iOS or iPadOS 16.4 or later, open the site in Safari, tap **Share → Add to Home Screen**, then open the installed app and sign in. In the participant view, choose **Menu → Device notifications → Enable notifications**. The local emulator receives in-app notices and can test installation and the offline screen. Live device alerts need the authorized staging setup below. [Apple Web Push](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers)

After maintainer approval, confirm that the FCM HTTP v1 and FCM Registration APIs are enabled in the dedicated staging project. In **Firebase project settings → Cloud Messaging → Web Push certificates**, generate or use the project’s Web Push key pair. Copy its public VAPID key. Verify that the Functions runtime service account can send FCM messages. [Firebase web setup](https://firebase.google.com/docs/cloud-messaging/web/get-started) · [Firebase messaging permissions](https://firebase.google.com/docs/projects/iam/permissions)

Set `WALK_TOGETHER_PUSH_ENABLED=true` in the ignored `functions/.env.walk-together-pilot-2027` file. Refresh the app configuration with `npm.cmd run staging:config` to include the Firebase sender ID. Set `$env:VITE_FIREBASE_VAPID_KEY` to the public key in PowerShell before running the staging build. Keep the SMS build flag if SMS signup is enabled. Deploy Functions and Hosting together to publish the inbox trigger and service worker.

Using two paired test accounts, enable alerts on the receiving phone, then background the app. Check that a self check-in, private chat, and call proposal each deliver a notification and that tapping it opens the inbox. Check that notifications stop after opt-out or sign-out. The service worker caches only the public offline fallback. Firebase Cloud Messaging has no per-message charge. Functions and Firestore usage count against the project’s existing allowances. [Firebase pricing](https://firebase.google.com/pricing)

### Verify cycle-start reminders

The `notifyCycleStarts` job runs daily at 4 a.m. in `America/Toronto`. For a starting plan it keeps advance manual assignments and pairs participants who still need a partner in the same pairing group. Each enrolled participant gets one plan-start notice with their pairing status. On later cycle start dates, each active participant gets a cycle-start notice. Participants who enabled device notifications also receive a push alert. When the notice has a cycle, the inbox item opens it.

The first time both partners have the same activity confirmed during a cycle, `notifyFirstCompletedPair` sends one plan-wide encouragement notice. The signed-in inbox shows both display names when available. Device alerts announce the milestone.

For plan notices, search Cloud Logging for `Plan push submission` in the `pushPartnerUpdate` function. Each entry records the number of registered devices, FCM acceptances, invalid registrations, and other failures, without logging device tokens or names. An FCM acceptance records submission and does not confirm that the phone displayed an alert.

With the local emulators running, run `node --test scripts/cycle-reminders.test.cjs scripts/plan-launch.test.cjs` to check date selection, pairing, recipient eligibility, streaks, and retry behavior. After an approved Functions and Hosting deployment, verify the daily job in Cloud Scheduler. Use an enrolled account with push enabled and a cycle starting on the test date to check both the device alert and inbox.

### Verify an update on an installed iPhone

The footer shows the build ID on the sign-in screen and after sign-in. It is generated when the web bundle is built and uses the UTC format `YYYYMMDD-HHmmss.SSS`. Compare the installed app’s ID with the current hosted build when investigating an update.

With **Badges** enabled in iOS notification settings for Walk Together, check that a new push updates the Home Screen icon. Open the inbox and mark its unread notices as read. The icon badge clears when the inbox has no unread notices.

1. Before an approved Hosting deployment, sign in with a test account in both Safari and the installed Home Screen app. Leave the installed app on the overview and return to the Home Screen so the app stays in the background.
2. Deploy a build with an identifiable change. Check that `/`, `/index.html`, and `/admin` respond with `Cache-Control: no-store`, the service worker and manifest revalidate, and the current hashed JS and CSS are marked immutable. Request a nonexistent `/assets/example-old.js` and confirm it returns HTTP 404. Repeat the `/` check with `?inbox=1`.
3. Resume the installed app. It may continue showing the already-open screen. On the next full navigation, check for the new build and verify the remembered sign-in, cycle data, and language. Try opening a push notification and repeat the launch in Safari. An installation already stuck in a page from before this fix may need one close and reopen to load the recovery screen for the first time.
4. After opening the updated app online, go offline and open it again. Check for the connection message. Restore the connection and retry. Confirm the app opens with the same account and without reinstalling. On a local preview, also block the entry JavaScript request, then unblock it and select **Reload app** to exercise the separate startup recovery screen.

## Reset hosted staging

The operator commands use Google Application Default Credentials with access to the dedicated staging project. Use `gcloud auth application-default login` with the appropriate Google account, or point the current shell at the credential file created by the Firebase CLI. On Windows with one Firebase CLI account, run the following from PowerShell. [Application Default Credentials setup](https://cloud.google.com/docs/authentication/provide-credentials-adc)

```powershell
$credentialFiles = @(Get-ChildItem (Join-Path $env:APPDATA 'firebase') -File -Filter '*_application_default_credentials.json')
if ($credentialFiles.Count -ne 1) { throw 'Choose the credentials for the staging project operator.' }
$env:GOOGLE_APPLICATION_CREDENTIALS = $credentialFiles[0].FullName
$env:GOOGLE_CLOUD_QUOTA_PROJECT = 'walk-together-pilot-2027'
```

Preview what would be cleared:

```powershell
npm.cmd run staging:reset -- walk-together-pilot-2027
```

Stop active testers before applying a reset. Repeating the exact project ID confirms the removal of the staging Auth users, Walk Together Firestore records, and active partner uploads.

```powershell
npm.cmd run staging:reset -- walk-together-pilot-2027 --confirm walk-together-pilot-2027
npm.cmd run staging:bootstrap -- walk-together-pilot-2027
```

The bootstrap command generates a fresh set of role codes. Testers should sign out of any old session and register again with fictional profile details. To reset the local preview instead, restart the emulator suite without importing data and run `npm.cmd run emulators:bootstrap`.
