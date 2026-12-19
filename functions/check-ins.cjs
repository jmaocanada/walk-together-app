const activities = ['write', 'recite', 'pray'];

function confirmedActivities(record) {
  if (!record?.pairId) return [];
  return activities.filter((activity) => record.done?.[activity] === true
    && (Array.isArray(record.confirmed) ? record.confirmed.includes(activity) : record.acknowledged === true));
}

function sameActivityConfirmed(first, second) {
  if (!first?.pairId || first.pairId !== second?.pairId) return false;
  const confirmed = confirmedActivities(second);
  return confirmedActivities(first).some((activity) => confirmed.includes(activity));
}

async function readRefs(reader, refs, fieldMask) {
  const distinct = [...new Map(refs.map((ref) => [ref.path, ref])).values()];
  const records = new Map();
  for (let offset = 0; offset < distinct.length; offset += 100) {
    const page = await reader.getAll(...distinct.slice(offset, offset + 100), { fieldMask });
    for (const snapshot of page) records.set(snapshot.ref.path, snapshot.data());
  }
  return records;
}

async function pairedCompletions(reader, enrollments, entries) {
  const confirmed = entries.filter(({ record }) => confirmedActivities(record).length > 0);
  const pairs = enrollments.parent.collection('pairs');
  const pairsByPath = await readRefs(reader, confirmed.map(({ record }) => pairs.doc(record.pairId)), ['members']);
  const partners = confirmed.flatMap(({ ref, record }) => {
    const uid = ref.parent.parent.id;
    const members = pairsByPath.get(pairs.doc(record.pairId).path)?.members;
    const other = members?.length === 2 && members.includes(uid) && members.find((id) => id !== uid);
    return other ? [{ ref, record, other: enrollments.doc(other).collection('checkIns').doc(ref.id) }] : [];
  });
  const records = new Map(entries.map(({ ref, record }) => [ref.path, record]));
  const missing = partners.flatMap(({ other }) => records.has(other.path) ? [] : [other]);
  for (const [path, record] of await readRefs(reader, missing, ['pairId', 'done', 'confirmed', 'acknowledged'])) records.set(path, record);
  return new Set(partners.filter(({ record, other }) => sameActivityConfirmed(record, records.get(other.path))).map(({ ref }) => ref.path));
}

module.exports = { activities, confirmedActivities, sameActivityConfirmed, pairedCompletions, readRefs };
