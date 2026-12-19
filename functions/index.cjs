const { randomUUID } = require('node:crypto');
const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { FieldValue, getFirestore } = require('firebase-admin/firestore');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { projectId, organizationId, inviteId, createInviteBatch } = require('./invitations.cjs');
const staging = require('./staging-target.json');
const { version: termsVersion } = require('./terms-version.json');
const { sweepPartnerContent } = require('./partner-retention.cjs');
const programEndpoints = require('./programs.cjs');
const participationEndpoints = require('./participation.cjs');
const reportEndpoints = require('./reports.cjs');
const scriptureEndpoints = require('./scripture-text.cjs');
const partnerEndpoints = require('./partner-sharing.cjs');
const pushEndpoints = require('./push-notifications.cjs');
const cycleReminders = require('./cycle-reminders.cjs');
const { firstPairNotice } = require('./plan-notices.cjs');

const local = process.env.FUNCTIONS_EMULATOR === 'true';
const phoneAuthEnabled = local || process.env.WALK_TOGETHER_PHONE_AUTH_ENABLED === 'true';
const app = local ? initializeApp({ projectId }) : initializeApp();
const db = getFirestore();
const organization = db.collection('organizations').doc(local ? organizationId : staging.organizationId);

function requireAppEnvironment() {
  const firestore = process.env.FIRESTORE_EMULATOR_HOST;
  const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const storage = process.env.FIREBASE_STORAGE_EMULATOR_HOST || process.env.STORAGE_EMULATOR_HOST;
  if (local && firestore && auth) return;
  if (!local && !firestore && !auth && !storage && app.options.projectId === staging.projectId) return;
  throw new HttpsError('failed-precondition', 'environment-unavailable');
}

function verifiedUser(request) {
  requireAppEnvironment();
  if (!request.auth) throw new HttpsError('unauthenticated', 'sign-in-required');
  const { token } = request.auth;
  if (!verifiedEmail(token) && !verifiedPhone(token)) {
    throw new HttpsError('permission-denied', 'verify-email');
  }
  return request.auth;
}

function verifiedEmail(token) {
  return token.email_verified && typeof token.email === 'string' ? token.email : null;
}

function verifiedPhone(token) {
  return token.firebase?.sign_in_provider === 'phone' && typeof token.phone_number === 'string'
    ? token.phone_number : null;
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

function acceptanceRef(uid) {
  return organization.collection('termsAcceptances').doc(uid).collection('versions').doc(termsVersion);
}

function readTermsAcceptance(value) {
  if (value?.accepted !== true || !['en', 'zh-CN'].includes(value.locale)) {
    throw new HttpsError('failed-precondition', 'terms-required');
  }
  if (value.version !== termsVersion) {
    throw new HttpsError('failed-precondition', 'terms-version-changed');
  }
  return { version: termsVersion, locale: value.locale, acceptedAt: FieldValue.serverTimestamp() };
}

function usableInvite(grant) {
  return grant?.reusable === true && !grant.revoked && grant.expiresAt > Date.now();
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
  requireAppEnvironment();
  if (request.auth) throw new HttpsError('failed-precondition', 'already-signed-in');
  const id = inviteId(readCode(request.data?.code));
  const invite = organization.collection('invites').doc(id);
  const limiter = organization.collection('registrationLimits').doc(inviteId(request.rawRequest.socket.remoteAddress ?? 'local'));
  const available = await db.runTransaction(async (transaction) => {
    const [attempts, invitation] = await transaction.getAll(limiter, invite);
    recordAttempt(transaction, limiter, attempts, 25);
    if (!usableInvite(invitation.data())) return false;
    if (uid) {
      transaction.create(registrationRef(uid), { inviteId: id });
      transaction.create(acceptanceRef(uid), readTermsAcceptance(request.data?.terms));
    }
    return true;
  });
  if (!available) throw new HttpsError('failed-precondition', 'unavailable-invite');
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
  return createInvitedUser(request, { email, password });
});

exports.registerPhone = onCall(async (request) => {
  if (!phoneAuthEnabled) throw new HttpsError('failed-precondition', 'phone-auth-unavailable');
  const phoneNumber = request.data?.phoneNumber;
  if (typeof phoneNumber !== 'string' || !/^\+[1-9]\d{7,14}$/.test(phoneNumber)) {
    throw new HttpsError('invalid-argument', 'invalid-phone-number');
  }
  await createInvitedUser(request, { phoneNumber });
  return { ready: true };
});

async function createInvitedUser(request, attributes) {
  const uid = randomUUID();
  await checkRegistration(request, uid);
  try {
    await getAuth().createUser({ uid, ...attributes });
  } catch (error) {
    // Keep the account's invitation link if Auth created the account before a transient failure.
    const created = await getAuth().getUser(uid).catch((failure) => {
      if (failure.code === 'auth/user-not-found') return null;
      throw failure;
    });
    if (created) return { created: true };
    await db.batch().delete(registrationRef(uid)).delete(acceptanceRef(uid)).commit();
    if (error.code === 'auth/email-already-exists') throw new HttpsError('already-exists', 'email-taken');
    // Continue to SMS verification for an existing number without changing its pending invitation or roles.
    if (attributes.phoneNumber && error.code === 'auth/phone-number-already-exists') return { created: false };
    if (error.code === 'auth/invalid-phone-number') throw new HttpsError('invalid-argument', 'invalid-phone-number');
    throw new HttpsError('internal', 'account-creation-failed');
  }
  return { created: true };
}

function readDisplayName(value) {
  const displayName = typeof value === 'string' ? value.trim().normalize('NFC') : '';
  if (!displayName || displayName.length > 60 || /\p{Cc}/u.test(displayName)) {
    throw new HttpsError('invalid-argument', 'invalid-display-name');
  }
  return displayName;
}

function readProfile(data, token) {
  const contact = typeof data.phone === 'string' ? data.phone.trim().replace(/[\s().-]/g, '') : '';
  const phone = verifiedPhone(token) ?? contact;
  if (!/^\+?[0-9]{7,15}$/.test(phone) || !['brothers', 'sisters'].includes(data.group)
    || !['en', 'zh-CN'].includes(data.locale)) {
    throw new HttpsError('invalid-argument', 'invalid-profile');
  }
  return { email: verifiedEmail(token), phone, group: data.group, locale: data.locale, displayName: readDisplayName(data.displayName) };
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
    const redemption = invite.collection('redemptions').doc(uid);
    const [invitation, priorRedemption] = await transaction.getAll(invite, redemption);
    const grant = invitation.data();
    if (usableInvite(grant) && priorRedemption.exists && current && !reservation.exists) return current;

    recordAttempt(transaction, limiter, attempts, 10);
    if (!usableInvite(grant)) return null;

    const profile = current?.profile ?? readProfile(request.data ?? {}, token);
    const roles = [...new Set([...(current?.roles ?? []), ...grant.roles])];
    transaction.set(member, { profile, roles });
    if (!priorRedemption.exists) transaction.create(redemption, { redeemedAt: Date.now() });
    if (reservation.exists) transaction.delete(registration);
    return { profile, roles };
  });
  if (!account) throw new HttpsError('failed-precondition', 'unavailable-invite');
  return account;
});

exports.issueInvite = onCall(async (request) => {
  const uid = await requireAdmin(request);
  return createInviteBatch(organization, uid);
});

exports.revokeInvite = onCall(async (request) => {
  await requireAdmin(request);
  const code = readCode(request.data?.code);
  const invite = organization.collection('invites').doc(inviteId(code));
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(invite);
    if (!snapshot.exists) {
      throw new HttpsError('failed-precondition', 'unavailable-invite');
    }
    transaction.update(invite, { revoked: true });
  });
  return { revoked: true };
});

Object.assign(exports, programEndpoints(db, organization, requireAdmin, verifiedUser, memberRef));
Object.assign(exports, participationEndpoints(db, organization, requireAdmin, verifiedUser, memberRef));
Object.assign(exports, reportEndpoints(db, organization, requireAdmin));
Object.assign(exports, scriptureEndpoints(organization, verifiedUser, memberRef, requireAdmin));
Object.assign(exports, partnerEndpoints(db, organization, verifiedUser, memberRef));
Object.assign(exports, pushEndpoints(db, organization, verifiedUser, memberRef,
  !local && app.options.projectId === staging.projectId && process.env.WALK_TOGETHER_PUSH_ENABLED === 'true'));

exports.cleanupStagingPartnerContent = onSchedule({ schedule: 'every 1 hours', maxInstances: 1 }, async () => {
  requireAppEnvironment();
  if (!local) await sweepPartnerContent(db);
});

exports.notifyCycleStarts = cycleReminders(db, organization, requireAppEnvironment);
exports.notifyFirstCompletedPair = firstPairNotice(db, organization, requireAppEnvironment);
