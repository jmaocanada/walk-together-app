# Walk Together staging pilot

Start with one administrator and two participants completing one cycle with fictional accounts and content. The local HTTPS preview is for checking phone behavior with the emulators. The hosted staging project will cover real email delivery and Firebase configuration.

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
- From **Share your memorization**, take a fictional photo and record a short audio sample. Preview each before sending. Complete the three activities, then use **Review partner check-in** from the other account’s notification to view the photo, play the recording, and acknowledge the check-in. Deny microphone permission once and check the file upload fallback.
- Delete one sent attachment for both accounts. Reassign one participant with a third fictional account and verify the old chat is read-only for the original pair and hidden from the replacement. Use the emulator suite to verify expiry and cleanup without waiting 30 days.

## Hosted staging setup

- Choose an approved Firebase project ID for staging and keep production on a separate project. Keep Node.js 22 as the Cloud Functions runtime. Use the local runtime for development and run a Node 22 check before the first deployment. [Supported Functions runtimes](https://firebase.google.com/docs/functions/manage-functions#set_nodejs_version)
- Confirm who owns the project and billing. Approve Blaze before provisioning Functions and Storage. [Functions setup](https://firebase.google.com/docs/functions/get-started) · [Storage billing](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024)
- Add a staging web build that uses explicit Firebase web configuration. Keep the current emulator build on the demo project. Configure Hosting, a separate Storage bucket and server identity, and scheduled retention cleanup. Keep direct Firestore and Storage access denied and repeat the access checks with staging identities.
- Start with email/password and verified email. Enforce the invitation requirement at the Firebase project level by disabling end-user account creation and allowing the trusted registration function to create accounts. Verify both the invited flow and the rejection of direct sign-up. Add Google, Apple and Microsoft after their invitation flow and provider setup are ready. [Firebase account creation controls](https://firebase.google.com/docs/auth/users)
- Before involving the congregation, have the ministry lead confirm the 2027 schedule and Scripture editions. Assign owners for invitation and account support and privacy requests.

The current server only accepts emulator requests and its Storage helper only uses the emulator bucket. The hosted configuration and server changes must be in place before a staging link can support sign-in and sharing.
