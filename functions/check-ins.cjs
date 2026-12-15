const activities = ['write', 'recite', 'pray'];

function confirmedActivities(record) {
  if (!record?.pairId) return [];
  return activities.filter((activity) => record.done?.[activity] === true
    && (Array.isArray(record.confirmed) ? record.confirmed.includes(activity) : record.acknowledged === true));
}

module.exports = { activities, confirmedActivities };
