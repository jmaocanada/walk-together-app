const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { FieldPath, FieldValue } = require('firebase-admin/firestore');
const { expiresAt, mediaObject, purgeMessage } = require('./partner-retention.cjs');

const maxMediaBytes = 3 * 1024 * 1024;
const audioFormats = new Set(['audio/webm', 'audio/ogg', 'audio/wav', 'audio/mp4', 'audio/aac', 'audio/mpeg']);

function fail(code, message) {
  throw new HttpsError(code, message);
}

function readId(value, pattern = /^[a-z0-9-]{1,80}$/) {
  if (typeof value !== 'string' || !pattern.test(value)) fail('invalid-argument', 'invalid-selection');
  return value;
}

function upload(data) {
  const mime = data.mime;
  const type = data.kind;
  if ((type === 'photo' && mime !== 'image/jpeg') || (type === 'audio' && !audioFormats.has(mime))
    || typeof data.base64 !== 'string' || data.base64.length > Math.ceil(maxMediaBytes / 3) * 4
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(data.base64)) fail('invalid-argument', 'invalid-media');
  const bytes = Buffer.from(data.base64, 'base64');
  if (bytes.length < 4 || bytes.length > maxMediaBytes || bytes.toString('base64') !== data.base64) fail('invalid-argument', 'invalid-media');
  const head = bytes.subarray(0, 12);
  const hex = head.toString('hex');
  const ascii = head.toString('ascii');
  const valid = {
    'image/jpeg': hex.startsWith('ffd8ff') && bytes.subarray(-2).toString('hex') === 'ffd9',
    'audio/webm': hex.startsWith('1a45dfa3'), 'audio/ogg': ascii.startsWith('OggS'),
    'audio/wav': ascii.startsWith('RIFF') && ascii.slice(8) === 'WAVE',
    'audio/mp4': ascii.slice(4, 8) === 'ftyp', 'audio/aac': /^fff[019]/.test(hex),
    'audio/mpeg': ascii.startsWith('ID3') || /^ff[e-f]/.test(hex),
  };
  if (!valid[mime]) fail('invalid-argument', 'invalid-media');
  return bytes;
}

function messageView(snapshot, uid) {
  const entry = snapshot.data();
  return {
    id: snapshot.id, kind: entry.kind, text: entry.text ?? null,
    createdAt: entry.createdAt, mine: entry.author === uid, mime: entry.mime ?? null,
  };
}

module.exports = function partnerEndpoints(db, organization, verifiedUser, memberRef) {
  async function participant(request) {
    const { uid } = verifiedUser(request);
    const profile = (await memberRef(uid).get()).data();
    if (!profile?.roles.includes('participant')) fail('permission-denied', 'participant-required');
    return uid;
  }

  function location(data) {
    const programId = readId(data?.programId);
    const planId = readId(data?.planId);
    const cycleId = readId(data?.cycleId);
    const program = organization.collection('programs').doc(programId);
    const plan = program.collection('participation').doc(planId);
    return { program, plan, programId, planId, cycleId };
  }

  async function validateCycle(transaction, scope) {
    const program = (await transaction.get(scope.program)).data();
    const plan = program?.plans.find((item) => item.id === scope.planId);
    if (!plan?.cycles.some((item) => item.id === scope.cycleId) || !['published', 'archived'].includes(program.status)) {
      fail('not-found', 'invalid-selection');
    }
    return program;
  }

  function entryCollection(pair, scope) {
    return pair.collection('threads').doc(scope.cycleId).collection('partnerMessages');
  }

  async function access(transaction, data, uid, write = false) {
    const scope = location(data);
    const id = readId(data.pairId, /^[A-Za-z0-9-]{1,80}$/);
    const program = await validateCycle(transaction, scope);
    const pair = scope.plan.collection('pairs').doc(id);
    const [pairSnapshot, enrollment] = await transaction.getAll(pair, scope.plan.collection('enrollments').doc(uid));
    const pairing = pairSnapshot.data();
    if (!pairing?.members.includes(uid)) fail('permission-denied', 'partner-required');
    const expiry = expiresAt(pairing, program);
    if (expiry !== null && expiry <= Date.now()) fail('permission-denied', 'partner-content-expired');
    if (expiry === null && enrollment.data()?.pairId !== id) fail('permission-denied', 'partner-required');
    if (write && expiry !== null) fail('failed-precondition', 'partner-thread-read-only');
    return { ...scope, pair, pairing, expiry };
  }

  return {
    listPartnerThreads: onCall(async (request) => {
      const uid = await participant(request);
      const scope = location(request.data);
      return db.runTransaction(async (transaction) => {
        const program = await validateCycle(transaction, scope);
        const current = (await transaction.get(scope.plan.collection('enrollments').doc(uid))).data()?.pairId;
        const matches = await transaction.get(scope.plan.collection('pairs').where('members', 'array-contains', uid));
        const result = [];
        for (const match of matches.docs) {
          const pair = match.data();
          const expiry = expiresAt(pair, program);
          if (expiry === null ? match.id !== current : expiry <= Date.now()) continue;
          const partner = pair.members.find((id) => id !== uid);
          const profile = (await transaction.get(memberRef(partner))).data()?.profile;
          result.push({ id: match.id, name: profile?.displayName ?? null, startedAt: pair.startedAt, expiry });
        }
        return result.sort((a, b) => (a.expiry === null ? 0 : 1) - (b.expiry === null ? 0 : 1) || b.startedAt - a.startedAt);
      }, { readOnly: true });
    }),
    listPartnerMessages: onCall(async (request) => {
      const uid = await participant(request);
      return db.runTransaction(async (transaction) => {
        const scope = await access(transaction, request.data, uid);
        const messages = entryCollection(scope.pair, scope);
        let query = messages.orderBy('createdAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
        if (request.data.cursor) {
          const cursor = await transaction.get(messages.doc(readId(request.data.cursor, /^[A-Za-z0-9-]{1,80}$/)));
          if (!cursor.exists) fail('failed-precondition', 'thread-changed');
          query = query.startAfter(cursor);
        }
        const page = await transaction.get(query.limit(26));
        const rows = page.docs.slice(0, 25);
        return { items: rows.filter((doc) => !doc.data().deletedAt).map((doc) => messageView(doc, uid)), cursor: page.size > 25 ? rows.at(-1).id : null };
      }, { readOnly: true });
    }),
    listPartnerUploads: onCall(async (request) => {
      const uid = await participant(request);
      return db.runTransaction(async (transaction) => {
        const scope = await access(transaction, request.data, uid);
        const partner = scope.pairing.members.find((id) => id !== uid);
        const uploads = await transaction.get(entryCollection(scope.pair, scope).where('author', '==', partner));
        return uploads.docs.filter((doc) => {
          const entry = doc.data();
          return !entry.deletedAt && (entry.kind === 'photo' || entry.kind === 'audio');
        }).map((doc) => messageView(doc, uid)).sort((first, second) => second.createdAt - first.createdAt);
      }, { readOnly: true });
    }),
    sendPartnerMessage: onCall(async (request) => {
      const uid = await participant(request);
      const data = request.data ?? {};
      const kind = data.kind;
      if (!['text', 'photo', 'audio'].includes(kind)) fail('invalid-argument', 'invalid-selection');
      if (kind !== 'text' && process.env.FUNCTIONS_EMULATOR !== 'true') {
        fail('failed-precondition', 'partner-media-paused');
      }
      const text = typeof data.text === 'string' ? data.text.trim() : '';
      if (kind === 'text' && (!text || text.length > 1000)) fail('invalid-argument', 'invalid-text');
      const scope = await db.runTransaction((transaction) => access(transaction, data, uid, true), { readOnly: true });
      const ref = entryCollection(scope.pair, scope).doc();
      const body = kind === 'text' ? null : upload(data);
      const file = body ? mediaObject(ref) : null;
      if (file) await file.save(body, { resumable: false, metadata: { contentType: data.mime, cacheControl: 'no-store' } });
      try {
        return await db.runTransaction(async (transaction) => {
          const current = await access(transaction, data, uid, true);
          const recipient = current.pairing.members.find((id) => id !== uid);
          const createdAt = Date.now();
          const record = { author: uid, kind, createdAt, ...(body ? { mime: data.mime } : { text }) };
          transaction.create(ref, record);
          transaction.create(organization.collection('inboxes').doc(recipient).collection('items').doc(ref.id), {
            kind: body ? 'partner-upload' : 'partner-message', programId: current.programId, planId: current.planId, cycleId: current.cycleId,
            threadId: current.pair.id, createdAt, read: false,
          });
          return messageView({ id: ref.id, data: () => record }, uid);
        });
      } catch (error) {
        if (file && !(await ref.get()).exists) await file.delete({ ignoreNotFound: true }).catch(() => {});
        throw error;
      }
    }),
    readPartnerMedia: onCall(async (request) => {
      const uid = await participant(request);
      const id = readId(request.data?.id, /^[A-Za-z0-9-]{1,80}$/);
      const find = () => db.runTransaction(async (transaction) => {
        const scope = await access(transaction, request.data, uid);
        const ref = entryCollection(scope.pair, scope).doc(id);
        const entry = (await transaction.get(ref)).data();
        if (!entry || entry.deletedAt || !['photo', 'audio'].includes(entry.kind)) fail('not-found', 'media-unavailable');
        return { ref, mime: entry.mime };
      }, { readOnly: true });
      const { ref, mime } = await find();
      const [body] = await mediaObject(ref).download();
      await find(); // Recheck access if the pairing or sender changed the record during download.
      return { base64: body.toString('base64'), mime };
    }),
    deletePartnerMessage: onCall(async (request) => {
      const uid = await participant(request);
      const id = readId(request.data?.id, /^[A-Za-z0-9-]{1,80}$/);
      const removed = await db.runTransaction(async (transaction) => {
        const scope = await access(transaction, request.data, uid);
        const ref = entryCollection(scope.pair, scope).doc(id);
        const entry = (await transaction.get(ref)).data();
        if (!entry) return null;
        if (entry.author !== uid) fail('permission-denied', 'sender-required');
        transaction.update(ref, { deletedAt: Date.now(), text: FieldValue.delete() });
        return { ref, entry };
      });
      if (removed) await purgeMessage(removed.ref, removed.entry).catch(() => {});
      return { removed: true };
    }),
  };
};
