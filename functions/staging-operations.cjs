const { initializeApp, applicationDefault, deleteApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { setTimeout: delay } = require('node:timers/promises');
const staging = require('./staging-target.json');
const { createInviteBatch } = require('./invitations.cjs');

const [operation, target, ...options] = process.argv.slice(2);
const emulators = ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST', 'STORAGE_EMULATOR_HOST', 'FUNCTIONS_EMULATOR'];

async function authUserIds(auth) {
  const ids = [];
  let next;
  do {
    const page = await auth.listUsers(1000, next);
    ids.push(...page.users.map((user) => user.uid));
    next = page.pageToken;
  } while (next);
  return ids;
}

async function reset(auth, db, organization, bucket, apply) {
  const prefix = `partner-media/${organization.path}/`;
  const [users, root, collections, [files]] = await Promise.all([
    authUserIds(auth), organization.get(), organization.listCollections(), bucket.getFiles({ prefix }),
  ]);
  console.log(`${staging.projectId}: ${users.length} Auth accounts, ${root.exists ? 'one' : 'no'} app organization record, ${collections.length} app data collections, and ${files.length} partner media objects.`);
  if (!apply) {
    console.log(`Preview only. To apply, add --confirm ${staging.projectId}.`);
    return;
  }
  await db.recursiveDelete(organization);
  for (const object of files) await object.delete({ ignoreNotFound: true });
  for (let index = 0; index < users.length; index += 1000) {
    if (index) await delay(1100);
    const result = await auth.deleteUsers(users.slice(index, index + 1000));
    if (result.failureCount) throw new Error('Some staging accounts could not be deleted. Preview the remaining data and retry.');
  }

  const [remainingUsers, remainingRoot, remainingCollections, [remainingFiles]] = await Promise.all([
    authUserIds(auth), organization.get(), organization.listCollections(), bucket.getFiles({ prefix, maxResults: 1 }),
  ]);
  if (remainingUsers.length || remainingRoot.exists || remainingCollections.length || remainingFiles.length) {
    throw new Error('Staging data remains. Stop active testers, preview the remaining data, and retry.');
  }
  console.log('Verified the staging accounts, app data, and active partner media are empty.');
}

async function main() {
  if (!['reset', 'bootstrap'].includes(operation) || target !== staging.projectId || emulators.some((key) => process.env[key])) {
    throw new Error(`Specify the dedicated staging project (${staging.projectId}) with emulator variables unset.`);
  }
  const apply = options.length === 2 && options[0] === '--confirm' && options[1] === staging.projectId;
  if (options.length && (operation !== 'reset' || !apply)) throw new Error('Invalid confirmation or options.');

  const app = initializeApp({ credential: applicationDefault(), projectId: staging.projectId });
  try {
    const db = getFirestore(app);
    const organization = db.collection('organizations').doc(staging.organizationId);
    if (operation === 'reset') {
      await reset(getAuth(app), db, organization, getStorage(app).bucket(staging.storageBucket), apply);
      return;
    }
    await organization.set({ name: 'Walk Together Staging' }, { merge: true });
    const { codes, expiresAt } = await createInviteBatch(organization, 'staging-bootstrap');
    console.log(`Staging invitations expire ${new Date(expiresAt).toISOString()}.`);
    console.log(`Participant: ${codes.user}\nAdministrator only: ${codes.admin}\nSuper user: ${codes.both}`);
  } finally {
    await deleteApp(app);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Staging operation failed.');
  process.exitCode = 1;
});
