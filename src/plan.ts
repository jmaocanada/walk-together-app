export type Locale = 'en' | 'zh-CN';
type Localized = Record<Locale, string>;

type Assignment = {
  id: string;
  dates: [string, string];
  references: string[];
};

type Plan = {
  id: string;
  dates: [string, string];
  theme: Localized;
  pairing: 'paired' | 'pending';
  assignments: Assignment[];
};

export const season: { title: Localized; plans: Plan[] } = {
  title: { en: '2027 Ephesians season', 'zh-CN': '2027 年以弗所书祷伴计划' },
  plans: [
    {
      id: 'ephesians-2027-1',
      dates: ['2027-01-01', '2027-04-30'],
      theme: { en: 'New life in Christ', 'zh-CN': '在基督里得新生命' },
      pairing: 'paired',
      assignments: [{ id: 'ephesians-2027-1-sample', dates: ['2027-01-03', '2027-01-09'], references: ['1:3'] }],
    },
    {
      id: 'ephesians-2027-2',
      dates: ['2027-05-01', '2027-08-31'],
      theme: { en: 'Building up the body of Christ in love', 'zh-CN': '在爱中建立基督的身体' },
      pairing: 'pending',
      assignments: [{ id: 'ephesians-2027-2-sample', dates: ['2027-05-02', '2027-05-08'], references: ['3:17'] }],
    },
    {
      id: 'ephesians-2027-3',
      dates: ['2027-09-01', '2027-12-31'],
      theme: { en: 'Living out the gospel in daily life', 'zh-CN': '在日常生活中活出福音' },
      pairing: 'paired',
      assignments: [{ id: 'ephesians-2027-3-sample', dates: ['2027-09-05', '2027-09-11'], references: ['5:2'] }],
    },
  ],
};
