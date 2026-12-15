const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { churchDay, churchTimeZone } = require('./calendar.cjs');

const { activities, confirmedActivities } = require('./check-ins.cjs');

function counts() {
  return { eligible: 0, complete: 0, write: 0, recite: 0, pray: 0, confirmed: { write: 0, recite: 0, pray: 0 } };
}

function sumCycles(cycles) {
  const total = counts();
  for (const cycle of cycles) {
    total.eligible += cycle.eligible;
    total.complete += cycle.complete;
    for (const activity of activities) {
      total[activity] += cycle[activity];
      total.confirmed[activity] += cycle.confirmed[activity];
    }
  }
  return total;
}

function enrollmentStats(ids, pairedIds) {
  return { enrolled: ids.size, paired: pairedIds.size, pending: ids.size - pairedIds.size };
}

function summarizePlan(plan, enrollments, today) {
  const eligibleCycles = plan.cycles.filter((cycle) => cycle.start <= today);
  const countsByCycle = new Map(eligibleCycles.map((cycle) => [cycle.id, { ...counts(), paired: 0, pending: 0 }]));
  const currentIds = new Set();
  const pairedIds = new Set();
  for (const enrollment of enrollments) {
    const { joinedAt, withdrawnAt, pairId, id, records } = enrollment;
    if (!Number.isFinite(joinedAt)) continue;
    const joined = churchDay(joinedAt);
    const withdrew = Number.isFinite(withdrawnAt) ? churchDay(withdrawnAt) : null;
    if (joined > today) continue;
    if (!withdrew || withdrew > today) {
      currentIds.add(id);
      if (pairId) pairedIds.add(id);
    }
    for (const cycle of eligibleCycles) {
      if (joined > cycle.end || (withdrew && withdrew < cycle.start)) continue;
      const total = countsByCycle.get(cycle.id);
      total.eligible++;
      if (pairId) total.paired++;
      else total.pending++;
      const record = records.get(cycle.id);
      const confirmed = confirmedActivities(record);
      if (confirmed.length === activities.length) total.complete++;
      for (const activity of activities) {
        if (record?.done?.[activity] === true) total[activity]++;
        if (confirmed.includes(activity)) total.confirmed[activity]++;
      }
    }
  }
  const cycles = plan.cycles.map(({ id, start, end }) => ({
    id, start, end, upcoming: start > today, ...(countsByCycle.get(id) ?? { ...counts(), paired: 0, pending: 0 }),
  }));
  return {
    currentIds, pairedIds,
    plan: { id: plan.id, title: plan.title, enrollment: enrollmentStats(currentIds, pairedIds), completion: sumCycles(cycles), cycles },
  };
}

module.exports = function reportEndpoints(db, organization, requireAdmin) {
  return {
    completionReport: onCall(async (request) => {
      await requireAdmin(request);
      const id = request.data?.programId;
      if (typeof id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(id)) {
        throw new HttpsError('invalid-argument', 'invalid-selection');
      }
      const ref = organization.collection('programs').doc(id);
      const today = churchDay(Date.now());
      return db.runTransaction(async (transaction) => {
        const program = (await transaction.get(ref)).data();
        if (!program || !['published', 'archived'].includes(program.status)) {
          throw new HttpsError('not-found', 'invalid-selection');
        }
        const current = new Set();
        const paired = new Set();
        const plans = [];
        for (const plan of program.plans) {
          const roster = await transaction.get(ref.collection('participation').doc(plan.id).collection('enrollments'));
          const enrollments = [];
          for (const person of roster.docs) {
            const checks = plan.start <= today ? await transaction.get(person.ref.collection('checkIns')) : null;
            enrollments.push({ ...person.data(), id: person.id, records: new Map(checks?.docs.map((doc) => [doc.id, doc.data()])) });
          }
          const summary = summarizePlan(plan, enrollments, today);
          summary.currentIds.forEach((uid) => current.add(uid));
          summary.pairedIds.forEach((uid) => paired.add(uid));
          plans.push(summary.plan);
        }
        return { today, timeZone: churchTimeZone, enrollment: enrollmentStats(current, paired), completion: sumCycles(plans.map((item) => item.completion)), plans };
      }, { readOnly: true });
    }),
  };
};
