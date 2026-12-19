const { randomInt } = require('node:crypto');
const { FieldValue } = require('firebase-admin/firestore');
const { churchDay, churchTimeZone } = require('./calendar.cjs');

const churchHour = new Intl.DateTimeFormat('en-GB', { timeZone: churchTimeZone, hour: 'numeric', hourCycle: 'h23' });

async function pairingOpen(transaction, scope, program, plan, now) {
  const today = churchDay(now);
  if (plan.start !== today) return plan.start < today;
  // A plan published after its launch window can accept and match same-day joins.
  if (Number.isFinite(program.publishedAt) && churchDay(program.publishedAt) === today
    && Number(churchHour.format(program.publishedAt)) >= 4) return true;
  return Number.isFinite((await transaction.get(scope.scope)).get('launchAnnouncedAt'));
}

function activeEnrollment(enrollment, today) {
  return Boolean(enrollment && (!Number.isFinite(enrollment.withdrawnAt) || churchDay(enrollment.withdrawnAt) > today));
}

function pairingScope(program, planId) {
  const scope = program.collection('participation').doc(planId);
  return { program, programId: program.id, planId, scope, enrollments: scope.collection('enrollments'), pairs: scope.collection('pairs') };
}

const history = (scope, uid) => scope.program.collection('pairingHistory').doc(uid);
const inbox = (organization, uid) => organization.collection('inboxes').doc(uid).collection('items');
const pairingLock = (scope, group) => scope.scope.collection('matching').doc(group);

function notifyPairing(transaction, organization, scope, uid, pair, kind, at) {
  transaction.create(inbox(organization, uid).doc(`${pair.id}-${kind}`), {
    kind, programId: scope.programId, planId: scope.planId, createdAt: at, read: false,
  });
}

function savePair(transaction, organization, scope, pair, [first, second], group, assignedBy, at, notify) {
  transaction.create(pair, { members: [first, second], group, assignedBy, startedAt: at });
  for (const [uid, partner] of [[first, second], [second, first]]) {
    transaction.set(scope.enrollments.doc(uid), { group, partner, pairId: pair.id }, { merge: true });
    transaction.set(history(scope, uid), { partners: FieldValue.arrayUnion(partner) }, { merge: true });
    if (notify) notifyPairing(transaction, organization, scope, uid, pair, 'paired', at);
  }
}

async function drawPartner(transaction, scope, uid, group, today, cutoff = Infinity) {
  const lock = pairingLock(scope, group);
  const [draw, past] = await transaction.getAll(lock, history(scope, uid));
  const candidates = await transaction.get(scope.enrollments.where('group', '==', group).where('pairId', '==', null));
  const pending = candidates.docs.filter((item) => {
    const enrollment = item.data();
    return item.id !== uid && activeEnrollment(enrollment, today) && !(enrollment.joinedAt > cutoff);
  });
  const prior = new Set(past.data()?.partners ?? []);
  const fresh = pending.filter((item) => !prior.has(item.id));
  const pool = fresh.length ? fresh : pending;
  transaction.set(lock, { version: (draw.data()?.version ?? 0) + 1 });
  return pool.length ? pool[randomInt(pool.length)].id : null;
}

async function pairAtLaunch(db, organization, scope, today, scheduledAt) {
  const waiting = await scope.enrollments.where('pairId', '==', null).get();
  for (const candidate of waiting.docs) {
    await db.runTransaction(async (transaction) => {
      const program = (await transaction.get(scope.program)).data();
      if (program?.status !== 'published') return;
      const current = (await transaction.get(candidate.ref)).data();
      if (!activeEnrollment(current, today) || current.pairId || current.joinedAt > scheduledAt) return;
      const partner = await drawPartner(transaction, scope, candidate.id, current.group, today, scheduledAt);
      if (partner) savePair(transaction, organization, scope, scope.pairs.doc(), [candidate.id, partner], current.group, null, Date.now(), false);
    });
  }
}

module.exports = { activeEnrollment, pairingOpen, pairingScope, pairingLock, inbox, notifyPairing, savePair, drawPartner, pairAtLaunch };
