const { createHash } = require('node:crypto');
const { FieldValue } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { warn } = require('firebase-functions/logger');
const { churchDay } = require('./calendar.cjs');

const subjects = {
  'partner-check-in': { en: 'Check-in update', 'zh-CN': '打卡更新' },
  'partner-message': { en: 'New private message', 'zh-CN': '新的私聊消息' },
  'call-proposed': { en: 'Call time proposed', 'zh-CN': '有新的通话时间提议' },
  'cycle-started': { en: 'A new cycle has started', 'zh-CN': '新打卡周期已开始' },
};
const bodies = { en: 'Open Walk Together to see the update.', 'zh-CN': '打开「在主里同行」查看更新。' };
const invalidTokens = new Set(['messaging/invalid-registration-token', 'messaging/registration-token-not-registered']);
const lifetimeSeconds = 900;

module.exports = function pushEndpoints(db, organization, verifiedUser, memberRef, enabled) {
  const devices = organization.collection('pushDevices');

  return {
    registerPushDevice: onCall(async (request) => {
      const { uid } = verifiedUser(request);
      if (!enabled) throw new HttpsError('failed-precondition', 'push-unavailable');
      const { token, locale } = request.data ?? {};
      if (typeof token !== 'string' || !/^\S{20,4096}$/.test(token) || !Object.hasOwn(bodies, locale)) {
        throw new HttpsError('invalid-argument', 'invalid-device');
      }
      const id = createHash('sha256').update(token).digest('hex');
      await db.runTransaction(async (transaction) => {
        const profile = (await transaction.get(memberRef(uid))).data();
        if (!profile?.roles?.includes('participant')) throw new HttpsError('permission-denied', 'participant-required');
        transaction.set(devices.doc(id), { uid, token, locale, updatedAt: FieldValue.serverTimestamp() });
      });
      return { id };
    }),

    unregisterPushDevice: onCall(async (request) => {
      const { uid } = verifiedUser(request);
      const id = request.data?.id;
      if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) {
        throw new HttpsError('invalid-argument', 'invalid-device');
      }
      const ref = devices.doc(id);
      await db.runTransaction(async (transaction) => {
        if ((await transaction.get(ref)).data()?.uid === uid) transaction.delete(ref);
      });
      return { removed: true };
    }),

    ...(enabled && { pushPartnerUpdate: onDocumentWritten(`${organization.path}/inboxes/{uid}/items/{noticeId}`, async (event) => {
      const notice = event.data?.after.data();
      const previous = event.data?.before.data();
      const cycleStarted = notice?.kind === 'cycle-started';
      if (!notice || notice.read || (!cycleStarted && !notice.threadId) || !Object.hasOwn(subjects, notice.kind)
        || previous?.createdAt === notice.createdAt || notice.createdAt < Date.now() - lifetimeSeconds * 1000) return;
      const { uid, noticeId } = event.params;
      const enrollment = await organization.collection('programs').doc(notice.programId)
        .collection('participation').doc(notice.planId).collection('enrollments').doc(uid).get();
      if (cycleStarted) {
        const withdrawnAt = enrollment.data()?.withdrawnAt;
        if (!enrollment.exists || (Number.isFinite(withdrawnAt) && churchDay(withdrawnAt) <= churchDay(Date.now()))) return;
      } else if (enrollment.data()?.pairId !== notice.threadId) return;

      const targets = await devices.where('uid', '==', uid).limit(20).get();
      await Promise.all(targets.docs.map(async (target) => {
        const { token, locale } = target.data();
        try {
          await getMessaging().send({
            token,
            data: {
              app: 'walk-together', title: subjects[notice.kind][locale], body: bodies[locale],
              tag: `walk-together-${noticeId}`,
            },
            webpush: { headers: { TTL: String(lifetimeSeconds) } },
          });
        } catch (error) {
          if (invalidTokens.has(error.code)) {
            await target.ref.delete({ lastUpdateTime: target.updateTime }).catch(() => {});
          } else {
            warn('Push delivery failed', { code: error.code ?? 'unknown' });
          }
        }
      }));
    }) }),
  };
};
