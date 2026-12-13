const rows = [
  ['2027-01-01', '2027-04-30', 'New life in Christ', '在基督里得新生命', '1:3,1:4,1:5,1:7,1:10,1:13,1:17,1:18,1:22,1:23,2:1,2:4-5,2:8,2:10,2:13,2:14,2:19'],
  ['2027-05-01', '2027-08-31', 'Building up the body of Christ in love', '在爱中建立基督的身体', '3:12,3:16,3:17,3:18,3:19,3:20,3:21,4:1,4:2,4:3,4:12,4:13,4:15,4:16,4:23,4:24,4:29,4:32'],
  ['2027-09-01', '2027-12-31', 'Living out the gospel in daily life', '在日常生活中活出福音', '5:1,5:2,5:8,5:15,5:16,5:17,5:18,5:20,5:21,5:25,6:4,6:7,6:10,6:11,6:16,6:17,6:18'],
];

const day = 86_400_000;
function provisionalCycles(start, end, passages, id) {
  const count = passages.length;
  const total = (Date.parse(end) - Date.parse(start)) / day + 1;
  const date = (offset) => new Date(Date.parse(start) + offset * day).toISOString().slice(0, 10);
  return passages.map((passage, index) => ({
    id: `${id}-cycle-${index + 1}`,
    start: date(index * 7),
    end: date(index === count - 1 ? total - 1 : (index + 1) * 7 - 1),
    references: [{ book: 'EPH', passage }],
  }));
}

exports.ephesiansDraft = {
  id: 'ephesians-2027',
  title: { en: '2027 Ephesians season', 'zh-CN': '2027 年以弗所书祷伴计划' },
  start: '2027-01-01', end: '2027-12-31',
  plans: rows.map(([start, end, en, zh, passages], index) => {
    const id = `ephesians-2027-plan-${index + 1}`;
    return { id, title: { en, 'zh-CN': zh }, start, end, cadence: 'weekly', defaultBook: 'EPH', cycles: provisionalCycles(start, end, passages.split(','), id) };
  }),
};
