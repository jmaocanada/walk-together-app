const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { projectId, organizationId, createInviteBatch } = require('./invitations.cjs');

// Pin bootstrapping to loopback. This script supplies local test codes only.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
initializeApp({ projectId });

async function bootstrap() {
  const response = await fetch('http://127.0.0.1:4000/').catch(() => null);
  if (!response?.ok) throw new Error('Start the local emulator suite first.');
  const organization = getFirestore().collection('organizations').doc(organizationId);
  await organization.set({ name: 'Demo Church' }, { merge: true });
  const { codes, expiresAt } = await createInviteBatch(organization, 'local-bootstrap');
  console.log(`Local invitations (reusable until ${new Date(expiresAt).toISOString()}):`);
  console.log(`Participant: ${codes.user}\nAdmin only: ${codes.admin}\nSuper user: ${codes.both}`);
}

bootstrap().catch((error) => {
  console.error(`Could not prepare the demo church: ${error.message}`);
  process.exitCode = 1;
});
