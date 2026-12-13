const { randomUUID } = require('node:crypto');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { FieldValue, getFirestore } = require('firebase-admin/firestore');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { projectId, organizationId, inviteRoles, inviteId, createInvite } = require('./invitations.cjs');
const programEndpoints = require('./programs.cjs');
const participationEndpoints = require('./participation.cjs');
const reportEndpoints = require('./reports.cjs');
const scriptureEndpoints = require('./scripture-text.cjs');
const partnerEndpoints = require('./partner-sharing.cjs');

initializeApp({ projectId });
const db = getFirestore();
const organization = db.collection('organizations').doc(organizationId);

function requireEmulators() {
  if (process.env.FUNCTIONS_EMULATOR !== 'true' || !process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new HttpsError('failed-precondition', 'local-only');
  }
}

function verifiedUser(request) {
  requireEmulators();
  if (!request.auth) throw new HttpsError('unauthenticated', 'sign-in-required');
  if (!request.auth.token.email_verified || typeof request.auth.token.email !== 'string') {
    throw new HttpsError('permission-denied', 'verify-email');
  }
  return request.auth;
}

function memberRef(uid) {
  return organization.collection('members').doc(uid);
}

async function requireAdmin(request) {
  const { uid } = verifiedUser(request);
  const snapshot = await memberRef(uid).get();
  if (!snapshot.data()?.roles.includes('admin')) {
    throw new HttpsError('permission-denied', 'admin-required');
  }
  return uid;
}

function readCode(value) {
  if (typeof value !== 'string' || !/^[a-z0-9]{7}$/i.test(value.trim())) {
    throw new HttpsError('invalid-argument', 'invalid-invite');
  }
  return value;
}

function registrationRef(uid) {
  return organization.collection('registrations').doc(uid);
}

function usableInvite(grant, uid) {
  return grant && !grant.revoked && !grant.redeemedBy && grant.expiresAt > Date.now()
    && (!grant.reservedBy || grant.reservedBy === uid);
}

function recordAttempt(transaction, limiter, snapshot, limit) {
  const now = Date.now();
  const previous = snapshot.data();
  const windowStart = previous && now - previous.windowStart < 60_000 ? previous.windowStart : now;
  const count = previous && windowStart === previous.windowStart ? previous.count : 0;
  if (count >= limit) throw new HttpsError('resource-exhausted', 'try-later');
  transaction.set(limiter, { windowStart, count: count + 1 });
}

async function checkRegistration(request, uid) {
  requireEmulators();
  if (request.auth) throw new HttpsError('failed-precondition', 'already-signed-in');
  const id = inviteId(readCode(request.data?.code));
  const invite = organization.collection('invites').doc(id);
  const limiter = organization.collection('registrationLimits').doc(inviteId(request.rawRequest.socket.remoteAddress ?? 'local'));
  const available = await db.runTransaction(async (transaction) => {
    const [attempts, invitation] = await transaction.getAll(limiter, invite);
    recordAttempt(transaction, limiter, attempts, 25);
    if (!usableInvite(invitation.data())) return false;
    if (uid) {
      transaction.update(invite, { reservedBy: uid });
      transaction.create(registrationRef(uid), { inviteId: id });
    }
    return true;
  });
  if (!available) throw new HttpsError('failed-precondition', 'unavailable-invite');
  return invite;
}

exports.checkInvitation = onCall(async (request) => {
  await checkRegistration(request);
  return { valid: true };
});

exports.register = onCall(async (request) => {
  const email = typeof request.data?.email === 'string' ? request.data.email.trim() : '';
  const password = request.data?.password;
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpsError('invalid-argument', 'invalid-email');
  }
  if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
    throw new HttpsError('invalid-argument', 'invalid-password');
  }
  const uid = randomUUID();
  const invite = await checkRegistration(request, uid);
  try {
    await getAuth().createUser({ uid, email, password });
  } catch (error) {
    // Keep the reservation if Auth created the account before a transient failure.
    const created = await getAuth().getUser(uid).catch((failure) => {
      if (failure.code === 'auth/user-not-found') return null;
      throw failure;
    });
    if (created) return { created: true };
    const batch = db.batch();
    batch.update(invite, { reservedBy: FieldValue.delete() });
    batch.delete(registrationRef(uid));
    await batch.commit();
    if (error.code === 'auth/email-already-exists') throw new HttpsError('already-exists', 'email-taken');
    throw new HttpsError('internal', 'account-creation-failed');
  }
  return { created: true };
});

function readDisplayName(value) {
  const displayName = typeof value === 'string' ? value.trim().normalize('NFC') : '';
  if (!displayName || displayName.length > 60 || /\p{Cc}/u.test(displayName)) {
    throw new HttpsError('invalid-argument', 'invalid-display-name');
  }
  return displayName;
}

function readProfile(data, email) {
  const phone = typeof data.phone === 'string' ? data.phone.trim().replace(/[\s().-]/g, '') : '';
  if (!/^\+?[0-9]{7,15}$/.test(phone) || !['brothers', 'sisters'].includes(data.group)
    || !['en', 'zh-CN'].includes(data.locale)) {
    throw new HttpsError('invalid-argument', 'invalid-profile');
  }
  return { email, phone, group: data.group, locale: data.locale, displayName: readDisplayName(data.displayName) };
}

exports.updateDisplayName = onCall(async (request) => {
  const { uid } = verifiedUser(request);
  const displayName = readDisplayName(request.data?.displayName);
  const member = memberRef(uid);
  await db.runTransaction(async (transaction) => {
    if (!(await transaction.get(member)).exists) throw new HttpsError('permission-denied', 'membership-required');
    transaction.update(member, { 'profile.displayName': displayName });
  });
  return { displayName };
});

exports.getAccount = onCall(async (request) => {
  const { uid } = verifiedUser(request);
  const [membership, registration] = await db.getAll(memberRef(uid), registrationRef(uid));
  return { account: membership.data() ?? null, hasInvitation: registration.exists };
});

exports.redeemInvite = onCall(async (request) => {
  const { uid, token } = verifiedUser(request);
  const code = typeof request.data?.code === 'string' ? request.data.code.trim() : undefined;
  const explicitId = code ? inviteId(readCode(code)) : undefined;
  const member = memberRef(uid);
  const limiter = organization.collection('redemptionLimits').doc(uid);

  const account = await db.runTransaction(async (transaction) => {
    const registration = registrationRef(uid);
    const [attempts, membership, reservation] = await transaction.getAll(limiter, member, registration);
    const current = membership.data();
    const reservedId = reservation.data()?.inviteId;
    const id = explicitId ?? reservedId;
    if (!id && current) return current;
    if (!id) throw new HttpsError('invalid-argument', 'invalid-invite');
    const invite = organization.collection('invites').doc(id);
    const invitation = await transaction.get(invite);
    const previousInvite = reservedId && reservedId !== id
      ? await transaction.get(organization.collection('invites').doc(reservedId)) : null;
    const now = Date.now();

    const grant = invitation.data();
    if (grant?.redeemedBy === uid && current) return current;

    recordAttempt(transaction, limiter, attempts, 10);
    if (!usableInvite(grant, uid)) return null;

    const profile = current?.profile ?? readProfile(request.data ?? {}, token.email);
    const roles = [...new Set([...(current?.roles ?? []), ...grant.roles])];
    transaction.set(member, { profile, roles });
    transaction.update(invite, { redeemedBy: uid, redeemedAt: now });
    if (reservation.exists) transaction.delete(registration);
    if (previousInvite?.data()?.reservedBy === uid) transaction.update(previousInvite.ref, { reservedBy: FieldValue.delete() });
    return { profile, roles };
  });
  if (!account) throw new HttpsError('failed-precondition', 'unavailable-invite');
  return account;
});

exports.issueInvite = onCall(async (request) => {
  const uid = await requireAdmin(request);
  const type = request.data?.type;
  if (!inviteRoles.has(type)) throw new HttpsError('invalid-argument', 'invalid-invite');
  return createInvite(organization, type, uid);
});

exports.revokeInvite = onCall(async (request) => {
  await requireAdmin(request);
  const code = readCode(request.data?.code);
  const invite = organization.collection('invites').doc(inviteId(code));
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(invite);
    if (!snapshot.exists || snapshot.data().redeemedBy) {
      throw new HttpsError('failed-precondition', 'unavailable-invite');
    }
    transaction.update(invite, { revoked: true });
  });
  return { revoked: true };
});

Object.assign(exports, programEndpoints(db, organization, requireAdmin, verifiedUser, memberRef));
Object.assign(exports, participationEndpoints(db, organization, requireAdmin, verifiedUser, memberRef));
Object.assign(exports, reportEndpoints(db, organization, requireAdmin));
Object.assign(exports, scriptureEndpoints(organization, verifiedUser, memberRef));
Object.assign(exports, partnerEndpoints(db, organization, verifiedUser, memberRef));
