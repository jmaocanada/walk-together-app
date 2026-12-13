const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { projectId } = require('./invitations.cjs');
const { sweepPartnerContent } = require('./partner-retention.cjs');

// This maintenance command is deliberately pinned to the local demo instance.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:9199';
process.env.STORAGE_EMULATOR_HOST = 'http://127.0.0.1:9199';
const app = initializeApp({ projectId });

sweepPartnerContent(getFirestore(app)).then((removed) => {
  console.log(`Partner content cleanup removed ${removed} item(s).`);
}).catch(() => {
  console.error('Partner content cleanup could not run. Check that Firestore and Storage emulators are online.');
  process.exitCode = 1;
}).finally(() => deleteApp(app));
