import { checkInReportDetails, type PlanScope } from './firebase';
import { activities } from './messages';

function csvCell(value: string | number) {
  if (typeof value === 'number') return String(value);
  // Titles and display names can contain spreadsheet formulas, including after whitespace.
  const text = /^\s*[=+@-]|^[\t\r\n]/u.test(value) ? "'" + value : value;
  return '"' + text.replaceAll('"', '""') + '"';
}

export async function downloadCheckIns(scope: PlanScope, seasonTitle: string, planTitle: string) {
  const header = [
    'Season', 'Plan', 'Participant name', 'Participant code', 'Cycle number', 'Cycle start', 'Cycle end',
    'Write self check-in', 'Write confirmed', 'Recite self check-in', 'Recite confirmed',
    'Pray self check-in', 'Pray confirmed', 'Cycle complete',
  ];
  const parts = ['\uFEFF', header.map(csvCell).join(',') + '\r\n'];
  let cursor: string | undefined;
  do {
    const { data } = await checkInReportDetails({ ...scope, ...(cursor ? { cursor } : {}) });
    for (const row of data.rows) {
      parts.push([
        seasonTitle, planTitle, row.displayName ?? '', row.code, row.cycleNumber, row.start, row.end,
        ...activities.flatMap((activity) => [Number(row.done.includes(activity)), Number(row.confirmed.includes(activity))]),
        Number(row.complete),
      ].map(csvCell).join(',') + '\r\n');
    }
    cursor = data.nextCursor ?? undefined;
  } while (cursor);

  const url = URL.createObjectURL(new Blob(parts, { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `check-ins-${scope.programId}-${scope.planId}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
