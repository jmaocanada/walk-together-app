const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');
const { test } = require('node:test');
const requireFunction = createRequire(require.resolve('../functions/package.json'));
const { initializeApp, deleteApp } = requireFunction('firebase-admin/app');
const { getFirestore } = requireFunction('firebase-admin/firestore');
const { churchDay } = require('../functions/calendar.cjs');
const { ephesiansDraft } = require('../functions/ephesians.cjs');
const cycleReminders = require('../functions/cycle-reminders.cjs');
const participation = require('../functions/participation.cjs');
const { firstPairNotice } = require('../functions/plan-notices.cjs');
const programEndpoints = require('../functions/programs.cjs');

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
const day = 86_400_000;

test('Ephesians assigns all 52 readings to consecutive Monday–Sunday cycles', () => {
  assert.deepEqual(ephesiansDraft.plans.map((plan) => plan.cycles.length), [17, 18, 17]);
  const cycles = ephesiansDraft.plans.flatMap((plan) => plan.cycles);
  assert.equal(cycles[0].start, '2026-12-28');
  assert.equal(cycles[0].end, '2027-01-03');
  for (const [index, cycle] of cycles.entries()) {
    assert.equal(new Date(cycle.start).getUTCDay(), 1);
    assert.equal(Date.parse(cycle.end) - Date.parse(cycle.start), 6 * day);
    if (index) assert.equal(Date.parse(cycle.start) - Date.parse(cycles[index - 1].end), day);
  }
});

test('reimport corrects the original Ephesians draft dates only once', { timeout: 30_000 }, async () => {
  const app = initializeApp({ projectId: 'demo-walk-together' });
  const db = getFirestore(app);
  const church = db.collection('organizations').doc(`import-${randomUUID()}`);
  const doc = church.collection('programs').doc(ephesiansDraft.id);
  const importDraft = programEndpoints(db, church, async () => 'fixture-admin').importEphesians;
  const earlierDates = [
    ['2027-01-01', '2027-04-30'],
    ['2027-05-01', '2027-08-31'],
    ['2027-09-01', '2027-12-31'],
  ];
  const draft = structuredClone(ephesiansDraft);
  Object.assign(draft, { start: '2027-01-01', end: '2027-12-31', status: 'draft', revision: 4 });
  for (const [index, plan] of draft.plans.entries()) {
    [plan.start, plan.end] = earlierDates[index];
    const date = (offset) => new Date(Date.parse(plan.start) + offset * day).toISOString().slice(0, 10);
    for (const [week, cycle] of plan.cycles.entries()) {
      cycle.start = date(week * 7);
      cycle.end = week === plan.cycles.length - 1 ? plan.end : date(week * 7 + 6);
    }
  }
  draft.plans[0].title.en = 'Edited fixture title';
  draft.plans[0].cycles[0].references = [{ book: 'EPH', passage: '1:3-4' }];
  try {
    await doc.set(draft);
    const refreshed = await importDraft.run({});
    assert.equal(refreshed.start, '2026-12-28');
    assert.equal(refreshed.end, '2027-12-26');
    assert.equal(refreshed.revision, 5);
    assert.equal(refreshed.plans[0].cycles[0].end, '2027-01-03');
    assert.equal(refreshed.plans[0].title.en, 'Edited fixture title');
    assert.deepEqual(refreshed.plans[0].cycles[0].references, [{ book: 'EPH', passage: '1:3-4' }]);
    assert.deepEqual(await importDraft.run({}), refreshed);
    await doc.set({ ...draft, status: 'published' });
    assert.equal((await importDraft.run({})).start, '2027-01-01');
    draft.plans[0].cycles[0].end = '2027-01-06';
    await doc.set(draft);
    assert.deepEqual(await importDraft.run({}), draft);
  } finally {
    await doc.delete();
    await deleteApp(app);
  }
});

test('launch preserves manual pairs, awards private streaks and announces one milestone', { timeout: 60_000 }, async () => {
  const app = initializeApp({ projectId: 'demo-walk-together' });
  const db = getFirestore(app);
  const church = db.collection('organizations').doc(`launch-${randomUUID()}`);
  const member = (uid) => church.collection('members').doc(uid);
  const endpoints = participation(db, church, async () => 'coordinator', ({ uid }) => ({ uid }), member);
  const now = Date.now();
  const date = (offset) => churchDay(now + offset * day);
  const plan = { id: 'launch', start: date(1), end: date(2), cycles: [{ id: 'launch-cycle', start: date(1), end: date(2) }] };
  const current = { id: 'current', start: date(-3), end: date(0), cycles: [
    { id: 'past-cycle', start: date(-3), end: date(-1) }, { id: 'current-cycle', start: date(0), end: date(0) },
  ] };
  const program = church.collection('programs').doc('test-season');
  const scope = (planId) => ({ programId: program.id, planId });
  const planRef = (planId) => program.collection('participation').doc(planId);
  const enrollment = (planId, uid) => planRef(planId).collection('enrollments').doc(uid);
  const inbox = (uid) => church.collection('inboxes').doc(uid).collection('items');
  const people = ['a', 'b', 'c', 'd', 'e'];
  const readNotices = async (uid) => (await inbox(uid).get()).docs.map((doc) => doc.data());
  try {
    await program.set({ id: program.id, status: 'published', start: current.start, end: plan.end, plans: [current, plan] });
    await Promise.all(people.map((uid) => member(uid).set({
      roles: ['participant'], profile: { group: uid === 'e' ? 'brothers' : 'sisters', displayName: `Fixture ${uid}` },
    })));
    for (const uid of people) await endpoints.joinPlan.run({ uid, data: scope(plan.id) });
    for (const uid of people) assert.equal((await enrollment(plan.id, uid).get()).get('pairId'), null);
    await endpoints.reassignPair.run({ data: { ...scope(plan.id), first: 'a', second: 'b', firstPair: null, secondPair: null } });
    const manualPair = (await enrollment(plan.id, 'a').get()).get('pairId');
    assert(manualPair);
    assert.deepEqual(await readNotices('a'), []);

    const launch = cycleReminders(db, church, () => {});
    const scheduleTime = `${date(1)}T12:00:00Z`;
    await launch.run({ scheduleTime });
    await launch.run({ scheduleTime });
    assert.equal((await enrollment(plan.id, 'a').get()).get('pairId'), manualPair);
    assert.equal((await enrollment(plan.id, 'c').get()).get('partner'), 'd');
    assert.equal((await enrollment(plan.id, 'e').get()).get('partner'), null);
    for (const uid of people) {
      const notices = await readNotices(uid);
      assert.equal(notices.length, 1);
      assert.equal(notices[0].kind, 'plan-started');
      assert.equal(notices[0].partnerAssigned, uid !== 'e');
    }

    const done = { write: true, recite: true, pray: true };
    await Promise.all([
      planRef(current.id).collection('pairs').doc('pair-0').set({ members: ['a', 'b'] }),
      planRef(current.id).collection('pairs').doc('pair-1').set({ members: ['c', 'd'] }),
    ]);
    for (const [index, uid] of people.entries()) {
      const ref = enrollment(current.id, uid);
      const pairId = index < 4 ? `pair-${Math.floor(index / 2)}` : null;
      await ref.set({ joinedAt: now - 4 * day, pairId, partner: pairId ? people[index ^ 1] : null });
      if (!pairId) continue;
      await ref.collection('checkIns').doc('past-cycle').set({ pairId, done, confirmed: ['write'] });
      await ref.collection('checkIns').doc('current-cycle').set({ pairId, done, confirmed: [index % 2 ? 'recite' : 'write'] });
    }
    assert.equal((await endpoints.participantHome.run({ uid: 'b' })).streak, 1);
    const complete = (uid, pairId) => endpoints.acknowledgeCycle.run({
      uid, data: { ...scope(current.id), cycleId: 'current-cycle', pairId, activity: 'write' },
    });
    await Promise.all([complete('a', 'pair-0'), complete('c', 'pair-1')]);
    assert.equal((await endpoints.participantHome.run({ uid: 'b' })).streak, 2);
    assert.equal((await endpoints.participantHome.run({ uid: 'e' })).streak, 0);
    const count = await endpoints.getParticipation.run({ uid: 'e', data: { ...scope(current.id), cycleId: 'current-cycle', includePairCount: true } });
    assert.equal(count.completedPairs, 2);
    await enrollment(current.id, 'b').collection('checkIns').doc('past-cycle').delete();
    assert.equal((await endpoints.participantHome.run({ uid: 'b' })).streak, 1);
    const milestones = await planRef(current.id).collection('cycleMilestones').get();
    assert.equal(milestones.size, 1);
    const event = { data: milestones.docs[0], params: { ...scope(current.id), cycleId: 'current-cycle' } };
    const deliver = firstPairNotice(db, church, () => {});
    await deliver.run(event);
    await deliver.run(event);
    for (const uid of people) {
      const announcements = (await readNotices(uid)).filter(({ kind }) => kind === 'first-pair-completed');
      assert.equal(announcements.length, 1);
      assert.deepEqual(Object.keys(announcements[0]).sort(), ['createdAt', 'cycleId', 'kind', 'pairNames', 'planId', 'programId', 'read']);
      assert(['Fixture a,Fixture b', 'Fixture c,Fixture d'].includes(announcements[0].pairNames.join(',')));
    }
  } finally {
    await db.recursiveDelete(church);
    await deleteApp(app);
  }
});
