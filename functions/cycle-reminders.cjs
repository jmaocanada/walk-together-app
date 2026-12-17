const { createHash } = require('node:crypto');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { churchDay, churchTimeZone } = require('./calendar.cjs');

module.exports = function cycleReminders(db, organization, requireAppEnvironment) {
  return onSchedule({
    schedule: '0 4 * * *', timeZone: churchTimeZone, maxInstances: 1,
    retryCount: 3, maxRetrySeconds: 3600,
  }, async ({ scheduleTime }) => {
    requireAppEnvironment();
    const scheduledAt = Date.parse(scheduleTime);
    const today = churchDay(scheduledAt);
    const programs = await organization.collection('programs').where('status', '==', 'published').get();
    for (const program of programs.docs) {
      for (const plan of program.data().plans) {
        const cycle = plan.cycles.find(({ start }) => start === today);
        if (!cycle) continue;
        const enrollments = await program.ref.collection('participation').doc(plan.id).collection('enrollments').get();
        if (enrollments.empty) continue;
        const hash = createHash('sha256').update(`${program.id}/${plan.id}/${cycle.id}`).digest('hex');
        const noticeId = `cycle-start-${hash}`;
        const notice = {
          kind: 'cycle-started', programId: program.id, planId: plan.id, cycleId: cycle.id,
          createdAt: Date.now(), read: false,
        };
        const writer = db.bulkWriter();
        const writes = enrollments.docs.map(async (enrollment) => {
          const { joinedAt, withdrawnAt } = enrollment.data();
          if (joinedAt > scheduledAt || (Number.isFinite(withdrawnAt) && churchDay(withdrawnAt) <= today)) return;
          const ref = organization.collection('inboxes').doc(enrollment.id).collection('items').doc(noticeId);
          // Create only so scheduler retries preserve the original notice and its read status.
          await writer.create(ref, notice).catch((error) => {
            if (error.code !== 6) throw error; // Firestore ALREADY_EXISTS.
          });
        });
        const flushed = writer.close();
        try {
          await Promise.all(writes);
        } finally {
          await flushed;
        }
      }
    }
  });
};
