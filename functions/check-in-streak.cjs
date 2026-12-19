const { churchDay } = require('./calendar.cjs');
const { activities, confirmedActivities } = require('./check-ins.cjs');

async function checkInStreak(db, plans, enrollments, today) {
  const seasons = new Map();
  for (const [index, { program, plan, ref }] of plans.entries()) {
    const enrollment = enrollments[index].data();
    const joined = Number.isFinite(enrollment?.joinedAt) ? churchDay(enrollment.joinedAt) : null;
    const withdrew = Number.isFinite(enrollment?.withdrawnAt) ? churchDay(enrollment.withdrawnAt) : null;
    const cycles = seasons.get(program.id) ?? [];
    for (const cycle of plan.cycles) {
      if (cycle.start > today) continue;
      const eligible = joined && joined <= today && joined <= cycle.end && (!withdrew || withdrew >= cycle.start);
      cycles.push({ ...cycle, ref: eligible ? ref.collection('checkIns').doc(cycle.id) : null });
    }
    seasons.set(program.id, cycles);
  }
  const relevant = [...seasons.values()].map((cycles) => {
    cycles.sort((a, b) => b.start.localeCompare(a.start));
    return { cycles, latest: cycles.find((cycle) => cycle.ref)?.start };
  }).filter(({ latest }) => latest).sort((a, b) => b.latest.localeCompare(a.latest))[0];
  if (!relevant) return 0;

  let streak = 0;
  const cycles = relevant.cycles;
  for (let start = 0; start < cycles.length; start += 8) {
    const batch = cycles.slice(start, start + 8);
    const refs = batch.flatMap((cycle) => cycle.ref ? [cycle.ref] : []);
    const records = refs.length ? await db.getAll(...refs) : [];
    const byPath = new Map(records.map((record) => [record.ref.path, record.data()]));
    for (const cycle of batch) {
      const complete = cycle.ref && confirmedActivities(byPath.get(cycle.ref.path)).length === activities.length;
      if (complete) streak++;
      else if (cycle.end < today) return streak;
    }
  }
  return streak;
}

module.exports = { checkInStreak };
