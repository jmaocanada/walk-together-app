const rows = [
  ['New life in Christ', '在基督里得新生命', '1:3,1:4,1:5,1:7,1:10,1:13,1:17,1:18,1:22,1:23,2:1,2:4-5,2:8,2:10,2:13,2:14,2:19'],
  ['Building up the body of Christ in love', '在爱中建立基督的身体', '3:12,3:16,3:17,3:18,3:19,3:20,3:21,4:1,4:2,4:3,4:12,4:13,4:15,4:16,4:23,4:24,4:29,4:32'],
  ['Living out the gospel in daily life', '在日常生活中活出福音', '5:1,5:2,5:8,5:15,5:16,5:17,5:18,5:20,5:21,5:25,6:4,6:7,6:10,6:11,6:16,6:17,6:18'],
];

const day = 86_400_000;
const start = '2026-12-28';
const date = (offset) => new Date(Date.parse(start) + offset * day).toISOString().slice(0, 10);
let offset = 0;
const plans = rows.map(([en, zh, passages], index) => {
  const id = `ephesians-2027-plan-${index + 1}`;
  const cycles = passages.split(',').map((passage, cycleIndex) => {
    const cycle = {
      id: `${id}-cycle-${cycleIndex + 1}`,
      start: date(offset), end: date(offset + 6),
      references: [{ book: 'EPH', passage }],
    };
    offset += 7;
    return cycle;
  });
  return { id, title: { en, 'zh-CN': zh }, start: cycles[0].start, end: cycles.at(-1).end, cadence: 'weekly', defaultBook: 'EPH', cycles };
});

exports.ephesiansDraft = {
  id: 'ephesians-2027',
  title: { en: '2027 Ephesians season', 'zh-CN': '2027 年以弗所书祷伴计划' },
  start, end: plans.at(-1).end, plans,
};

const legacyPlanDates = [
  ['2027-01-01', '2027-04-30'],
  ['2027-05-01', '2027-08-31'],
  ['2027-09-01', '2027-12-31'],
];

function refreshLegacyEphesiansDates(draft) {
  if (draft.status !== 'draft' || draft.start !== '2027-01-01' || draft.end !== '2027-12-31'
    || draft.plans?.length !== plans.length) return null;

  const matchesLegacy = plans.every((template, index) => {
    const saved = draft.plans[index];
    const [first, last] = legacyPlanDates[index];
    if (saved.id !== template.id || saved.start !== first || saved.end !== last
      || saved.cadence !== 'weekly' || saved.cycles?.length !== template.cycles.length) return false;
    const legacyDate = (offset) => new Date(Date.parse(first) + offset * day).toISOString().slice(0, 10);
    return saved.cycles.every((cycle, week) => cycle.id === template.cycles[week].id
      && cycle.start === legacyDate(week * 7)
      && cycle.end === (week === saved.cycles.length - 1 ? last : legacyDate(week * 7 + 6)));
  });
  if (!matchesLegacy) return null;

  return {
    start,
    end: plans.at(-1).end,
    plans: draft.plans.map((plan, index) => ({
      ...plan,
      start: plans[index].start,
      end: plans[index].end,
      cycles: plan.cycles.map((cycle, week) => ({
        ...cycle, start: plans[index].cycles[week].start, end: plans[index].cycles[week].end,
      })),
    })),
  };
}

exports.refreshLegacyEphesiansDates = refreshLegacyEphesiansDates;
