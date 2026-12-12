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
3. Enter a fictional contact number such as `416-555-0101`, choose Brothers or Sisters and a preferred language, and complete onboarding. The invitation is already linked to the new account. The default bootstrap invitation grants both roles.
4. Switch to **Administrator** to create participant, administrator, or combined invitations. For local testing, you can also run `npm.cmd run emulators:bootstrap -- user`, `npm.cmd run emulators:bootstrap -- admin`, or `npm.cmd run emulators:bootstrap -- both`. Test another account in a separate browser profile or after signing out. Accounts without a verified email and a redeemed invitation cannot open the participant workspace. A participant-only account should see an access message at `/admin`.
5. Reload after sign-in to check the selected language and session. For a shared device, clear **Remember me on this device** at sign-in. To try password reset, request a reset link and open the link printed by the emulator on the PC.

Run `npm.cmd run build` to check types and build the UI. While the emulators are running, run `npm.cmd run test:onboarding` to verify permissions and invitation behavior. Tests add fictional records to the emulators. Account and invitation data reset when the suite stops unless imported separately.

## Firebase emulators

For Windows, install Git, Node.js 22.12 or a newer supported LTS release, and [Eclipse Temurin Java 21](https://adoptium.net/temurin/releases/?version=21). Make sure `git`, `node`, and `java` are on your PATH. The emulator launcher also accepts a portable Java installation under `.firebase/java/` with `bin/java.exe` inside its extracted directory.

After installing the web and Functions dependencies as shown above, start the emulators from the project folder:

```powershell
npm.cmd run emulators
```

The first start downloads the emulator binaries. Open the dashboard at <http://127.0.0.1:4000>. Authentication uses port 9099, Firestore 8080, and Functions 5001. Press Ctrl+C to stop the suite. The launcher uses the local demo project `demo-walk-together`, which needs no Firebase login or cloud project. Firestore denies direct client reads and writes. The local Functions backend validates signed-in accounts and authorizes access to invitation and profile records. Use fictional data in the emulators.

The [first build increment](docs/build-plan.md#first-iteration-handoff) is a local React, TypeScript, and Vite prototype with bilingual navigation, sample plan cycles, and completion-only check-ins.

## Volunteer workflow

Use a branch and pull request for each change. Describe what changed and how you verified it. For interface changes, check both languages and a phone-sized viewport. Confirm Firebase setup changes with the maintainers who operate the hosted environment.
