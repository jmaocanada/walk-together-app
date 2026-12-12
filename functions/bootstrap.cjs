const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { projectId, organizationId, inviteRoles, createInvite } = require('./invitations.cjs');

// Pin bootstrapping to loopback. This script supplies local test codes only.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
initializeApp({ projectId });

async function bootstrap() {
  const type = process.argv[2] ?? 'both';
  if (!inviteRoles.has(type)) throw new Error('Choose user, admin, or both.');
  const response = await fetch('http://127.0.0.1:4000/');
  if (!response.ok) throw new Error('Start the local emulator suite first.');
  const organization = getFirestore().collection('organizations').doc(organizationId);
  await organization.set({ name: 'Demo Church' }, { merge: true });
  const { code } = await createInvite(organization, type, 'local-bootstrap');
  console.log(`One-time local invitation (${type}): ${code}`);
}

bootstrap().catch((error) => {
  console.error(`Could not prepare the demo church: ${error.message}`);
  process.exitCode = 1;
});
