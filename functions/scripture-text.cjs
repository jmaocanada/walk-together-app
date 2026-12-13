const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { books, validReference } = require('./scripture.mjs');

const editions = {
  web: { attribution: 'World English Bible (public domain) · GetBible', source: 'https://ebible.org/bible/details.php?id=eng-web' },
  cus: { attribution: '和合本（简体字，公版） · GetBible', source: 'https://github.com/getbible/v2/blob/master/translations.json' },
};
// GetBible numbers the 66 standard books in the same canonical order as the plan editor.
const bookNumbers = new Map(Object.keys(books).map((book, index) => [book, index + 1]));
const documents = new Map();
const cacheLife = 24 * 60 * 60 * 1000;

function getDocument(path) {
  const cached = documents.get(path);
  if (cached && Date.now() < cached.expiresAt) return cached.value;
  documents.delete(path);
  if (documents.size >= 128) documents.delete(documents.keys().next().value);
  const value = fetch(`https://api.getbible.net/v2/${path}.json`, { signal: AbortSignal.timeout(8000) })
    .then((response) => {
      if (!response.ok) throw new Error('GetBible lookup failed');
      return response.json();
    });
  const entry = { value, expiresAt: Date.now() + cacheLife };
  documents.set(path, entry);
  void value.catch(() => { if (documents.get(path) === entry) documents.delete(path); });
  return value;
}

async function readPassage(edition, { book, passage }, readDocument = getDocument) {
  const [start, end] = passage.split('-');
  const [firstChapter, firstVerse] = start.split(':').map(Number);
  const [lastChapter, lastVerse] = end?.includes(':')
    ? end.split(':').map(Number) : [firstChapter, Number(end ?? firstVerse)];
  const bookPath = `${edition}/${bookNumbers.get(book)}`;
  const singleChapter = firstChapter === lastChapter;
  const document = await readDocument(singleChapter ? `${bookPath}/${firstChapter}` : bookPath);
  if (document.abbreviation !== edition) return null;
  const chapters = singleChapter ? [document] : document.chapters;
  if (!Array.isArray(chapters)) return null;
  const verses = [];
  for (let chapter = firstChapter; chapter <= lastChapter; chapter++) {
    const rows = chapters.find((item) => item.chapter === chapter)?.verses;
    if (!Array.isArray(rows) || !rows.length) return null;
    const from = chapter === firstChapter ? firstVerse : rows[0].verse;
    const through = chapter === lastChapter ? lastVerse : rows.at(-1).verse;
    const span = rows.filter((row) => row.verse >= from && row.verse <= through);
    if (span[0]?.verse !== from || span.at(-1)?.verse !== through
      || span.some((row) => typeof row.text !== 'string' || !row.text.trim())) return null;
    verses.push(...span.map((row) => row.text.trim()));
  }
  return verses.join('\n');
}

async function lookupPassages(edition, references, lookup = readPassage) {
  const passages = await Promise.all(references.map(async ({ book, passage }) => {
    try {
      return { book, passage, text: await lookup(edition, { book, passage }) };
    } catch {
      return { book, passage, text: null };
    }
  }));
  return { ...editions[edition], passages };
}

function validEdition(edition) {
  return typeof edition === 'string' && Object.hasOwn(editions, edition);
}

module.exports = function scriptureEndpoints(organization, verifiedUser, memberRef, requireAdmin) {
  return {
    cycleScripture: onCall(async (request) => {
      const { uid } = verifiedUser(request);
      const { programId, planId, cycleId, edition } = request.data ?? {};
      if (![programId, planId, cycleId].every((id) => typeof id === 'string' && /^[a-z0-9-]{1,80}$/.test(id))
        || !validEdition(edition)) {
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
    previewScripture: onCall(async (request) => {
      await requireAdmin(request);
      const { edition, references } = request.data ?? {};
      if (!validEdition(edition) || !Array.isArray(references) || references.length < 1 || references.length > 20
        || !references.every(validReference)) {
        throw new HttpsError('invalid-argument', 'invalid-selection');
      }
      return lookupPassages(edition, references);
    }),
  };
};

module.exports.lookupPassages = lookupPassages;
module.exports.readPassage = readPassage;
