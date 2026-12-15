const { createHash, randomInt } = require('node:crypto');
const { FieldValue } = require('firebase-admin/firestore');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { nextCall, callView } = require('./call-scheduling.cjs');
const { churchDay, churchTimeZone } = require('./calendar.cjs');
const { activities, confirmedActivities } = require('./check-ins.cjs');

const memberCode = (uid) => uid.slice(-8).toUpperCase();

function fail(code, message) {
  throw new HttpsError(code, message);
}

function validId(value, pattern = /^[a-z0-9-]{1,80}$/) {
  if (typeof value !== 'string' || !pattern.test(value)) fail('invalid-argument', 'invalid-selection');
  return value;
}

function cycleFrom(plan, requested) {
  const cycle = plan.cycles.find((item) => item.id === requested);
  if (!cycle) fail('not-found', 'invalid-selection');
  return cycle;
}

function requirePublished(program) {
  if (program.status !== 'published') fail('failed-precondition', 'plan-read-only');
}

function planIsOpen(program, plan, today) {
  return program.status === 'published' && today <= plan.end;
}

function visiblePlans(program, today) {
  const [first, next] = program.plans.filter((plan) => planIsOpen(program, plan, today))
    .sort((a, b) => a.start.localeCompare(b.start));
  if (!first) return [];
  const cutoff = new Date(Date.parse(today) + 14 * 86_400_000).toISOString().slice(0, 10);
  return first.start <= today && next && next.start <= cutoff ? [first.id, next.id] : [first.id];
}

module.exports = function participationEndpoints(db, organization, requireAdmin, verifiedUser, memberRef) {
  async function participant(request) {
    const { uid } = verifiedUser(request);
    const member = (await memberRef(uid).get()).data();
    if (!member?.roles.includes('participant')) fail('permission-denied', 'participant-required');
    return { uid, group: member.profile.group };
  }

  function scopeFor(data) {
    const programId = validId(data?.programId);
    const planId = validId(data?.planId);
    const program = organization.collection('programs').doc(programId);
    const scope = program.collection('participation').doc(planId);
    return { program, programId, planId, scope, enrollments: scope.collection('enrollments'), pairs: scope.collection('pairs') };
  }

  async function readPlan(transaction, scope) {
    const program = (await transaction.get(scope.program)).data();
    const plan = program?.plans.find((item) => item.id === scope.planId);
    if (!plan || !['published', 'archived'].includes(program.status)) fail('not-found', 'invalid-selection');
    return { program, plan };
  }

  function inbox(uid) {
    return organization.collection('inboxes').doc(uid).collection('items');
  }

  function callPlan(scope, pairId, cycleId) {
    return scope.pairs.doc(pairId).collection('callPlans').doc(cycleId);
  }

  function notify(transaction, scope, uid, pair, kind, at) {
    transaction.create(inbox(uid).doc(`${pair.id}-${kind}`), {
      kind, programId: scope.programId, planId: scope.planId, createdAt: at, read: false,
    });
  }

  function history(scope, uid) {
    return scope.program.collection('pairingHistory').doc(uid);
  }

  function savePair(transaction, scope, pair, [first, second], group, assignedBy, at) {
    transaction.create(pair, { members: [first, second], group, assignedBy, startedAt: at });
    for (const [uid, partner] of [[first, second], [second, first]]) {
      transaction.set(scope.enrollments.doc(uid), { group, partner, pairId: pair.id }, { merge: true });
      transaction.set(history(scope, uid), { partners: FieldValue.arrayUnion(partner) }, { merge: true });
      notify(transaction, scope, uid, pair, 'paired', at);
    }
  }

  function checkInSummary(data, pairId) {
    const shared = Boolean(pairId && data?.pairId === pairId);
    return {
      done: activities.filter((item) => data?.done?.[item] === true),
      confirmed: shared ? confirmedActivities(data) : [],
      shared,
    };
  }

  return {
    participantHome: onCall(async (request) => {
      const { uid } = await participant(request);
      const today = churchDay(Date.now());
      const catalog = await organization.collection('programs').where('status', 'in', ['published', 'archived']).get();
      const programs = catalog.docs.map((doc) => doc.data()).sort((first, second) => first.start.localeCompare(second.start));
      const plans = programs.flatMap((program) => {
        const visible = visiblePlans(program, today);
        return program.plans.map((plan) => ({
          program, plan, visible: visible.includes(plan.id),
          ref: scopeFor({ programId: program.id, planId: plan.id }).enrollments.doc(uid),
        }));
      });
      const enrollments = plans.length ? await db.getAll(...plans.map(({ ref }) => ref)) : [];
      return {
        today, programs,
        plans: plans.map(({ program, plan, visible }, index) => {
          const enrollment = enrollments[index].data();
          return {
            programId: program.id, planId: plan.id, enrolled: Boolean(enrollment),
            open: planIsOpen(program, plan, today), visible,
            active: Boolean(enrollment && !(Number.isFinite(enrollment.withdrawnAt) && churchDay(enrollment.withdrawnAt) <= today)),
          };
        }),
      };
    }),
    joinPlan: onCall(async (request) => {
      const { uid, group } = await participant(request);
      const scope = scopeFor(request.data);
      const enrollment = scope.enrollments.doc(uid);
      const pair = scope.pairs.doc();
      const lock = scope.scope.collection('matching').doc(group);
      return db.runTransaction(async (transaction) => {
        const { program, plan } = await readPlan(transaction, scope);
        requirePublished(program);
        const current = (await transaction.get(enrollment)).data();
        if (current?.pairId) return { joined: true };
        if (!planIsOpen(program, plan, churchDay(Date.now()))) fail('failed-precondition', 'plan-not-open');
        if (current && current.group !== group) fail('failed-precondition', 'group-changed');

        // Serialize draws within each plan and group, including two joins into an empty queue.
        const [draw, past] = await transaction.getAll(lock, history(scope, uid));
        const candidates = await transaction.get(scope.enrollments.where('group', '==', group).where('pairId', '==', null));
        const pending = candidates.docs.filter((item) => item.id !== uid);
        const prior = new Set(past.data()?.partners ?? []);
        const fresh = pending.filter((item) => !prior.has(item.id));
        const pool = fresh.length ? fresh : pending;
        const chosen = pool.length ? pool[randomInt(pool.length)] : null;
        const now = Date.now();
        transaction.set(lock, { version: (draw.data()?.version ?? 0) + 1 });
        if (!current) transaction.create(enrollment, { group, pairId: null, partner: null, joinedAt: now });
        if (chosen) savePair(transaction, scope, pair, [uid, chosen.id], group, null, now);
        return { joined: true };
      });
    }),
    getParticipation: onCall(async (request) => {
      const { uid } = await participant(request);
      const scope = scopeFor(request.data);
      const enrollment = scope.enrollments.doc(uid);
      return db.runTransaction(async (transaction) => {
        const { program, plan } = await readPlan(transaction, scope);
        const cycle = cycleFrom(plan, request.data.cycleId);
        const [member, own] = await transaction.getAll(enrollment, enrollment.collection('checkIns').doc(cycle.id));
        const current = member.data();
        const pairId = current?.pairId;
        const partner = current?.partner;
        let partnerView = null;
        let schedule = null;
        if (partner && pairId) {
          const [profile, checkIn, proposal] = await transaction.getAll(
            memberRef(partner), scope.enrollments.doc(partner).collection('checkIns').doc(cycle.id),
            callPlan(scope, pairId, cycle.id),
          );
          const record = checkIn.data();
          partnerView = {
            displayName: profile.data()?.profile.displayName ?? null,
            checkIn: checkInSummary(record?.pairId === pairId ? record : undefined, pairId),
          };
          schedule = callView(proposal.data(), uid);
        }
        return {
          enrolled: member.exists, memberCode: memberCode(uid), archived: program.status === 'archived', pairId: pairId ?? null,
          own: own.exists ? checkInSummary(own.data(), pairId) : null,
          partner: partnerView, call: schedule, churchTimeZone,
          callSchedulingOpen: program.status === 'published' && churchDay(Date.now()) <= cycle.end,
        };
      }, { readOnly: true });
    }),
    updateCallPlan: onCall(async (request) => {
      const { uid } = await participant(request);
      const scope = scopeFor(request.data);
      const { pairId, action, startsAt, revision } = request.data;
      return db.runTransaction(async (transaction) => {
        const { program, plan } = await readPlan(transaction, scope);
        requirePublished(program);
        const cycle = cycleFrom(plan, request.data.cycleId);
        const enrollment = (await transaction.get(scope.enrollments.doc(uid))).data();
        if (!enrollment?.partner || !enrollment.pairId) fail('permission-denied', 'partner-required');
        if (enrollment.pairId !== pairId) fail('aborted', 'pairing-changed');
        const proposalRef = callPlan(scope, enrollment.pairId, cycle.id);
        const [pair, proposal] = await transaction.getAll(scope.pairs.doc(enrollment.pairId), proposalRef);
        const members = pair.data()?.members ?? [];
        if (!members.includes(uid) || !members.includes(enrollment.partner) || pair.data()?.endedAt) {
          fail('permission-denied', 'partner-required');
        }
        const previous = proposal.data();
        if ((previous?.revision ?? 0) !== revision) fail('aborted', 'call-changed');
        const now = Date.now();
        const next = nextCall(previous, action, startsAt, uid, cycle, now);
        const noticeId = createHash('sha256').update(`${enrollment.pairId}:${cycle.id}:${next.revision}`).digest('hex');
        transaction.set(proposalRef, next);
        transaction.create(inbox(enrollment.partner).doc(noticeId), {
          kind: `call-${next.status}`, programId: scope.programId, planId: scope.planId, cycleId: cycle.id, createdAt: now, read: false,
          threadId: enrollment.pairId,
        });
        return callView(next, uid);
      });
    }),
    saveCycleCheckIn: onCall(async (request) => {
      const { uid } = await participant(request);
      const scope = scopeFor(request.data);
      const enrollment = scope.enrollments.doc(uid);
      const { activity, checked, prior, pairId: expectedPair } = request.data;
      const share = activity === undefined && checked === undefined;
      if ((!share && (!activities.includes(activity) || typeof checked !== 'boolean'))
        || !Array.isArray(prior) || prior.length > activities.length || prior.some((item) => !activities.includes(item))) {
        fail('invalid-argument', 'invalid-selection');
      }
      return db.runTransaction(async (transaction) => {
        const { program, plan } = await readPlan(transaction, scope);
        requirePublished(program);
        const cycle = cycleFrom(plan, request.data.cycleId);
        const ref = enrollment.collection('checkIns').doc(cycle.id);
        const [person, record] = await transaction.getAll(enrollment, ref);
        if (!person.exists) fail('permission-denied', 'enrollment-required');
        const pairId = person.data().pairId;
        if (pairId !== expectedPair) fail('aborted', 'pairing-changed');
        if (share && !pairId) fail('permission-denied', 'partner-required');
        const previous = record.data();
        const done = Object.fromEntries(activities.map((item) => [item, previous ? previous.done[item] === true : prior.includes(item)]));
        if (!share) done[activity] = checked;
        const updatedAt = Date.now();
        const samePair = previous?.pairId === pairId;
        const confirmed = samePair ? confirmedActivities(previous).filter((item) => done[item]) : [];
        const next = { done, pairId, confirmed, updatedAt };
        transaction.set(ref, next);
        const newlyShared = activities.some((item) => done[item] && (!samePair || previous?.done?.[item] !== true));
        const partner = person.data().partner;
        if (pairId && partner && newlyShared) {
          const noticeId = createHash('sha256').update(JSON.stringify(['check-in', scope.programId, scope.planId, pairId, cycle.id, uid])).digest('hex');
          transaction.set(inbox(partner).doc(noticeId), {
            kind: 'partner-check-in', programId: scope.programId, planId: scope.planId,
            cycleId: cycle.id, threadId: pairId, createdAt: updatedAt, read: false,
          });
        }
        return checkInSummary(next, pairId);
      });
    }),
    acknowledgeCycle: onCall(async (request) => {
      const { uid } = await participant(request);
      const scope = scopeFor(request.data);
      const { activity } = request.data;
      if (!activities.includes(activity)) fail('invalid-argument', 'invalid-selection');
      const enrollment = scope.enrollments.doc(uid);
      return db.runTransaction(async (transaction) => {
        const { program, plan } = await readPlan(transaction, scope);
        requirePublished(program);
        const cycle = cycleFrom(plan, request.data.cycleId);
        const current = (await transaction.get(enrollment)).data();
        if (!current?.pairId || !current.partner) fail('permission-denied', 'partner-required');
        if (current.pairId !== request.data.pairId) fail('aborted', 'pairing-changed');
        const ref = scope.enrollments.doc(current.partner).collection('checkIns').doc(cycle.id);
        const record = (await transaction.get(ref)).data();
        if (record?.pairId !== current.pairId || record.done?.[activity] !== true) {
          fail('failed-precondition', 'check-in-unavailable');
        }
        const confirmed = confirmedActivities(record);
        if (!confirmed.includes(activity)) transaction.update(ref, { confirmed: [...confirmed, activity], acknowledged: FieldValue.delete() });
        return { acknowledged: true };
      });
    }),
    pairingRoster: onCall(async (request) => {
      await requireAdmin(request);
      const scope = scopeFor(request.data);
      return db.runTransaction(async (transaction) => {
        await readPlan(transaction, scope);
        const roster = await transaction.get(scope.enrollments);
        if (roster.empty) return [];
        const profiles = await transaction.getAll(...roster.docs.map((person) => memberRef(person.id)));
        const names = new Map(profiles.map((profile) => [profile.id, profile.data()?.profile?.displayName ?? null]));
        return roster.docs.map((person) => {
          const { group, pairId, partner } = person.data();
          return { id: person.id, code: memberCode(person.id), displayName: names.get(person.id), group, pairId, partnerId: partner ?? null };
        }).sort((a, b) => a.code.localeCompare(b.code));
      }, { readOnly: true });
    }),
    reassignPair: onCall(async (request) => {
      const admin = await requireAdmin(request);
      const scope = scopeFor(request.data);
      const first = validId(request.data.first, /^[A-Za-z0-9_-]{1,128}$/);
      const second = validId(request.data.second, /^[A-Za-z0-9_-]{1,128}$/);
      if (first === second) fail('invalid-argument', 'same-participant');
      const pair = scope.pairs.doc();
      return db.runTransaction(async (transaction) => {
        const { program } = await readPlan(transaction, scope);
        requirePublished(program);
        const [a, b] = (await transaction.getAll(scope.enrollments.doc(first), scope.enrollments.doc(second))).map((item) => item.data());
        if (!a || !b || a.group !== b.group) fail('invalid-argument', 'same-group-required');
        if (a.pairId && a.pairId === b.pairId) return { assigned: true };
        if (a.pairId !== request.data.firstPair || b.pairId !== request.data.secondPair) fail('aborted', 'pairing-changed');
        const lock = scope.scope.collection('matching').doc(a.group);
        const draw = (await transaction.get(lock)).data();
        const now = Date.now();
        transaction.set(lock, { version: (draw?.version ?? 0) + 1 });
        for (const former of [a, b]) {
          if (!former.pairId || !former.partner) continue;
          const formerPair = scope.pairs.doc(former.pairId);
          transaction.update(formerPair, { endedAt: now, endedBy: admin });
          transaction.update(scope.enrollments.doc(former.partner), { pairId: null, partner: null });
          notify(transaction, scope, former.partner, formerPair, 'pending', now);
        }
        savePair(transaction, scope, pair, [first, second], a.group, admin, now);
        return { assigned: true };
      });
    }),
    pairInbox: onCall(async (request) => {
      const { uid } = await participant(request);
      const results = await inbox(uid).orderBy('createdAt', 'desc').limit(50).get();
      return results.docs.map((item) => ({ ...item.data(), id: item.id }));
    }),
    readPairNotice: onCall(async (request) => {
      const { uid } = await participant(request);
      const notice = inbox(uid).doc(validId(request.data?.id, /^[A-Za-z0-9-]{1,80}$/));
      await db.runTransaction(async (transaction) => {
        if ((await transaction.get(notice)).exists) transaction.update(notice, { read: true });
      });
      return { read: true };
    }),
  };
};
