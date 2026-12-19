const { onSchedule } = require('firebase-functions/v2/scheduler');
const { churchDay, churchTimeZone } = require('./calendar.cjs');
const { pairingScope, pairAtLaunch } = require('./plan-pairing.cjs');
const { broadcastPlanNotice } = require('./plan-notices.cjs');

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
        const starting = plan.start === today;
        const cycle = plan.cycles.find(({ start }) => start === today);
        if (!starting && !cycle) continue;
        const scope = pairingScope(program.ref, plan.id);
        if (starting) {
          const launch = (await scope.scope.get()).data();
          if (launch?.launchAnnouncedAt) continue;
          if (!launch?.launchMatchedAt) {
            await pairAtLaunch(db, organization, scope, today, scheduledAt);
            await scope.scope.set({ launchMatchedAt: scheduledAt }, { merge: true });
          }
        }
        await broadcastPlanNotice(db, organization, scope, {
          kind: starting ? 'plan-started' : 'cycle-started', cycleId: cycle?.id, createdAt: Date.now(),
        }, scheduledAt);
        if (starting) await scope.scope.set({ launchAnnouncedAt: scheduledAt }, { merge: true });
      }
    }
  });
};
