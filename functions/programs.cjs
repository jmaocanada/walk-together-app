const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { books, validReference } = require('./scripture.mjs');
const { ephesiansDraft, refreshLegacyEphesiansDates } = require('./ephesians.cjs');

function invalid(message) {
  throw new HttpsError('invalid-argument', message);
}

function id(value) {
  if (typeof value !== 'string' || !/^[a-z0-9-]{1,80}$/.test(value)) invalid('invalid-program');
  return value;
}

function readTitle(value) {
  const title = {};
  for (const locale of ['en', 'zh-CN']) {
    if (typeof value?.[locale] !== 'string' || !value[locale].trim() || value[locale].length > 120) invalid('missing-title');
    title[locale] = value[locale].trim();
  }
  return title;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^(19|20|21)\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function readDates(value, parent) {
  const { start, end } = value ?? {};
  if (!validDate(start) || !validDate(end) || start > end || (parent && (start < parent.start || end > parent.end))) invalid('invalid-dates');
  return { start, end };
}

function readProgram(data) {
  const window = readDates(data);
  const title = readTitle(data.title);
  if (!Array.isArray(data.plans) || data.plans.length > 12) invalid('invalid-program');
  const planIds = new Set();
  const cycleIds = new Set();
  const plans = data.plans.map((plan) => {
    const dates = readDates(plan, window);
    const planId = id(plan.id);
    if (planIds.has(planId) || !['daily', 'weekly', 'biweekly'].includes(plan.cadence)
      || typeof plan.defaultBook !== 'string' || !Object.hasOwn(books, plan.defaultBook)
      || !Array.isArray(plan.cycles) || plan.cycles.length > 366) invalid('invalid-program');
    planIds.add(planId);
    let previousEnd = '';
    const cycles = plan.cycles.map((cycle) => {
      const cycleDates = readDates(cycle, dates);
      const cycleId = id(cycle.id);
      if (cycleIds.has(cycleId) || cycleDates.start <= previousEnd) invalid('overlapping-cycles');
      cycleIds.add(cycleId);
      previousEnd = cycleDates.end;
      if (!Array.isArray(cycle.references) || cycle.references.length > 20 || !cycle.references.every(validReference)) invalid('invalid-reference');
      return { id: cycleId, ...cycleDates, references: cycle.references.map(({ book, passage }) => ({ book, passage })) };
    });
    return { id: planId, title: readTitle(plan.title), ...dates, cadence: plan.cadence, defaultBook: plan.defaultBook, cycles };
  });
  const program = { id: id(data.id), title, ...window, plans };
  if (Buffer.byteLength(JSON.stringify(program), 'utf8') > 400_000) invalid('invalid-program');
  return program;
}

function requireComplete(program) {
  if (!program.plans.length || program.plans.some((plan) => !plan.cycles.length || plan.cycles.some((cycle) => !cycle.references.length))) {
    invalid('missing-assignments');
  }
}

module.exports = function programEndpoints(db, organization, requireAdmin, verifiedUser, memberRef) {
  const programs = organization.collection('programs');

  return {
    listPrograms: onCall(async (request) => {
      const { uid } = verifiedUser(request);
      const roles = (await memberRef(uid).get()).data()?.roles ?? [];
      if (!roles.includes('participant') && !roles.includes('admin')) throw new HttpsError('permission-denied', 'membership-required');
      if (request.data?.admin === true && !roles.includes('admin')) throw new HttpsError('permission-denied', 'admin-required');
      const query = request.data?.admin === true ? programs : programs.where('status', 'in', ['published', 'archived']);
      const snapshot = await query.get();
      return snapshot.docs.map((document) => document.data()).sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
    }),
    importEphesians: onCall(async (request) => {
      await requireAdmin(request);
      const ref = programs.doc(ephesiansDraft.id);
      return db.runTransaction(async (transaction) => {
        const current = (await transaction.get(ref)).data();
        if (current) {
          const dates = refreshLegacyEphesiansDates(current);
          if (!dates) return current;
          const update = { ...dates, revision: current.revision + 1 };
          transaction.update(ref, update);
          return { ...current, ...update };
        }
        const stored = { ...readProgram(ephesiansDraft), status: 'draft', revision: 1 };
        transaction.create(ref, stored);
        return stored;
      });
    }),
    saveProgram: onCall(async (request) => {
      await requireAdmin(request);
      const data = request.data;
      const program = readProgram(data);
      const ref = programs.doc(program.id);
      const publish = data.publish === true;
      if (publish) requireComplete(program);
      return db.runTransaction(async (transaction) => {
        const current = (await transaction.get(ref)).data();
        if (current && current.status !== 'draft') throw new HttpsError('failed-precondition', 'program-locked');
        if ((current?.revision ?? 0) !== data.revision) throw new HttpsError('aborted', 'revision-conflict');
        const stored = {
          ...program, status: publish ? 'published' : 'draft', revision: data.revision + 1,
          ...(publish && { publishedAt: Date.now() }),
        };
        transaction.set(ref, stored);
        return stored;
      });
    }),
    archiveProgram: onCall(async (request) => {
      await requireAdmin(request);
      const ref = programs.doc(id(request.data?.id));
      return db.runTransaction(async (transaction) => {
        const current = (await transaction.get(ref)).data();
        if (current?.status !== 'published') throw new HttpsError('failed-precondition', 'program-locked');
        const stored = { ...current, status: 'archived', archivedAt: Date.now(), revision: current.revision + 1 };
        transaction.set(ref, stored);
        return stored;
      });
    }),
  };
};
