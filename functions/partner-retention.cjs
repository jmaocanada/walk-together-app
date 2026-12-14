const { getStorage } = require('firebase-admin/storage');
const { getApp } = require('firebase-admin/app');
const { projectId } = require('./invitations.cjs');
const staging = require('./staging-target.json');

const archiveWindow = 30 * 86_400_000;

function expiresAt(pair, program) {
  const endings = [pair.endedAt, program.status === 'archived' ? program.archivedAt ?? 0 : null].filter(Number.isFinite);
  return endings.length ? Math.min(...endings) + archiveWindow : null;
}

function mediaBucket() {
  const activeProject = getApp().options.projectId;
  const emulated = process.env.FIREBASE_STORAGE_EMULATOR_HOST || process.env.STORAGE_EMULATOR_HOST;
  if (emulated && activeProject === projectId) return getStorage().bucket(`${projectId}.appspot.com`);
  if (!emulated && activeProject === staging.projectId) return getStorage().bucket(staging.storageBucket);
  throw new Error('Storage target is outside Walk Together staging or the local demo.');
}

function mediaObject(ref) {
  return mediaBucket().file(`partner-media/${ref.path}`);
}

async function purgeMessage(ref, entry) {
  if (entry.kind === 'photo' || entry.kind === 'audio') await mediaObject(ref).delete({ ignoreNotFound: true });
  await ref.delete();
}

async function sweepPartnerContent(db, now = Date.now()) {
  let count = 0;
  const scopes = new Map();
  const records = await db.collectionGroup('partnerMessages').select('deletedAt', 'kind').get();
  for (const record of records.docs) {
    const pair = record.ref.parent.parent.parent.parent;
    let expiry = scopes.get(pair.path);
    if (expiry === undefined) {
      const program = pair.parent.parent.parent.parent;
      const [pairSnapshot, seasonSnapshot] = await db.getAll(pair, program);
      expiry = pairSnapshot.exists && seasonSnapshot.exists ? expiresAt(pairSnapshot.data(), seasonSnapshot.data()) : 0;
      scopes.set(pair.path, expiry);
    }
    if (record.data().deletedAt || (expiry !== null && expiry <= now)) {
      await purgeMessage(record.ref, record.data());
      count++;
    }
  }
  const [objects] = await mediaBucket().getFiles({ prefix: 'partner-media/' });
  for (const object of objects) {
    const created = Date.parse(object.metadata.timeCreated);
    const path = object.name.slice('partner-media/'.length);
    if (Number.isFinite(created) && created < now - 3_600_000 && !(await db.doc(path).get()).exists) {
      await object.delete({ ignoreNotFound: true });
      count++;
    }
  }
  return count;
}

module.exports = { expiresAt, mediaObject, purgeMessage, sweepPartnerContent };
