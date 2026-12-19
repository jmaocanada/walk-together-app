export const activities = ['write', 'recite', 'pray'] as const;
export type Activity = (typeof activities)[number];

export const messages = {
  en: {
    app: 'Walk Together', language: 'Language', build: 'Build', plans: 'Choose a plan', assignment: 'Sample weekly assignment',
    book: 'Ephesians', checkIn: 'Weekly check-in', cycleCheckIn: 'Cycle check-in', partner: 'Prayer partner', paired: 'Partner assigned (sample)',
    pending: 'Partner pending (sample)', call: 'Set aside about ten minutes to recite and pray together.',
    waiting: 'You can keep checking in while you wait for a partner.',
    local: 'Your check-ins are saved in this browser.', storageError: 'This browser could not save your check-ins.',
    progress: (done: number) => `${done} of 3 complete`,
    tasks: {
      write: ['Write from memory', 'Write the assigned Scripture by hand.'],
      recite: ['Recite together', 'Take turns reciting and share a brief reflection.'],
      pray: ['Pray for one another', 'Close the call by praying for each other.'],
    },
  },
  'zh-CN': {
    app: '在主里同行', language: '语言', build: '构建版本', plans: '选择计划', assignment: '每周经文示例',
    book: '以弗所书', checkIn: '每周打卡', cycleCheckIn: '本周期打卡', partner: '祷伴', paired: '已配对（示例）',
    pending: '等待配对（示例）', call: '约十分钟通话，一起背诵经文、彼此代祷。',
    waiting: '等待祷伴期间，你仍然可以打卡。',
    local: '打卡记录保存在此浏览器。', storageError: '此浏览器无法保存打卡记录。',
    progress: (done: number) => `已完成 ${done} 项，共 3 项`,
    tasks: {
      write: ['凭记忆默写', '凭记忆手写本次经文。'],
      recite: ['一起背诵', '轮流背诵，并简短分享经文带来的提醒。'],
      pray: ['彼此代祷', '在通话结束前为彼此祷告。'],
    },
  },
};
