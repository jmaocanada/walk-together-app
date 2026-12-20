const { createHash } = require('node:crypto');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { churchDay } = require('./calendar.cjs');
const { activeEnrollment, pairingScope } = require('./plan-pairing.cjs');
const { inbox } = require('./inbox.cjs');

async function broadcastPlanNotice(db, organization, scope, { kind, cycleId, createdAt, pairNames }, cutoff) {
  const today = churchDay(cutoff);
  const roster = await scope.enrollments.get();
  const prefix = { 'plan-started': 'plan-start', 'cycle-started': 'cycle-start', 'first-pair-completed': 'cycle-first' }[kind];
  const hash = createHash('sha256').update(`${scope.programId}/${scope.planId}/${cycleId ?? ''}`).digest('hex');
  const noticeId = `${prefix}-${hash}`;
  const writer = db.bulkWriter();
  const writes = roster.docs.map(async (enrollment) => {
    const person = enrollment.data();
    if (!activeEnrollment(person, today) || person.joinedAt > cutoff) return;
    await writer.create(inbox(organization, enrollment.id).doc(noticeId), {
      kind, programId: scope.programId, planId: scope.planId, createdAt, read: false,
      ...(cycleId && { cycleId }),
      ...(kind === 'plan-started' && { partnerAssigned: Boolean(person.pairId) }),
      ...(pairNames?.length && { pairNames }),
    }).catch((error) => {
      if (error.code !== 6) throw error; // Firestore ALREADY_EXISTS.
    });
  });
  const flushed = writer.close();
  try { await Promise.all(writes); } finally { await flushed; }
}

function firstPairNotice(db, organization, requireAppEnvironment) {
  return onDocumentCreated({
    document: `${organization.path}/programs/{programId}/participation/{planId}/cycleMilestones/{cycleId}`,
    retry: true,
  }, async (event) => {
    requireAppEnvironment();
    const { createdAt, pairNames } = event.data?.data() ?? {};
    if (!Number.isFinite(createdAt)) return;
    const { programId, planId, cycleId } = event.params;
    const scope = pairingScope(organization.collection('programs').doc(programId), planId);
    await broadcastPlanNotice(db, organization, scope, { kind: 'first-pair-completed', cycleId, createdAt, pairNames }, createdAt);
  });
}

module.exports = { broadcastPlanNotice, firstPairNotice };
