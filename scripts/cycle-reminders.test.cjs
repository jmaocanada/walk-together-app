const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');
const { test } = require('node:test');
const requireFunction = createRequire(require.resolve('../functions/package.json'));
const { initializeApp, deleteApp } = requireFunction('firebase-admin/app');
const { getFirestore } = requireFunction('firebase-admin/firestore');
const cycleReminders = require('../functions/cycle-reminders.cjs');

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';

test('cycle starts create one reminder per eligible participant across retries', { timeout: 30_000 }, async () => {
  const app = initializeApp({ projectId: 'demo-walk-together' });
  const db = getFirestore(app);
  const church = db.collection('organizations').doc(`cycle-test-${randomUUID()}`);
  const scheduleTime = '2027-01-03T09:00:00Z';
  const scheduledAt = Date.parse(scheduleTime);
  const plan = { id: 'plan', cycles: [{ id: 'first-cycle', start: '2027-01-03' }] };
  const otherPlan = { id: 'other-plan', cycles: [{ id: 'later-cycle', start: '2027-01-04' }] };
  const program = church.collection('programs').doc('program');
  const draft = church.collection('programs').doc('draft');
  const enroll = (season, planId, uid, data = {}) => season.collection('participation').doc(planId)
    .collection('enrollments').doc(uid).set({ joinedAt: scheduledAt - 1, ...data });
  const inbox = (uid) => church.collection('inboxes').doc(uid).collection('items');
  const job = cycleReminders(db, church, () => {});
  try {
    await Promise.all([
      program.set({ status: 'published', plans: [plan, otherPlan] }),
      draft.set({ status: 'draft', plans: [plan] }),
      enroll(program, plan.id, 'paired', { pairId: 'pair' }),
      enroll(program, plan.id, 'unpaired', { pairId: null }),
      enroll(program, plan.id, 'withdrawn', { withdrawnAt: scheduledAt - 1 }),
      enroll(program, plan.id, 'late', { joinedAt: scheduledAt + 1 }),
      enroll(program, otherPlan.id, 'other-plan'),
      enroll(draft, plan.id, 'draft-only'),
    ]);

    await job.run({ scheduleTime: '2027-01-03T02:00:00Z' });
    assert.equal((await inbox('paired').get()).size, 0, 'Toronto is still on the previous day');
    await Promise.all([job.run({ scheduleTime }), job.run({ scheduleTime })]);

    for (const uid of ['paired', 'unpaired']) {
      const { docs } = await inbox(uid).get();
      assert.equal(docs.length, 1);
      assert.match(docs[0].id, /^[a-z0-9-]{1,80}$/);
      const { createdAt, ...notice } = docs[0].data();
      assert(Number.isFinite(createdAt));
      assert.deepEqual(notice, {
        kind: 'cycle-started', programId: program.id, planId: plan.id, cycleId: 'first-cycle', read: false,
      });
      await docs[0].ref.update({ read: true });
    }
    for (const uid of ['withdrawn', 'late', 'other-plan', 'draft-only']) {
      assert.equal((await inbox(uid).get()).size, 0, uid);
    }

    await job.run({ scheduleTime });
    const { docs } = await inbox('paired').get();
    assert.equal(docs.length, 1);
    assert.equal(docs[0].data().read, true);
  } finally {
    await db.recursiveDelete(church);
    await deleteApp(app);
  }
});
