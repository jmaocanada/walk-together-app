const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { createRequire } = require('node:module');
const requireFunction = createRequire(require.resolve('../functions/package.json'));
const { initializeApp, deleteApp } = requireFunction('firebase-admin/app');
const { getAuth } = requireFunction('firebase-admin/auth');
const { getFirestore } = requireFunction('firebase-admin/firestore');
const { getStorage } = requireFunction('firebase-admin/storage');
const { projectId, organizationId, createInviteBatch, inviteId } = require('../functions/invitations.cjs');
const { churchDay } = require('../functions/calendar.cjs');
const { version: termsVersion } = require('../functions/terms-version.json');

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:9199';
process.env.STORAGE_EMULATOR_HOST = 'http://127.0.0.1:9199';
const app = initializeApp({ projectId });
const db = getFirestore(app);
const church = db.collection('organizations').doc(organizationId);
const profile = { phone: '+14165550101', group: 'sisters', locale: 'zh-CN', displayName: 'Fictional Participant' };
const terms = { accepted: true, version: termsVersion, locale: 'zh-CN' };
const acceptanceRef = (uid) => church.collection('termsAcceptances').doc(uid).collection('versions').doc(termsVersion);

async function checkAcceptance(uid, locale) {
  const receipt = (await acceptanceRef(uid).get()).data();
  assert.deepEqual(Object.keys(receipt).sort(), ['acceptedAt', 'locale', 'version']);
  assert.equal(receipt.version, termsVersion);
  assert.equal(receipt.locale, locale);
  assert(receipt.acceptedAt.toMillis() <= Date.now());
  return receipt;
}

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

test('emulator onboarding, schedules, pairing, and access rules', { timeout: 180_000 }, async () => {
  try {
    const [admin, participant, outsider, adminOnly, unverified] = await Promise.all([fixture(), fixture(), fixture(), fixture(), fixture(false)]);
    assert.equal((await call('getAccount', {})).error?.status, 'UNAUTHENTICATED');
    assert.equal((await call('getAccount', {}, unverified.token)).error?.message, 'verify-email');
    assert.deepEqual((await call('getAccount', {}, outsider.token)).result, { account: null, hasInvitation: false });

    const bootstrap = await createInviteBatch(church, 'test-bootstrap');
    assert.deepEqual((await redeem(bootstrap.codes.both, admin.token)).result?.roles, ['participant', 'admin']);
    const issue = async () => (await call('issueInvite', {}, admin.token)).result;
    const issued = await issue();
    const signupCode = issued.codes.user;
    assert.deepEqual(Object.keys(issued.codes).sort(), ['admin', 'both', 'user']);
    assert.equal(new Set(Object.values(issued.codes)).size, 3);
    for (const code of Object.values(issued.codes)) {
      assert.match(code, /^[A-Z0-9]{7}$/);
      const grant = (await church.collection('invites').doc(inviteId(code)).get()).data();
      assert.equal(grant.expiresAt, issued.expiresAt);
      assert.equal(grant.expiresAt - grant.issuedAt, 30 * 86_400_000);
    }
    const email = `registration-${randomUUID()}@example.test`;
    const password = randomUUID();
    const unknownCode = signupCode.slice(0, 6);
    assert.equal((await call('register', { code: unknownCode, email, password, terms })).error?.message, 'invalid-invite');
    await assert.rejects(getAuth(app).getUserByEmail(email), { code: 'auth/user-not-found' });
    assert.equal((await call('checkInvitation', { code: signupCode.toLowerCase() })).result?.valid, true);
    const emailRegistration = { code: signupCode, email, password };
    assert.equal((await call('register', emailRegistration)).error?.message, 'terms-required');
    assert.equal((await call('register', { ...emailRegistration, terms: { ...terms, accepted: false } })).error?.message, 'terms-required');
    assert.equal((await call('register', { ...emailRegistration, terms: { ...terms, version: 'older' } })).error?.message, 'terms-version-changed');
    await assert.rejects(getAuth(app).getUserByEmail(email), { code: 'auth/user-not-found' });

    const competingEmail = `registration-${randomUUID()}@example.test`;
    const registrations = await Promise.all([email, competingEmail].map((address) => call('register', { code: signupCode, email: address, password, terms })));
    assert(registrations.every((entry) => entry.result?.created === true));
    for (const address of [email, competingEmail]) {
      const registered = await getAuth(app).getUserByEmail(address);
      await checkAcceptance(registered.uid, terms.locale);
      await getAuth(app).updateUser(registered.uid, { emailVerified: true });
      const { idToken } = await post('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo', {
        email: address, password, returnSecureToken: true,
      });
      assert.deepEqual((await call('getAccount', {}, idToken)).result, { account: null, hasInvitation: true });
      assert.deepEqual((await call('redeemInvite', profile, idToken)).result?.roles, ['participant']);
      const direct = `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents/${acceptanceRef(registered.uid).path}`;
      assert.equal((await fetch(direct, { headers: { Authorization: `Bearer ${idToken}` } })).status, 403);
    }
    assert.equal((await call('checkInvitation', { code: signupCode })).result?.valid, true);
    await checkPhoneOnboarding(issued.codes);

    const code = signupCode;
    const consumed = (await redeem(code, participant.token)).result;
    assert.deepEqual(consumed, { roles: ['participant'], profile: { ...profile, email: participant.email } });
    assert.deepEqual((await redeem(code, participant.token)).result, consumed);
    assert.equal((await call('issueInvite', {}, participant.token)).error?.message, 'admin-required');
    assert.equal((await call('revokeInvite', { code }, participant.token)).error?.message, 'admin-required');
    await checkPrograms(admin, participant, outsider);
    await checkReports(admin, participant, outsider);
    assert.deepEqual((await redeem(issued.codes.admin, adminOnly.token)).result?.roles, ['admin']);
    assert.deepEqual((await redeem(issued.codes.admin, participant.token)).result?.roles, ['participant', 'admin']);

    const revoked = code;
    assert.equal((await call('revokeInvite', { code: revoked }, admin.token)).result?.revoked, true);
    assert.equal((await redeem(revoked, outsider.token)).error?.message, 'unavailable-invite');

    const fresh = await issue();
    await church.collection('invites').doc(inviteId(fresh.codes.admin)).update({ expiresAt: 0 });
    assert.equal((await redeem(fresh.codes.admin, outsider.token)).error?.message, 'unavailable-invite');
    assert.equal((await call('checkInvitation', { code: fresh.codes.admin })).error?.message, 'unavailable-invite');

    const contested = fresh.codes.user;
    const competitor = await fixture();
    const results = await Promise.all([redeem(contested, outsider.token), redeem(contested, competitor.token)]);
    assert(results.every((item) => item.result?.roles.includes('participant')));

    const path = `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents/organizations/${organizationId}`;
    for (const token of [undefined, outsider.token, admin.token]) {
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      for (const suffix of [`members/${participant.uid}`, `invites/${inviteId(code)}`]) {
        assert.equal((await fetch(`${path}/${suffix}`, { headers })).status, 403);
        assert.equal((await fetch(`${path}/${suffix}`, { method: 'PATCH', headers, body: '{"fields":{}}' })).status, 403);
      }
    }
    await checkParticipation(admin, adminOnly);
  } finally {
    await deleteApp(app);
  }
});

async function checkPhoneOnboarding(codes) {
  const auth = getAuth(app);
  const phoneNumber = '+12025550187';
  const registration = { code: codes.user, phoneNumber, terms: { ...terms, locale: 'en' } };
  const api = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:';
  const lookup = () => auth.getUserByPhoneNumber(phoneNumber);
  await assert.rejects(lookup(), { code: 'auth/user-not-found' });
  try {
    assert.equal((await call('registerPhone', { ...registration, code: '' })).error?.message, 'invalid-invite');
    assert.equal((await call('registerPhone', { code: codes.user, phoneNumber })).error?.message, 'terms-required');
    await assert.rejects(lookup(), { code: 'auth/user-not-found' });
    assert.equal((await call('registerPhone', registration)).result?.ready, true);
    const { uid } = await lookup();
    const initialAcceptance = await checkAcceptance(uid, 'en');
    assert.equal((await call('registerPhone', { ...registration, code: codes.both })).result?.ready, true);
    assert.equal((await lookup()).uid, uid);
    assert.deepEqual(await checkAcceptance(uid, 'en'), initialAcceptance);

    const signInByPhone = async (checkInvalidCode = false) => {
      const { sessionInfo } = await post(`${api}sendVerificationCode?key=demo`, { phoneNumber });
      const response = await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${projectId}/verificationCodes`);
      const { verificationCodes } = await response.json();
      const verification = verificationCodes.find((entry) => entry.sessionInfo === sessionInfo);
      assert(verification, 'the emulator generated a text code');
      const verify = (code) => post(`${api}signInWithPhoneNumber?key=demo`, { sessionInfo, code });
      if (checkInvalidCode) {
        const wrongCode = verification.code === '000000' ? '111111' : '000000';
        assert.equal((await verify(wrongCode)).error?.message, 'INVALID_CODE');
      }
      const { idToken, localId } = await verify(verification.code);
      assert(idToken, 'the verified phone account can sign in');
      assert.equal(localId, uid);
      return idToken;
    };
    const token = await signInByPhone(true);
    assert.deepEqual((await call('getAccount', {}, token)).result, { account: null, hasInvitation: true });
    const account = (await call('redeemInvite', profile, token)).result;
    assert.deepEqual(account, { roles: ['participant'], profile: { ...profile, phone: phoneNumber, email: null } });
    assert.equal((await call('issueInvite', {}, token)).error?.message, 'admin-required');
    assert.deepEqual((await call('getAccount', {}, await signInByPhone())).result, { account, hasInvitation: false });
  } finally {
    const user = await lookup().catch((error) => {
      if (error.code === 'auth/user-not-found') return null;
      throw error;
    });
    if (user) await Promise.all([
      ...['members', 'registrations', 'redemptionLimits'].map((name) => church.collection(name).doc(user.uid).delete()),
      church.collection('invites').doc(inviteId(codes.user)).collection('redemptions').doc(user.uid).delete(),
      acceptanceRef(user.uid).delete(),
      auth.deleteUser(user.uid),
    ]);
  }
}

async function checkReports(admin, participant, outsider) {
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', dateStyle: 'short' }).format(new Date());
  const day = (offset) => new Date(Date.parse(today) + offset * 86_400_000).toISOString().slice(0, 10);
  const timestamp = (offset) => Date.parse(`${day(offset)}T17:00:00Z`);
  const title = { en: 'Report fixture', 'zh-CN': '统计示例' };
  const programId = randomUUID();
  const ref = church.collection('programs').doc(programId);
  const reportMember = church.collection('members').doc(`${programId}-report-a`);
  const references = [{ book: 'EPH', passage: '1:3' }, { book: 'EPH', passage: '1:4' }, { book: 'EPH', passage: '2:4-5' }];
  const cycle = (id, start, end) => ({ id, start: day(start), end: day(end), references });
  const plans = [
    { id: 'alpha', title, start: day(-8), end: day(8), cycles: [cycle('early', -8, -2), cycle('current', -1, 1), cycle('upcoming', 2, 8)] },
    { id: 'beta', title, start: day(0), end: day(2), cycles: [cycle('current', 0, 2)] },
    { id: 'gamma', title, start: day(-12), end: day(-10), cycles: [cycle('empty', -12, -10)] },
  ];
  await ref.set({ id: programId, revision: 1, status: 'published', title, start: day(-12), end: day(8), plans });
  try {
    const batch = db.batch();
    function enrollment(plan, id, data, records, confirmations = {}) {
      const person = ref.collection('participation').doc(plan).collection('enrollments').doc(id);
      batch.set(person, data);
      for (const [cycleId, done] of Object.entries(records)) {
        batch.set(person.collection('checkIns').doc(cycleId), { done, pairId: data.pairId, ...confirmations[cycleId] });
      }
    }
    const allDone = { write: true, recite: true, pray: true };
    batch.set(reportMember, { profile: { displayName: '陈，"示例"', email: 'report-fixture@example.test' } });
    enrollment('alpha', reportMember.id, { joinedAt: timestamp(-9), pairId: 'pair-one' }, { early: allDone, current: { write: true }, upcoming: allDone },
      { early: { acknowledged: true }, current: { confirmed: ['write'] }, upcoming: { confirmed: ['write', 'recite', 'pray'] } });
    enrollment('alpha', 'fixture-b', { joinedAt: timestamp(0), pairId: null }, { early: allDone, current: allDone });
    batch.set(ref.collection('participation').doc('alpha').collection('pairs').doc('pair-one'), { members: [reportMember.id, 'fixture-c'] });
    enrollment('alpha', 'fixture-c', { joinedAt: timestamp(-9), withdrawnAt: timestamp(-3), pairId: 'pair-one' }, { early: { write: true, pray: true }, current: allDone },
      { early: { confirmed: ['write'] } });
    enrollment('beta', reportMember.id, { joinedAt: timestamp(-2), pairId: null }, { current: { recite: true } });
    await batch.commit();

    assert.equal((await call('completionReport', { programId }, participant.token)).error?.message, 'admin-required');
    const report = (await call('completionReport', { programId }, admin.token)).result;
    assert.equal(report?.today, today);
    assert.deepEqual(report.enrollment, { enrolled: 2, paired: 1, pending: 1 });
    assert.deepEqual(report.completion, { eligible: 5, complete: 2, write: 4, recite: 3, pray: 3,
      confirmed: { write: 3, recite: 1, pray: 1 } });
    assert.deepEqual(report.plans[0].cycles.map(({ eligible, complete, upcoming }) => [eligible, complete, upcoming]), [[2, 2, false], [2, 0, false], [0, 0, true]]);
    assert.deepEqual(report.plans[0].cycles[1].confirmed, { write: 1, recite: 0, pray: 0 });
    assert.deepEqual(report.plans[0].completion.confirmed, { write: 3, recite: 1, pray: 1 });
    assert.equal(report.plans[2].cycles[0].eligible, 0);
    assert.deepEqual(report.plans[0].cycles.map(({ checkedIn }) => checkedIn), [2, 2, 0]);
    assert.deepEqual(report.plans[0].participants.find(({ displayName }) => displayName === '陈，"示例"'), {
      code: 'REPORT-A', displayName: '陈，"示例"', eligible: 2, selfCheckIns: 4, confirmations: 4, completedCycles: 1,
    });
    assert.equal(report.plans[1].participants[0].selfCheckIns, 1);
    assert(!JSON.stringify(report).includes(reportMember.id));
    assert(!JSON.stringify(report).includes('report-fixture@example.test'));
    const detailsRequest = { programId, planId: 'alpha' };
    assert.equal((await call('checkInReportDetails', detailsRequest)).error?.status, 'UNAUTHENTICATED');
    assert.equal((await call('checkInReportDetails', detailsRequest, participant.token)).error?.message, 'admin-required');
    const details = (await call('checkInReportDetails', detailsRequest, admin.token)).result;
    assert.equal(details.nextCursor, null);
    assert.equal(details.rows.length, 4);
    assert.deepEqual(details.rows.find(({ code, cycleNumber }) => code === 'REPORT-A' && cycleNumber === 1), {
      code: 'REPORT-A', displayName: '陈，"示例"', cycleNumber: 1, start: day(-8), end: day(-2),
      done: ['write', 'recite', 'pray'], confirmed: ['write', 'recite', 'pray'], complete: true,
    });
    assert.equal(details.rows.filter(({ code }) => code === 'IXTURE-B')[0].cycleNumber, 2);
    assert(!JSON.stringify(details).includes('report-fixture@example.test'));
    await ref.update({ status: 'archived' });
    assert.deepEqual((await call('completionReport', { programId }, admin.token)).result, report);
    assert.deepEqual((await call('checkInReportDetails', detailsRequest, admin.token)).result, details);

    const request = { programId, planId: 'alpha', cycleId: 'early' };
    assert.equal((await call('cycleScripture', { ...request, edition: 'web' }, outsider.token)).error?.message, 'membership-required');
    const en = (await call('cycleScripture', { ...request, edition: 'web' }, participant.token)).result;
    assert.match(en.attribution, /World English Bible/);
    assert.deepEqual(en.passages.map(({ text, ...reference }) => reference), references);
    assert.equal((await call('cycleScripture', { ...request, edition: 'unsupported' }, participant.token)).error?.message, 'invalid-selection');
    const { lookupPassages, readPassage } = require('../functions/scripture-text.cjs');
    const fallback = await lookupPassages('web', references, async () => { throw new Error('provider unavailable'); });
    assert.deepEqual(fallback.passages, references.map((reference) => ({ ...reference, text: null })));
    const rows = (chapter, verses) => ({ chapter, verses: verses.map((verse) => ({ verse, text: `Fixture ${chapter}:${verse}` })) });
    const span = await readPassage('cus', { book: 'EPH', passage: '1:2-2:2' }, async (path) => {
      assert.equal(path, 'cus/49');
      return { abbreviation: 'cus', chapters: [rows(1, [1, 2, 3]), rows(2, [1, 2, 3])] };
    });
    assert.equal(span, 'Fixture 1:2\nFixture 1:3\nFixture 2:1\nFixture 2:2');
    await ref.update({ status: 'draft' });
    assert.equal((await call('completionReport', { programId }, admin.token)).error?.message, 'invalid-selection');
    assert.equal((await call('checkInReportDetails', detailsRequest, admin.token)).error?.message, 'invalid-selection');
    assert.equal((await call('cycleScripture', { ...request, edition: 'web' }, participant.token)).error?.message, 'invalid-selection');
    assert.equal((await call('previewScripture', { edition: 'cus', references }, participant.token)).error?.message, 'admin-required');
    assert.equal((await call('previewScripture', { edition: 'cus', references: [{ book: 'EPH', passage: 'nope' }] }, admin.token)).error?.message, 'invalid-selection');
    const zh = (await call('previewScripture', { edition: 'cus', references }, admin.token)).result;
    assert.match(zh.attribution, /和合本/);
    assert.deepEqual(zh.passages.map(({ text, ...reference }) => reference), references);
  } finally {
    await db.recursiveDelete(ref);
    await reportMember.delete();
  }
}

async function checkParticipation(admin, adminOnly) {
  const participants = await Promise.all([fixture(), fixture(), fixture(), fixture()]);
  const [a, b, c, brother] = participants;
  const { codes } = await createInviteBatch(church, 'test-pairing');
  for (const [index, person] of participants.entries()) {
    const group = person === brother ? 'brothers' : 'sisters';
    assert.deepEqual((await call('redeemInvite', { ...profile, group, displayName: `Test Person ${index + 1}`, code: codes.user }, person.token)).result?.roles, ['participant']);
  }
  const programId = randomUUID();
  const planId = 'pairing-plan';
  const cycleId = 'pairing-cycle';
  const secondPlan = 'second-plan';
  const scope = { programId, planId, cycleId };
  const title = { en: 'Pairing test', 'zh-CN': '配对测试' };
  const callTime = Date.now() + 2 * 86_400_000;
  const dates = { start: churchDay(Date.now()), end: churchDay(callTime + 3 * 86_400_000) };
  const plan = { id: planId, title, ...dates, cadence: 'weekly', defaultBook: 'EPH', cycles: [{ id: cycleId, ...dates, references: [{ book: 'EPH', passage: '1:3' }] }] };
  const future = { start: churchDay(callTime), end: dates.end };
  const past = { start: churchDay(Date.now() - 7 * 86_400_000), end: churchDay(Date.now() - 86_400_000) };
  const lastDay = { start: dates.start, end: dates.start };
  const program = { id: programId, revision: 0, publish: true, title, ...dates, start: past.start, plans: [
    plan, { ...plan, ...lastDay, id: secondPlan, cycles: [{ ...plan.cycles[0], ...lastDay, id: 'another-cycle' }] },
    { ...plan, ...future, id: 'future-plan', cycles: [{ ...plan.cycles[0], ...future, id: 'future-cycle' }] },
    { ...plan, ...past, id: 'past-plan', cycles: [{ ...plan.cycles[0], ...past, id: 'past-cycle' }] },
  ] };
  const ref = church.collection('programs').doc(programId);
  const get = async (token, selected = scope) => (await call('getParticipation', selected, token)).result;
  const join = (person, selected = scope) => call('joinPlan', selected, person.token);
  const save = (person, pairId, activity, checked = true) => call('saveCycleCheckIn', { ...scope, activity, checked, pairId, prior: [] }, person.token);
  const notices = async (person) => (await call('pairInbox', {}, person.token)).result.filter((item) => item.programId === programId);
  try {
    assert.equal((await call('saveProgram', program, admin.token)).result?.status, 'published');
    await ref.collection('participation').doc(planId).set({ launchAnnouncedAt: Date.now() });
    const home = async (person) => (await call('participantHome', {}, person.token)).result?.plans.filter((item) => item.programId === programId);
    const visible = await home(a);
    assert.deepEqual(visible.map(({ enrolled, active, open }) => [enrolled, active, open]),
      [[false, false, true], [false, false, true], [false, false, true], [false, false, false]]);
    assert.deepEqual(visible.filter((item) => item.visible).map((item) => item.planId), [planId, secondPlan]);
    assert.equal((await join(a, { ...scope, planId: 'future-plan' })).result?.joined, true);
    assert.equal((await join(b, { ...scope, planId: 'future-plan' })).result?.joined, true);
    const futureScope = { ...scope, planId: 'future-plan' };
    assert.equal((await home(a)).find((item) => item.planId === 'future-plan').partnerName, undefined);
    assert.equal((await call('reassignPair', { ...futureScope, first: a.uid, second: b.uid, firstPair: null, secondPair: null }, admin.token)).result?.assigned, true);
    assert.equal((await home(a)).find((item) => item.planId === 'future-plan').partnerName, 'Test Person 2');
    assert.equal((await join(a, { ...scope, planId: 'past-plan' })).error?.message, 'plan-not-open');
    assert.equal((await call('participantHome', {}, adminOnly.token)).error?.message, 'participant-required');
    assert.equal((await call('joinPlan', scope, adminOnly.token)).error?.message, 'participant-required');
    assert.equal((await save(a, null, 'write')).error?.message, 'enrollment-required');
    const two = await Promise.all([join(a), join(b)]);
    assert(two.every((entry) => entry.result?.joined));
    assert.deepEqual((await home(a)).map(({ enrolled, active }) => [enrolled, active]),
      [[true, true], [false, false], [true, true], [false, false]]);
    let [own, other] = await Promise.all([get(a.token), get(b.token)]);
    assert(own.pairId);
    assert.equal(own.pairId, other.pairId);
    assert.equal(own.partner.displayName, 'Test Person 2');
    assert.equal(other.partner.displayName, 'Test Person 1');
    assert.deepEqual(Object.keys(own.partner).sort(), ['checkIn', 'displayName']);
    assert.equal((await call('updateDisplayName', { displayName: '  ' }, b.token)).error?.message, 'invalid-display-name');
    assert.deepEqual((await call('updateDisplayName', { displayName: '  林姊妹  ' }, b.token)).result, { displayName: '林姊妹' });
    assert.equal((await get(a.token)).partner.displayName, '林姊妹');
    const roster = (await call('pairingRoster', scope, admin.token)).result;
    assert.equal(roster.find((item) => item.id === a.uid).partnerId, b.uid);
    assert.equal(roster.find((item) => item.id === b.uid).displayName, '林姊妹');
    assert(roster.every((item) => !Object.hasOwn(item, 'email') && !Object.hasOwn(item, 'phone')));
    assert.equal((await join(a)).result?.joined, true);
    assert.equal((await notices(a)).length, 1);
    assert.equal((await notices(b)).length, 1);
    await Promise.all([join(c), join(brother)]);
    assert.equal((await get(c.token)).partner, null);
    assert.equal((await get(brother.token)).partner, null);
    assert.equal((await call('acknowledgeCycle', { ...scope, pairId: own.pairId, activity: 'write' }, c.token)).error?.message, 'partner-required');

    const updateCall = (person, action, revision, startsAt) => call('updateCallPlan', { ...scope, action, revision, startsAt, pairId: own.pairId }, person.token);
    assert.equal((await updateCall(adminOnly, 'propose', 0, callTime)).error?.message, 'participant-required');
    assert.equal((await updateCall(c, 'propose', 0, callTime)).error?.message, 'partner-required');
    assert.equal((await updateCall(a, 'propose', 0, callTime - 4 * 86_400_000)).error?.message, 'call-outside-cycle');
    assert.equal((await updateCall(a, 'propose', 0, callTime + 10 * 86_400_000)).error?.message, 'call-outside-cycle');
    assert.deepEqual((await updateCall(a, 'propose', 0, callTime)).result, { status: 'proposed', startsAt: callTime, revision: 1, proposedByYou: true });
    assert.equal((await get(b.token)).call.proposedByYou, false);
    assert.equal((await get(c.token)).call, null);
    assert.equal((await updateCall(a, 'accept', 1)).error?.message, 'partner-must-respond');
    assert.equal((await updateCall(b, 'decline', 1)).result.status, 'declined');
    assert.equal((await updateCall(a, 'propose', 1, callTime)).error?.message, 'call-changed');
    assert.equal((await updateCall(b, 'propose', 2, callTime + 60_000)).result.status, 'proposed');
    assert.equal((await updateCall(a, 'accept', 3)).result.status, 'accepted');
    assert.equal((await get(b.token)).call.startsAt, callTime + 60_000);
    assert.equal((await updateCall(b, 'cancel', 4)).result.status, 'canceled');
    const callNotices = (await notices(b)).filter((item) => item.kind.startsWith('call-'));
    assert.deepEqual(callNotices.map((item) => item.kind).sort(), ['call-accepted', 'call-proposed']);
    assert.equal(callNotices.find((item) => item.kind === 'call-proposed')?.threadId, own.pairId);
    assert(callNotices.every((item) => item.cycleId === cycleId && !Object.hasOwn(item, 'startsAt')));
    const sendMessage = (person, kind, extra = {}, pairId = own.pairId) => call('sendPartnerMessage', { ...scope, pairId, kind, ...extra }, person.token);
    const listMessages = (person, pairId = own.pairId) => call('listPartnerMessages', { ...scope, pairId }, person.token);
    const photo = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==', 'base64');
    const sentText = await sendMessage(a, 'text', { text: 'Fixture call plan' });
    assert.equal(sentText.result?.text, 'Fixture call plan');
    const retainedText = await sendMessage(b, 'text', { text: 'Retained for the original pair' });
    assert.equal(retainedText.result?.kind, 'text');
    const sentPhoto = await sendMessage(b, 'photo', { mime: 'image/jpeg', base64: photo.toString('base64') });
    assert.equal(sentPhoto.result?.kind, 'photo');
    const mediaPath = `partner-media/organizations/${organizationId}/programs/${programId}/participation/${planId}/pairs/${own.pairId}/threads/${cycleId}/partnerMessages/${sentPhoto.result.id}`;
    const object = getStorage(app).bucket(`${projectId}.appspot.com`).file(mediaPath);
    assert.equal((await object.exists())[0], true);
    const directMedia = `http://127.0.0.1:9199/v0/b/${projectId}.appspot.com/o/${encodeURIComponent(mediaPath)}?alt=media`;
    assert.equal((await fetch(directMedia)).status, 403);
    assert.equal((await listMessages(b)).result?.items.length, 3);
    assert.equal((await listMessages(c)).error?.message, 'partner-required');
    assert.equal((await listMessages(adminOnly)).error?.message, 'participant-required');
    assert.equal((await call('readPartnerMedia', { ...scope, pairId: own.pairId, id: sentPhoto.result.id }, c.token)).error?.message, 'partner-required');
    const loadedPhoto = await call('readPartnerMedia', { ...scope, pairId: own.pairId, id: sentPhoto.result.id }, a.token);
    assert.equal(loadedPhoto.result?.base64, photo.toString('base64'));
    const uploadScope = { ...scope, pairId: own.pairId };
    assert.deepEqual((await call('listPartnerUploads', uploadScope, a.token)).result?.map(({ id }) => id), [sentPhoto.result.id]);
    assert.deepEqual((await call('listPartnerUploads', uploadScope, b.token)).result, []);
    assert.equal((await call('listPartnerUploads', uploadScope, c.token)).error?.message, 'partner-required');
    assert.equal((await call('listPartnerUploads', uploadScope, adminOnly.token)).error?.message, 'participant-required');
    assert((await notices(a)).some((item) => item.kind === 'partner-upload' && item.threadId === own.pairId && !Object.hasOwn(item, 'mime')));
    assert.equal((await call('deletePartnerMessage', { ...scope, pairId: own.pairId, id: sentText.result.id }, b.token)).error?.message, 'sender-required');
    assert.equal((await call('deletePartnerMessage', { ...scope, pairId: own.pairId, id: sentPhoto.result.id }, b.token)).result?.removed, true);
    assert.equal((await object.exists())[0], false);
    assert.equal((await call('readPartnerMedia', { ...scope, pairId: own.pairId, id: sentPhoto.result.id }, a.token)).error?.message, 'media-unavailable');
    assert.deepEqual((await call('listPartnerUploads', uploadScope, a.token)).result, []);
    assert((await notices(b)).some((item) => item.kind === 'partner-message' && item.threadId === own.pairId));
    const documentPath = `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents/organizations/${organizationId}/programs/${programId}/participation/${planId}/pairs/${own.pairId}/callPlans/${cycleId}`;
    for (const token of [undefined, a.token, c.token, adminOnly.token]) {
      assert.equal((await fetch(documentPath, { headers: token ? { Authorization: `Bearer ${token}` } : {} })).status, 403);
    }

    assert.deepEqual((await save(a, own.pairId, 'write')).result?.done, ['write']);
    other = await get(b.token);
    assert.deepEqual(other.partner.checkIn.done, ['write']);
    const confirm = (activity) => call('acknowledgeCycle', { ...scope, pairId: other.pairId, activity }, b.token);
    assert.equal((await confirm(undefined)).error?.message, 'invalid-selection');
    assert.equal((await confirm('recite')).error?.message, 'check-in-unavailable');
    assert.equal((await notices(b)).filter((item) => item.kind === 'partner-check-in').length, 1);
    assert.equal((await confirm('write')).result?.acknowledged, true);
    assert.deepEqual((await get(a.token)).own.confirmed, ['write']);
    await save(a, own.pairId, 'recite');
    await save(a, own.pairId, 'pray');
    await save(a, own.pairId, 'pray');
    const completionNotices = (await notices(b)).filter((item) => item.kind === 'partner-check-in');
    assert.equal(completionNotices.length, 1);
    assert.equal(completionNotices[0].threadId, own.pairId);
    assert.equal(completionNotices[0].cycleId, cycleId);
    assert.deepEqual((await get(a.token)).own.confirmed, ['write']);
    assert.equal((await confirm('recite')).result?.acknowledged, true);
    assert.deepEqual((await get(a.token)).own.confirmed, ['write', 'recite']);
    assert.equal((await confirm('pray')).result?.acknowledged, true);
    assert.deepEqual((await get(a.token)).own.confirmed, ['write', 'recite', 'pray']);
    await save(a, own.pairId, 'recite', false);
    assert.deepEqual((await get(a.token)).own.confirmed, ['write', 'pray']);
    await save(a, own.pairId, 'recite', true);
    assert.deepEqual((await get(a.token)).own.confirmed, ['write', 'pray']);
    await save(a, own.pairId, 'recite', false);
    await save(a, own.pairId, 'pray', false);
    assert.deepEqual((await get(a.token)).own.confirmed, ['write']);
    assert.equal((await call('pairingRoster', scope, a.token)).error?.message, 'admin-required');
    const pair = (first, second, firstPair, secondPair) => call('reassignPair', { ...scope, first, second, firstPair, secondPair }, admin.token);
    assert.equal((await pair(a.uid, brother.uid, own.pairId, null)).error?.message, 'same-group-required');
    assert.equal((await pair(a.uid, c.uid, null, null)).error?.message, 'pairing-changed');
    assert.equal((await pair(a.uid, c.uid, own.pairId, null)).result?.assigned, true);
    assert.equal((await listMessages(c, own.pairId)).error?.message, 'partner-required');
    assert.equal((await call('listPartnerUploads', uploadScope, c.token)).error?.message, 'partner-required');
    const formerThreads = (await call('listPartnerThreads', scope, a.token)).result;
    const formerThread = formerThreads.find((item) => item.id === own.pairId);
    const oldPair = ref.collection('participation').doc(planId).collection('pairs').doc(own.pairId);
    const endedAt = (await oldPair.get()).get('endedAt');
    assert.equal(formerThread?.expiry, endedAt + 30 * 86_400_000);
    assert.equal((await listMessages(a, own.pairId)).result?.items.length, 2);
    assert.equal((await sendMessage(a, 'text', { text: 'too late' }, own.pairId)).error?.message, 'partner-thread-read-only');
    assert.equal((await call('deletePartnerMessage', { ...scope, pairId: own.pairId, id: sentText.result.id }, a.token)).result?.removed, true);
    assert.equal((await listMessages(b, own.pairId)).result?.items.length, 1);
    const { sweepPartnerContent } = require('../functions/partner-retention.cjs');
    await oldPair.update({ endedAt: Date.now() - 31 * 86_400_000 });
    assert.equal((await listMessages(a, own.pairId)).error?.message, 'partner-content-expired');
    await sweepPartnerContent(db);
    assert.equal((await oldPair.collection('threads').doc(cycleId).collection('partnerMessages').doc(retainedText.result.id).get()).exists, false);
    assert.equal((await get(b.token)).partner, null);
    assert.equal((await get(b.token)).call, null);
    assert.equal((await get(c.token)).call, null);
    assert.equal((await updateCall(a, 'propose', 5, callTime)).error?.message, 'pairing-changed');
    assert.equal((await notices(b)).filter((item) => item.kind === 'pending').length, 1);
    assert.equal((await notices(c)).filter((item) => item.kind === 'paired').length, 1);
    assert.deepEqual((await get(c.token)).partner.checkIn.done, []);
    assert.deepEqual((await get(a.token)).own.done, ['write']);
    assert.equal((await save(a, own.pairId, 'pray')).error?.message, 'pairing-changed');
    own = await get(a.token);
    assert.deepEqual((await save(a, own.pairId, 'pray')).result?.done, ['write', 'pray']);
    assert.deepEqual((await get(c.token)).partner.checkIn.done, ['write', 'pray']);
    const { id: inboxId, createdAt } = (await notices(a))[0];
    assert.equal((await call('readPairNotice', { id: inboxId }, a.token)).result?.read, true);
    assert.equal((await notices(a)).filter((item) => item.read).length, 1);
    const changeNotice = (action, token = a.token, version = createdAt) =>
      call('readPairNotice', { id: inboxId, action, createdAt: version }, token);
    assert.equal((await changeNotice('delete', brother.token)).result?.changed, false);
    assert.equal((await changeNotice('delete', a.token, createdAt - 1)).result?.changed, false);
    assert.deepEqual((await changeNotice('unread')).result, { read: false, changed: true });
    assert.equal((await notices(a)).find((item) => item.id === inboxId)?.read, false);
    assert.equal((await changeNotice('delete')).result?.changed, true);
    assert.equal((await notices(a)).some((item) => item.id === inboxId), false);
    assert.equal((await changeNotice('unread')).result?.changed, false);
    assert.equal((await call('announcePairings', scope, a.token)).error?.message, 'admin-required');
    const announced = await call('announcePairings', scope, admin.token);
    assert.equal(announced.result?.sent, 2);
    assert.equal((await call('announcePairings', scope, admin.token)).result?.sent, 0);
    assert.equal((await notices(a)).find((item) => item.id.startsWith('pair-announcement-'))?.partnerName, 'Test Person 3');
    const elsewhere = { ...scope, planId: secondPlan, cycleId: 'another-cycle' };
    assert.equal((await get(a.token, elsewhere)).enrolled, false);
    assert.equal((await join(a, elsewhere)).result?.joined, true);
    assert.equal((await get(a.token, elsewhere)).partner, null);
    assert.equal((await call('archiveProgram', { id: programId }, admin.token)).result?.status, 'archived');
    assert.equal((await home(a))[0].enrolled, true);
    assert((await home(a)).every((item) => !item.open));
    assert.deepEqual((await get(a.token)).own.done, ['write', 'pray']);
    assert.equal((await save(a, own.pairId, 'recite')).error?.message, 'plan-read-only');
  } finally {
    await db.recursiveDelete(ref);
  }
}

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
