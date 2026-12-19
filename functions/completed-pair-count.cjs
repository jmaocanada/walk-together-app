const { pairedCompletions, readRefs } = require('./check-ins.cjs');

const recentCounts = new Map();
const cacheMs = 10_000;

async function countPairs(transaction, scope, cycleId) {
  const roster = await transaction.get(scope.enrollments.select());
  const refs = roster.docs.map((person) => person.ref.collection('checkIns').doc(cycleId));
  const records = await readRefs(transaction, refs, ['pairId', 'done', 'confirmed', 'acknowledged']);
  const entries = refs.map((ref) => ({ ref, record: records.get(ref.path) }));
  const completed = await pairedCompletions(transaction, scope.enrollments, entries);
  return new Set(entries.filter(({ ref }) => completed.has(ref.path)).map(({ record }) => record.pairId)).size;
}

function completedPairCount(db, scope, cycleId, today) {
  const key = `${scope.scope.path}/${cycleId}/${today}`;
  const now = Date.now();
  const previous = recentCounts.get(key);
  if (previous && previous.expires > now) return previous.count;
  recentCounts.delete(key);
  if (recentCounts.size >= 128) recentCounts.delete(recentCounts.keys().next().value);
  const count = db.runTransaction((transaction) => countPairs(transaction, scope, cycleId), { readOnly: true }).catch((error) => {
    if (recentCounts.get(key)?.count === count) recentCounts.delete(key);
    throw error;
  });
  recentCounts.set(key, { count, expires: now + cacheMs });
  return count;
}

module.exports = { countPairs, completedPairCount };
