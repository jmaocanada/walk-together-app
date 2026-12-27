const { createHash } = require('node:crypto');
const { FieldValue } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { info, warn } = require('firebase-functions/logger');
const { churchDay } = require('./calendar.cjs');
const { activeEnrollment } = require('./plan-pairing.cjs');
const { recentInbox } = require('./inbox.cjs');

const subjects = {
  'partner-check-in': { en: 'Check-in update', 'zh-CN': '打卡更新' },
  'partner-message': { en: 'New private message', 'zh-CN': '新的私聊消息' },
  paired: { en: 'Your prayer partner', 'zh-CN': '你的祷伴' },
  'call-proposed': { en: 'Call time proposed', 'zh-CN': '有新的通话时间提议' },
  'cycle-started': { en: 'A new cycle has started', 'zh-CN': '新打卡周期已开始' },
  'plan-started': { en: 'Your plan has started', 'zh-CN': '你的计划已开始' },
  'first-pair-completed': { en: 'The first pair has completed this cycle', 'zh-CN': '第一对祷伴已完成本周期' },
};
const bodies = { en: 'Open Walk Together to see the update.', 'zh-CN': '打开「在主里同行」查看更新。' };
const planStartBodies = {
  paired: { en: 'Your prayer partner is ready. Open Walk Together to get started.', 'zh-CN': '你的祷伴已安排。请打开「在主里同行」开始。' },
  pending: { en: 'You can start checking in while you wait for a prayer partner.', 'zh-CN': '等待安排祷伴时，你可以先完成自己的打卡。' },
};
const planNotices = new Set(['cycle-started', 'plan-started', 'first-pair-completed']);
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
      const planNotice = planNotices.has(notice?.kind);
      if (!notice || notice.read || notice.deleted || (!planNotice && !notice.threadId) || !Object.hasOwn(subjects, notice.kind)
        || previous?.createdAt === notice.createdAt || notice.createdAt < Date.now() - lifetimeSeconds * 1000) return;
      const { uid, noticeId } = event.params;
      const enrollment = await organization.collection('programs').doc(notice.programId)
        .collection('participation').doc(notice.planId).collection('enrollments').doc(uid).get();
      if (planNotice) {
        if (!activeEnrollment(enrollment.data(), churchDay(Date.now()))) return;
      } else if (enrollment.data()?.pairId !== notice.threadId) return;

      const targets = await devices.where('uid', '==', uid).limit(20).get();
      const unread = targets.empty ? null : await recentInbox(organization, uid, true)
        .then((items) => items.filter((item) => item.get('kind') !== 'partner-upload' && !item.get('read')).length)
        .catch((error) => {
          warn('Push badge count unavailable', { code: error.code ?? 'unknown' });
          return null;
        });
      const results = await Promise.all(targets.docs.map(async (target) => {
        const { token, locale } = target.data();
        const body = notice.kind === 'paired' && notice.partnerName
          ? (locale === 'en' ? `Your prayer partner is ${notice.partnerName}.` : `你的祷伴是${notice.partnerName}。`)
          : notice.kind === 'plan-started' ? planStartBodies[notice.partnerAssigned ? 'paired' : 'pending'][locale] : bodies[locale];
        try {
          await getMessaging().send({
            token,
            data: {
              app: 'walk-together', title: subjects[notice.kind][locale], body,
              tag: `walk-together-${noticeId}`,
              ...(unread !== null && { unread: String(unread) }),
            },
            webpush: { headers: { TTL: String(lifetimeSeconds) } },
          });
          return 'accepted';
        } catch (error) {
          if (invalidTokens.has(error.code)) {
            await target.ref.delete({ lastUpdateTime: target.updateTime }).catch(() => {});
            return 'invalid';
          }
          warn('Push delivery failed', { code: error.code ?? 'unknown' });
          return 'failed';
        }
      }));
      if (planNotice) {
        // Record what FCM accepted without logging recipients, device tokens, or notice content.
        const totals = { accepted: 0, invalid: 0, failed: 0 };
        for (const result of results) totals[result]++;
        info('Plan push submission', { kind: notice.kind, noticeId, registrations: targets.size, ...totals });
      }
    }) }),
  };
};
