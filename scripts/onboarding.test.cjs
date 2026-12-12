const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { createRequire } = require('node:module');
const requireFunction = createRequire(require.resolve('../functions/package.json'));
const { initializeApp, deleteApp } = requireFunction('firebase-admin/app');
const { getAuth } = requireFunction('firebase-admin/auth');
const { getFirestore } = requireFunction('firebase-admin/firestore');
const { projectId, organizationId, createInvite, inviteId } = require('../functions/invitations.cjs');

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
const app = initializeApp({ projectId });
const church = getFirestore(app).collection('organizations').doc(organizationId);
const profile = { phone: '+14165550101', group: 'sisters', locale: 'zh-CN' };

async function post(url, data, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return (await fetch(url, { method: 'POST', headers, body: JSON.stringify(data), signal: AbortSignal.timeout(45_000) })).json();
}

const call = (name, data, token) => post(`http://127.0.0.1:5001/${projectId}/us-central1/${name}`, { data }, token);
const redeem = (code, token) => call('redeemInvite', { ...profile, code }, token);

async function fixture(emailVerified = true) {
  const email = `test-${randomUUID()}@example.test`;
  const password = randomUUID();
  const { uid } = await getAuth(app).createUser({ email, password, emailVerified });
  const { idToken } = await post('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', {
    email, password, returnSecureToken: true,
  });
  assert(idToken, 'fixture signs in against the Auth emulator');
  return { uid, token: idToken, email };
}

test('verified invitations grant only the intended roles and keep profiles private', { timeout: 120_000 }, async () => {
  try {
    const [admin, participant, outsider, adminOnly, unverified] = await Promise.all([fixture(), fixture(), fixture(), fixture(), fixture(false)]);
    assert.equal((await call('getAccount', {})).error?.status, 'UNAUTHENTICATED');
    assert.equal((await call('getAccount', {}, unverified.token)).error?.message, 'verify-email');
    assert.deepEqual((await call('getAccount', {}, outsider.token)).result, { account: null, hasInvitation: false });

    const bootstrap = await createInvite(church, 'both', 'test-bootstrap');
    assert.deepEqual((await redeem(bootstrap.code, admin.token)).result?.roles, ['participant', 'admin']);
    const issue = async (type) => (await call('issueInvite', { type }, admin.token)).result.code;
    const signupCode = await issue('user');
    assert.match(signupCode, /^[A-Z0-9]{7}$/);
    const email = `registration-${randomUUID()}@example.test`;
    const password = randomUUID();
    const unknownCode = signupCode.slice(0, 6);
    assert.equal((await call('register', { code: unknownCode, email, password })).error?.message, 'invalid-invite');
    await assert.rejects(getAuth(app).getUserByEmail(email), { code: 'auth/user-not-found' });
    assert.equal((await call('checkInvitation', { code: signupCode.toLowerCase() })).result?.valid, true);
    await assert.rejects(getAuth(app).getUserByEmail(email), { code: 'auth/user-not-found' });

    const competingEmail = `registration-${randomUUID()}@example.test`;
    const registrations = await Promise.all([email, competingEmail].map((address) => call('register', { code: signupCode, email: address, password })));
    assert.equal(registrations.filter((result) => result.result?.created).length, 1);
    const winner = registrations[0].result?.created ? email : competingEmail;
    const loser = winner === email ? competingEmail : email;
    await assert.rejects(getAuth(app).getUserByEmail(loser), { code: 'auth/user-not-found' });
    assert.equal((await call('checkInvitation', { code: signupCode })).error?.message, 'unavailable-invite');
    assert.equal((await redeem(signupCode, outsider.token)).error?.message, 'unavailable-invite');
    const registered = await getAuth(app).getUserByEmail(winner);
    await getAuth(app).updateUser(registered.uid, { emailVerified: true });
    const { idToken } = await post('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', {
      email: winner, password, returnSecureToken: true,
    });
    assert.deepEqual((await call('getAccount', {}, idToken)).result, { account: null, hasInvitation: true });
    assert.deepEqual((await call('redeemInvite', profile, idToken)).result?.roles, ['participant']);

    const code = await issue('user');
    const consumed = (await redeem(code, participant.token)).result;
    assert.deepEqual(consumed, { roles: ['participant'], profile: { ...profile, email: participant.email } });
    assert.deepEqual((await redeem(code, participant.token)).result, consumed);
    assert.equal((await redeem(code, outsider.token)).error?.message, 'unavailable-invite');
    assert.equal((await call('issueInvite', { type: 'admin' }, participant.token)).error?.message, 'admin-required');
    assert.equal((await call('revokeInvite', { code }, participant.token)).error?.message, 'admin-required');
    assert.deepEqual((await redeem(await issue('admin'), adminOnly.token)).result?.roles, ['admin']);
    assert.deepEqual((await redeem(await issue('admin'), participant.token)).result?.roles, ['participant', 'admin']);

    const revoked = await issue('user');
    assert.equal((await call('revokeInvite', { code: revoked }, admin.token)).result?.revoked, true);
    assert.equal((await redeem(revoked, outsider.token)).error?.message, 'unavailable-invite');
    const expired = await issue('user');
    await church.collection('invites').doc(inviteId(expired)).update({ expiresAt: 0 });
    assert.equal((await redeem(expired, outsider.token)).error?.message, 'unavailable-invite');

    const contested = await issue('user');
    const competitor = await fixture();
    const results = await Promise.all([redeem(contested, outsider.token), redeem(contested, competitor.token)]);
    assert.equal(results.filter((item) => item.result?.roles.includes('participant')).length, 1);
    assert.equal(results.filter((item) => item.error?.message === 'unavailable-invite').length, 1);

    const path = `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents/organizations/${organizationId}`;
    for (const token of [undefined, outsider.token, admin.token]) {
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      for (const suffix of [`members/${participant.uid}`, `invites/${inviteId(code)}`]) {
        assert.equal((await fetch(`${path}/${suffix}`, { headers })).status, 403);
        assert.equal((await fetch(`${path}/${suffix}`, { method: 'PATCH', headers, body: '{"fields":{}}' })).status, 403);
      }
    }
  } finally {
    await deleteApp(app);
  }
});
