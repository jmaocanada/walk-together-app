const { HttpsError } = require('firebase-functions/v2/https');
const { churchDay } = require('./calendar.cjs');

function nextCall(previous, action, requestedStart, uid, cycle, now) {
  const revision = (previous?.revision ?? 0) + 1;
  if (action === 'propose') {
    if (!Number.isSafeInteger(requestedStart) || requestedStart <= now
      || requestedStart < Date.parse(cycle.start) - 86_400_000
      || requestedStart > Date.parse(cycle.end) + 172_800_000) {
      throw new HttpsError('invalid-argument', 'call-outside-cycle');
    }
    const date = churchDay(requestedStart);
    if (date < cycle.start || date > cycle.end) throw new HttpsError('invalid-argument', 'call-outside-cycle');
    return { startsAt: requestedStart, proposedBy: uid, status: 'proposed', revision };
  }

  if (!previous) throw new HttpsError('failed-precondition', 'call-unavailable');
  if (action === 'accept' || action === 'decline') {
    if (previous.proposedBy === uid) throw new HttpsError('permission-denied', 'partner-must-respond');
    if (previous.status !== 'proposed' || previous.startsAt <= now) throw new HttpsError('failed-precondition', 'call-unavailable');
    return { ...previous, revision, status: action === 'accept' ? 'accepted' : 'declined' };
  }
  if (action === 'cancel') {
    if (previous.status === 'proposed' && previous.proposedBy !== uid) throw new HttpsError('permission-denied', 'partner-must-respond');
    if (!['proposed', 'accepted'].includes(previous.status) || previous.startsAt <= now) {
      throw new HttpsError('failed-precondition', 'call-unavailable');
    }
    return { ...previous, revision, status: 'canceled' };
  }
  throw new HttpsError('invalid-argument', 'invalid-selection');
}

function callView(record, uid) {
  if (!record) return null;
  return { startsAt: record.startsAt, revision: record.revision, status: record.status, proposedByYou: record.proposedBy === uid };
}

module.exports = { nextCall, callView };
