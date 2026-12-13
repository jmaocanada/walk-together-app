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
    await checkPrograms(admin, participant, outsider);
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

async function checkPrograms(admin, participant, outsider) {
  const { parseReferences } = await import('../functions/scripture.mjs');
  assert.deepEqual(parseReferences('2:4–5；约翰福音3：16', 'EPH'), [{ book: 'EPH', passage: '2:4-5' }, { book: 'JHN', passage: '3:16' }]);
  assert.equal(parseReferences('2:8–4', 'EPH'), null);
  const programId = randomUUID();
  const title = { en: 'Test plan', 'zh-CN': '测试计划' };
  const start = '2027-01-01';
  const end = '2027-01-14';
  const cycle = { id: 'cycle-one', start, end: '2027-01-07', references: [] };
  const plan = { id: 'plan-one', title, start, end, cadence: 'weekly', defaultBook: 'EPH', cycles: [cycle] };
  const program = { id: programId, title, start, end, plans: [plan], revision: 0 };
  const ref = church.collection('programs').doc(programId);
  try {
    assert.equal((await call('listPrograms', {}, outsider.token)).error?.message, 'membership-required');
    assert.equal((await call('listPrograms', { admin: true }, participant.token)).error?.message, 'admin-required');
    assert.equal((await call('saveProgram', program, participant.token)).error?.message, 'admin-required');
    const draft = (await call('saveProgram', program, admin.token)).result;
    assert.equal(draft?.status, 'draft');
    assert.equal((await call('listPrograms', {}, participant.token)).result.some((item) => item.id === programId), false);
    assert.equal((await call('saveProgram', { ...program, publish: true, revision: 1 }, admin.token)).error?.message, 'missing-assignments');
    const saveWithPlan = (update) => call('saveProgram', { ...program, revision: 1, plans: [{ ...plan, ...update }] }, admin.token);
    assert.equal((await saveWithPlan({ end: '2027-01-15' })).error?.message, 'invalid-dates');
    assert.equal((await saveWithPlan({ cadence: 'monthly' })).error?.message, 'invalid-program');
    assert.equal((await saveWithPlan({ cycles: [cycle, { ...cycle, id: 'cycle-two' }] })).error?.message, 'overlapping-cycles');
    const references = parseReferences('1:3; 2:4–5; John 3:16; Ps 23:1', 'EPH');
    const assigned = { ...program, revision: 1, publish: true, plans: [{ ...plan, cycles: [{ ...cycle, references }] }] };
    assert.equal((await call('saveProgram', assigned, participant.token)).error?.message, 'admin-required');
    const published = (await call('saveProgram', assigned, admin.token)).result;
    assert.equal(published?.status, 'published');
    assert.deepEqual((await call('listPrograms', {}, participant.token)).result.find((item) => item.id === programId), published);
    assert.equal((await call('saveProgram', assigned, admin.token)).error?.message, 'program-locked');
    assert.equal((await call('archiveProgram', { id: programId }, participant.token)).error?.message, 'admin-required');
    const archived = (await call('archiveProgram', { id: programId }, admin.token)).result;
    assert.equal(archived?.status, 'archived');
    assert.deepEqual(archived.plans, published.plans);
    assert.deepEqual((await call('listPrograms', {}, participant.token)).result.find((item) => item.id === programId), archived);
    const { ephesiansDraft } = require('../functions/ephesians.cjs');
    assert.deepEqual(ephesiansDraft.plans.map((item) => item.cycles.length), [17, 18, 17]);
    assert.deepEqual(ephesiansDraft.plans[0].cycles[11].references, [{ book: 'EPH', passage: '2:4-5' }]);
  } finally {
    await ref.delete();
  }
}
