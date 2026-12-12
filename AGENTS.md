# Walk Together | 在主里同行

A volunteer-maintained, mobile-friendly web app for Scripture memorization and prayer partnerships. Read README.md and docs/first-plan.md before changing product behavior.

## Product rules

- Treat plans, seasons, weekly assignments, and partner pairings as data. A plan can have multiple ordered seasons, each with its own dates, assignments, and pairings. Keep prior seasons and completed weekly records readable after a new season starts. The Ephesians plan is the first example.
- Support English and Simplified Chinese from the first screen. Keep interface strings in translation catalogs, use locale-aware dates, and allow the user to switch languages. Keep Scripture references separate from translation text and use only content approved for distribution.
- Preserve the weekly rhythm of writing Scripture from memory, reciting it together, and praying for one another. Check-ins support habit formation. Avoid public scores or rankings.
- Default to recording completion only. Keep real prayer requests, memorization photos, and participant identities out of fixtures, logs, Git, and AI prompts. Confirm requirements and access rules before adding in-app sharing of sensitive content.

## Engineering workflow

- Start with React, TypeScript, and Vite unless the maintainer chooses otherwise. Introduce Firebase Auth and Firestore through local emulators before connecting to a live project.
- Keep changes small and document how to run them. Once scripts exist, run the relevant checks and report what passed or is blocked. Keep dependencies and setup manageable for volunteers.
- Before connecting live data, test Firestore rules for signed-out users, participants, assigned partners, unrelated participants, and any explicit coordinator role. Separate development and production configuration. Never commit service account keys or emulator exports containing personal data.
- Ask before deploying, enabling billing, or changing shared Firebase resources. Use branches and pull requests for shared work. Keep README setup instructions current.
