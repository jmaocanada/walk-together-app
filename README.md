# Walk Together | 在主里同行

**一起背经，彼此代祷**

**Learn Scripture by heart. Pray for one another.**

Walk Together is a volunteer-run bilingual web app for Scripture memorization and prayer partnerships. The first season is the 2027 Mandarin congregation Ephesians program. See the [pastoral plan brief](docs/first-plan.md), [product specification](docs/product-spec.md), and [build plan](docs/build-plan.md).

## Start developing

The repository includes the local Firebase tooling. The application will be added in the first milestone.

For Windows, install Git, Node.js 22.12 or a newer supported LTS release, and [Eclipse Temurin Java 21](https://adoptium.net/temurin/releases/?version=21). Make sure `git`, `node`, and `java` are on your PATH. The emulator launcher also accepts a portable Java installation under `.firebase/java/` with `bin/java.exe` inside its extracted directory.

From the project folder in PowerShell, run:

```powershell
npm.cmd ci
npm.cmd run emulators
```

The first start downloads the emulator binaries. Open the dashboard at <http://127.0.0.1:4000>. Authentication listens on port 9099 and Firestore on port 8080. Press Ctrl+C to stop the suite. The launcher uses the local demo project `demo-walk-together`, which needs no Firebase login or cloud project. The starter Firestore rules deny application reads and writes until access rules are defined. Use fictional data in the emulators.

The [first build increment](docs/build-plan.md#first-iteration-handoff) is a local React, TypeScript, and Vite prototype with bilingual navigation, sample plan cycles, and completion-only check-ins.

## Volunteer workflow

Use a branch and pull request for each change. Describe what changed and how you verified it. For interface changes, check both languages and a phone-sized viewport. Confirm Firebase setup changes with the maintainers who operate the hosted environment.
