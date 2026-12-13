const names = [
  ['GEN', 'Genesis', '创世记'], ['EXO', 'Exodus', '出埃及记'], ['LEV', 'Leviticus', '利未记'], ['NUM', 'Numbers', '民数记'], ['DEU', 'Deuteronomy', '申命记'],
  ['JOS', 'Joshua', '约书亚记'], ['JDG', 'Judges', '士师记'], ['RUT', 'Ruth', '路得记'], ['1SA', '1 Samuel', '撒母耳记上'], ['2SA', '2 Samuel', '撒母耳记下'],
  ['1KI', '1 Kings', '列王纪上'], ['2KI', '2 Kings', '列王纪下'], ['1CH', '1 Chronicles', '历代志上'], ['2CH', '2 Chronicles', '历代志下'], ['EZR', 'Ezra', '以斯拉记'],
  ['NEH', 'Nehemiah', '尼希米记'], ['EST', 'Esther', '以斯帖记'], ['JOB', 'Job', '约伯记'], ['PSA', 'Psalms', '诗篇'], ['PRO', 'Proverbs', '箴言'],
  ['ECC', 'Ecclesiastes', '传道书'], ['SNG', 'Song of Songs', '雅歌'], ['ISA', 'Isaiah', '以赛亚书'], ['JER', 'Jeremiah', '耶利米书'], ['LAM', 'Lamentations', '耶利米哀歌'],
  ['EZK', 'Ezekiel', '以西结书'], ['DAN', 'Daniel', '但以理书'], ['HOS', 'Hosea', '何西阿书'], ['JOL', 'Joel', '约珥书'], ['AMO', 'Amos', '阿摩司书'],
  ['OBA', 'Obadiah', '俄巴底亚书'], ['JON', 'Jonah', '约拿书'], ['MIC', 'Micah', '弥迦书'], ['NAM', 'Nahum', '那鸿书'], ['HAB', 'Habakkuk', '哈巴谷书'],
  ['ZEP', 'Zephaniah', '西番雅书'], ['HAG', 'Haggai', '哈该书'], ['ZEC', 'Zechariah', '撒迦利亚书'], ['MAL', 'Malachi', '玛拉基书'], ['MAT', 'Matthew', '马太福音'],
  ['MRK', 'Mark', '马可福音'], ['LUK', 'Luke', '路加福音'], ['JHN', 'John', '约翰福音'], ['ACT', 'Acts', '使徒行传'], ['ROM', 'Romans', '罗马书'],
  ['1CO', '1 Corinthians', '哥林多前书'], ['2CO', '2 Corinthians', '哥林多后书'], ['GAL', 'Galatians', '加拉太书'], ['EPH', 'Ephesians', '以弗所书'], ['PHP', 'Philippians', '腓立比书'],
  ['COL', 'Colossians', '歌罗西书'], ['1TH', '1 Thessalonians', '帖撒罗尼迦前书'], ['2TH', '2 Thessalonians', '帖撒罗尼迦后书'], ['1TI', '1 Timothy', '提摩太前书'], ['2TI', '2 Timothy', '提摩太后书'],
  ['TIT', 'Titus', '提多书'], ['PHM', 'Philemon', '腓利门书'], ['HEB', 'Hebrews', '希伯来书'], ['JAS', 'James', '雅各书'], ['1PE', '1 Peter', '彼得前书'],
  ['2PE', '2 Peter', '彼得后书'], ['1JN', '1 John', '约翰一书'], ['2JN', '2 John', '约翰二书'], ['3JN', '3 John', '约翰三书'], ['JUD', 'Jude', '犹大书'], ['REV', 'Revelation', '启示录'],
];

export const books = Object.fromEntries(names.map(([id, en, zh]) => [id, { en, 'zh-CN': zh }]));
const aliases = new Map(names.flatMap(([id, en, zh]) => [[id.toLowerCase(), id], [en.toLowerCase(), id], [zh, id]]));
for (const [alias, id] of [['eph', 'EPH'], ['弗', 'EPH'], ['psalm', 'PSA'], ['ps', 'PSA'], ['jn', 'JHN'], ['rom', 'ROM'], ['罗', 'ROM'], ['约', 'JHN']]) {
  aliases.set(alias, id);
}

export function validReference(value) {
  if (!value || typeof value.book !== 'string' || !Object.hasOwn(books, value.book) || typeof value.passage !== 'string') return false;
  const match = /^([1-9]\d{0,2}):([1-9]\d{0,2})(?:-(?:([1-9]\d{0,2}):)?([1-9]\d{0,2}))?$/.exec(value.passage);
  if (!match) return false;
  if (!match[4]) return true;
  const chapter = Number(match[1]);
  const endChapter = Number(match[3] ?? match[1]);
  return endChapter > chapter || (endChapter === chapter && Number(match[4]) >= Number(match[2]));
}

export function parseReferences(line, defaultBook) {
  if (!line.trim()) return [];
  const references = [];
  for (const item of line.normalize('NFKC').split(/[;；]/)) {
    const match = /^(.*?)\s*([1-9]\d{0,2}\s*:\s*[1-9]\d{0,2}(?:\s*[-–—]\s*(?:[1-9]\d{0,2}\s*:\s*)?[1-9]\d{0,2})?)$/.exec(item.trim());
    if (!match) return null;
    const book = match[1].trim().toLowerCase().replace(/\s+/g, ' ');
    const reference = { book: book ? aliases.get(book) : defaultBook, passage: match[2].replace(/\s/g, '').replace(/[–—]/g, '-') };
    if (!validReference(reference)) return null;
    references.push(reference);
  }
  return references.length <= 20 ? references : null;
}

export function displayReference(reference, locale) {
  return `${books[reference.book][locale]} ${reference.passage.replace('-', '–')}`;
}
