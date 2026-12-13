const { HttpsError, onCall } = require('firebase-functions/v2/https');

// Fictional interface samples only. Connect an approved edition at this adapter boundary.
const fixtureEditions = {
  'preview-en': {
    attribution: 'Walk Together preview. This sample is not a Bible translation.',
    passages: {
      'EPH:1:3': 'Sample text for a single assigned verse.',
      'EPH:2:4-5': 'Sample text for an assignment that spans two verses.',
    },
  },
  'preview-zh': {
    attribution: '在主里同行预览。此示例并非圣经译文。',
    passages: {
      'EPH:1:3': '这是一节经文安排的示例文字。',
      'EPH:2:4-5': '这是跨两节经文安排的示例文字。',
    },
  },
};

async function fixturePassage(edition, { book, passage }) {
  return fixtureEditions[edition].passages[`${book}:${passage}`] ?? null;
}

async function lookupPassages(edition, references, readPassage = fixturePassage) {
  return {
    attribution: fixtureEditions[edition].attribution,
    passages: await Promise.all(references.map(async (reference) => {
      try {
        return { ...reference, text: await readPassage(edition, reference) };
      } catch {
        return { ...reference, text: null };
      }
    })),
  };
}

module.exports = function scriptureEndpoints(organization, verifiedUser, memberRef) {
  return {
    cycleScripture: onCall(async (request) => {
      const { uid } = verifiedUser(request);
      const { programId, planId, cycleId, edition } = request.data ?? {};
      if (![programId, planId, cycleId].every((id) => typeof id === 'string' && /^[a-z0-9-]{1,80}$/.test(id))
        || typeof edition !== 'string' || !Object.hasOwn(fixtureEditions, edition)) {
        throw new HttpsError('invalid-argument', 'invalid-selection');
      }
      const membership = (await memberRef(uid).get()).data();
      if (!membership?.roles.some((role) => role === 'participant' || role === 'admin')) {
        throw new HttpsError('permission-denied', 'membership-required');
      }
      const program = (await organization.collection('programs').doc(programId).get()).data();
      const cycle = program?.plans.find((plan) => plan.id === planId)?.cycles.find((item) => item.id === cycleId);
      if (!cycle || !['published', 'archived'].includes(program.status)) {
        throw new HttpsError('not-found', 'invalid-selection');
      }
      return lookupPassages(edition, cycle.references);
    }),
  };
};

module.exports.lookupPassages = lookupPassages;
