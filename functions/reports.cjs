const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { FieldPath } = require('firebase-admin/firestore');
const { churchDay, churchTimeZone } = require('./calendar.cjs');

const { activities, confirmedActivities, pairedCompletions } = require('./check-ins.cjs');
const pageSize = 50;

function enrollmentDates({ joinedAt, withdrawnAt }) {
  return {
    joined: Number.isFinite(joinedAt) ? churchDay(joinedAt) : null,
    withdrew: Number.isFinite(withdrawnAt) ? churchDay(withdrawnAt) : null,
  };
}

function isEligible(cycle, { joined, withdrew }) {
  return joined <= cycle.end && (!withdrew || withdrew >= cycle.start);
}

function progress(record, complete) {
  const done = activities.filter((activity) => record?.done?.[activity] === true);
  const confirmed = confirmedActivities(record);
  return { done, confirmed, complete };
}

function participantIdentity(enrollment) {
  return { code: enrollment.id.slice(-8).toUpperCase(), displayName: enrollment.displayName };
}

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

function summarizePlan(plan, enrollments, today, completed) {
  const eligibleCycles = plan.cycles.filter((cycle) => cycle.start <= today);
  const countsByCycle = new Map(eligibleCycles.map((cycle) => [cycle.id, { ...counts(), paired: 0, pending: 0, checkedIn: 0 }]));
  const currentIds = new Set();
  const pairedIds = new Set();
  const participants = [];
  for (const enrollment of enrollments) {
    const { pairId, id, records } = enrollment;
    const dates = enrollmentDates(enrollment);
    if (!dates.joined || dates.joined > today) continue;
    const { withdrew } = dates;
    const participant = { ...participantIdentity(enrollment), eligible: 0, selfCheckIns: 0, confirmations: 0, completedCycles: 0 };
    if (!withdrew || withdrew > today) {
      currentIds.add(id);
      if (pairId) pairedIds.add(id);
    }
    for (const cycle of eligibleCycles) {
      if (!isEligible(cycle, dates)) continue;
      const total = countsByCycle.get(cycle.id);
      const { done, confirmed, complete } = progress(records.get(cycle.id), completed.has(enrollment.ref.collection('checkIns').doc(cycle.id).path));
      total.eligible++;
      if (pairId) total.paired++;
      else total.pending++;
      if (done.length) total.checkedIn++;
      participant.eligible++;
      participant.selfCheckIns += done.length;
      participant.confirmations += confirmed.length;
      if (complete) {
        total.complete++;
        participant.completedCycles++;
      }
      for (const activity of done) total[activity]++;
      for (const activity of confirmed) total.confirmed[activity]++;
    }
    participants.push(participant);
  }
  const cycles = plan.cycles.map(({ id, start, end }) => ({
    id, start, end, upcoming: start > today, ...(countsByCycle.get(id) ?? { ...counts(), paired: 0, pending: 0, checkedIn: 0 }),
  }));
  return {
    currentIds, pairedIds,
    plan: { id: plan.id, title: plan.title, enrollment: enrollmentStats(currentIds, pairedIds), completion: sumCycles(cycles), cycles, participants },
  };
}

module.exports = function reportEndpoints(db, organization, requireAdmin) {
  function programRef(id) {
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(id)) throw new HttpsError('invalid-argument', 'invalid-selection');
    return organization.collection('programs').doc(id);
  }

  async function readProgram(transaction, ref) {
    const program = (await transaction.get(ref)).data();
    if (!program || !['published', 'archived'].includes(program.status)) throw new HttpsError('not-found', 'invalid-selection');
    return program;
  }

  function rosterFor(ref, planId) {
    return ref.collection('participation').doc(planId).collection('enrollments');
  }

  async function readEnrollments(transaction, people, includeRecords) {
    if (!people.length) return [];
    const members = await transaction.getAll(...people.map(({ id }) => organization.collection('members').doc(id)),
      { fieldMask: ['profile.displayName'] });
    return Promise.all(people.map(async (person, index) => {
      const checks = includeRecords ? await transaction.get(person.ref.collection('checkIns')) : null;
      return {
        ...person.data(), id: person.id, ref: person.ref,
        displayName: members[index].data()?.profile?.displayName ?? null,
        records: new Map(checks?.docs.map((doc) => [doc.id, doc.data()])),
      };
    }));
  }

  function completionPaths(transaction, roster, enrollments) {
    const entries = enrollments.flatMap(({ ref, records }) => [...records].map(([cycleId, record]) => ({
      ref: ref.collection('checkIns').doc(cycleId), record,
    })));
    return pairedCompletions(transaction, roster, entries);
  }

  return {
    completionReport: onCall(async (request) => {
      await requireAdmin(request);
      const ref = programRef(request.data?.programId);
      const today = churchDay(Date.now());
      return db.runTransaction(async (transaction) => {
        const program = await readProgram(transaction, ref);
        const current = new Set();
        const paired = new Set();
        const plans = [];
        for (const plan of program.plans) {
          const rosterRef = rosterFor(ref, plan.id);
          const roster = await transaction.get(rosterRef);
          const enrollments = [];
          for (let offset = 0; offset < roster.size; offset += pageSize) {
            enrollments.push(...await readEnrollments(transaction, roster.docs.slice(offset, offset + pageSize), plan.start <= today));
          }
          const completed = await completionPaths(transaction, rosterRef, enrollments);
          const summary = summarizePlan(plan, enrollments, today, completed);
          summary.currentIds.forEach((uid) => current.add(uid));
          summary.pairedIds.forEach((uid) => paired.add(uid));
          plans.push(summary.plan);
        }
        return { today, timeZone: churchTimeZone, enrollment: enrollmentStats(current, paired), completion: sumCycles(plans.map((item) => item.completion)), plans };
      }, { readOnly: true });
    }),
    checkInReportDetails: onCall(async (request) => {
      await requireAdmin(request);
      const { programId, planId, cursor } = request.data ?? {};
      const ref = programRef(programId);
      if (cursor !== undefined && (typeof cursor !== 'string' || !cursor || cursor.length > 128 || cursor.includes('/'))) {
        throw new HttpsError('invalid-argument', 'invalid-selection');
      }
      const today = churchDay(Date.now());
      return db.runTransaction(async (transaction) => {
        const program = await readProgram(transaction, ref);
        const plan = program.plans.find(({ id }) => id === planId);
        if (!plan) throw new HttpsError('not-found', 'invalid-selection');
        const cycles = plan.cycles.filter(({ start }) => start <= today);
        if (!cycles.length) return { rows: [], nextCursor: null };
        const roster = rosterFor(ref, plan.id);
        const query = roster.orderBy(FieldPath.documentId()).limit(pageSize + 1);
        const { docs } = await transaction.get(cursor ? query.startAfter(cursor) : query);
        const page = docs.slice(0, pageSize);
        const enrollments = await readEnrollments(transaction, page, true);
        const completed = await completionPaths(transaction, roster, enrollments);
        const rows = enrollments.flatMap((enrollment) => {
          const dates = enrollmentDates(enrollment);
          if (!dates.joined || dates.joined > today) return [];
          return cycles.flatMap((cycle, index) => isEligible(cycle, dates) ? [{
            ...participantIdentity(enrollment), cycleNumber: index + 1, start: cycle.start, end: cycle.end,
            ...progress(enrollment.records.get(cycle.id), completed.has(enrollment.ref.collection('checkIns').doc(cycle.id).path)),
          }] : []);
        });
        return { rows, nextCursor: docs.length > pageSize ? page.at(-1).id : null };
      }, { readOnly: true });
    }),
  };
};
