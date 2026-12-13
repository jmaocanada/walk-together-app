const churchTimeZone = 'America/Toronto';
const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: churchTimeZone, year: 'numeric', month: '2-digit', day: '2-digit' });

function churchDay(timestamp) {
  const parts = Object.fromEntries(calendar.formatToParts(timestamp).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

module.exports = { churchTimeZone, churchDay };
