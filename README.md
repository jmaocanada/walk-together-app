# Walk Together | 在主里同行

**一起背经，彼此代祷**

**Learn Scripture by heart. Pray for one another.**

Walk Together is a volunteer-run bilingual web app for Scripture memorization and prayer partnerships. The first season is the 2027 Mandarin congregation Ephesians program. See the [pastoral plan brief](docs/first-plan.md), [product specification](docs/product-spec.md), and [build plan](docs/build-plan.md).

## Start developing

Install Git and Node.js 22.12 or a newer supported LTS release. From the project folder in PowerShell, run:

```powershell
npm.cmd ci
npm.cmd run dev
```

Open the local URL that Vite prints. To test on a phone, connect it to the same Wi-Fi as the computer, run `npm.cmd run dev -- --host`, and open Vite's **Network** URL in the phone browser. The sample assignments, language switch, and check-ins run in the browser. Progress is stored separately in each browser. It does not sync between devices. Run `npm.cmd run build` to check types and create a production build.

## Firebase emulators

For Windows, install Git, Node.js 22.12 or a newer supported LTS release, and [Eclipse Temurin Java 21](https://adoptium.net/temurin/releases/?version=21). Make sure `git`, `node`, and `java` are on your PATH. The emulator launcher also accepts a portable Java installation under `.firebase/java/` with `bin/java.exe` inside its extracted directory.

After running `npm.cmd ci`, start the emulators from the project folder:

```powershell
npm.cmd run emulators
```

The first start downloads the emulator binaries. Open the dashboard at <http://127.0.0.1:4000>. Authentication listens on port 9099 and Firestore on port 8080. Press Ctrl+C to stop the suite. The launcher uses the local demo project `demo-walk-together`, which needs no Firebase login or cloud project. The starter Firestore rules deny application reads and writes until access rules are defined. Use fictional data in the emulators.

The [first build increment](docs/build-plan.md#first-iteration-handoff) is a local React, TypeScript, and Vite prototype with bilingual navigation, sample plan cycles, and completion-only check-ins.

## Volunteer workflow

Use a branch and pull request for each change. Describe what changed and how you verified it. For interface changes, check both languages and a phone-sized viewport. Confirm Firebase setup changes with the maintainers who operate the hosted environment.
