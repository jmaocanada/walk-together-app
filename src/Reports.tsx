import { useEffect, useState } from 'react';
import { completionReport, listPrograms, type CompletionTotals, type EnrollmentTotals, type ReportPlan, type SeasonReport } from './firebase';
import type { Locale } from './plan';
import { cycleDates, preferredSeason, type Program } from './programs';
import { reportMessages } from './report-messages';
import { downloadCheckIns } from './report-export';

const enrollmentMetrics = ['enrolled', 'paired', 'pending'] as const;
const completionMetrics = ['write', 'recite', 'pray', 'complete'] as const;
type CompletionMetric = typeof completionMetrics[number];

function ratio(value: number, denominator: number, locale: Locale) {
  const number = new Intl.NumberFormat(locale);
  const percent = denominator ? new Intl.NumberFormat(locale, { style: 'percent' }).format(value / denominator) : '—';
  return `${number.format(value)} / ${number.format(denominator)} (${percent})`;
}

function Enrollment({ totals, locale }: { totals: EnrollmentTotals; locale: Locale }) {
  const t = reportMessages[locale];
  return <dl aria-label={t.enrollment} className="report-metrics">
    {enrollmentMetrics.map((key) => <div key={key}><dt>{t[key]}</dt><dd>{totals[key].toLocaleString(locale)}</dd></div>)}
  </dl>;
}

function Completion({ totals, locale }: { totals: CompletionTotals; locale: Locale }) {
  const t = reportMessages[locale];
  return <dl aria-label={t.completion} className="report-metrics">
    {completionMetrics.map((key) => <div key={key}><dt>{t[key]}</dt><dd><Metric metric={key} totals={totals} locale={locale} /></dd></div>)}
  </dl>;
}

function Metric({ metric, totals, locale }: { metric: CompletionMetric; totals: CompletionTotals; locale: Locale }) {
  const t = reportMessages[locale];
  if (metric === 'complete') return ratio(totals.complete, totals.eligible, locale);
  const confirmed = totals.confirmed[metric];
  return <div className="report-breakdown">
    <span>{t.selfChecked} {ratio(totals[metric], totals.eligible, locale)}</span>
    <span>{t.partnerConfirmed} {ratio(confirmed, totals.eligible, locale)}</span>
    <span>{t.awaiting} {(totals[metric] - confirmed).toLocaleString(locale)}</span>
  </div>;
}

function PlanDetails({ plan, program, locale }: { plan: ReportPlan; program: Program; locale: Locale }) {
  const t = reportMessages[locale];
  const [exporting, setExporting] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const collator = new Intl.Collator(locale);
  const participants = [...plan.participants].sort((a, b) => b.selfCheckIns - a.selfCheckIns
    || collator.compare(a.displayName ?? '', b.displayName ?? '') || collator.compare(a.code, b.code));
  const started = plan.cycles.filter((cycle) => !cycle.upcoming);

  async function exportPlan() {
    setExporting(true);
    setExportFailed(false);
    try {
      await downloadCheckIns({ programId: program.id, planId: plan.id }, program.title[locale], plan.title[locale]);
    } catch {
      setExportFailed(true);
    } finally {
      setExporting(false);
    }
  }

  return <div className="report-detail">
    <div className="report-heading">
      <h3>{t.participants}</h3>
      {started.length > 0 && participants.length > 0 && <button type="button" className="secondary" disabled={exporting}
        onClick={() => void exportPlan()}>{exporting ? t.exporting : t.export}</button>}
    </div>
    {exportFailed && <p role="alert">{t.exportError}</p>}
    {participants.length === 0 ? <p>{t.emptyParticipants}</p> : <>
      <p>{t.participantHelp}</p>
      <div className="report-table report-scroll" role="region" aria-label={t.participants} tabIndex={0}>
        <table>
          <thead><tr>
            <th scope="col">{t.participant}</th>
            <th scope="col" aria-sort="descending">{t.selfChecked}</th>
            <th scope="col">{t.partnerConfirmed}</th>
            <th scope="col">{t.completed}</th>
          </tr></thead>
          <tbody>{participants.map((person, index) => <tr key={index}>
            <th scope="row">{person.displayName || t.unnamed}<small className="report-member-code">{person.code}</small></th>
            <td>{person.selfCheckIns.toLocaleString(locale)}</td>
            <td>{person.confirmations.toLocaleString(locale)}</td>
            <td>{ratio(person.completedCycles, person.eligible, locale)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
    <h3>{t.trends}</h3>
    {started.length === 0 ? <p>{t.emptyTrends}</p> : <div className="report-table report-scroll report-trends" role="region" aria-label={t.trends} tabIndex={0}>
      <table>
        <thead><tr><th scope="col">{t.cycle}</th><th scope="col">{t.checkedIn}</th><th scope="col">{t.completed}</th></tr></thead>
        <tbody>{started.map((cycle) => <tr key={cycle.id}>
          <th scope="row">{cycleDates(locale, cycle.start, cycle.end)}</th>
          {[cycle.checkedIn, cycle.complete].map((value, index) => <td key={index}>
            <span className="report-trend-track" aria-hidden="true"><span style={{ width: cycle.eligible ? `${value / cycle.eligible * 100}%` : 0 }} /></span>
            {ratio(value, cycle.eligible, locale)}
          </td>)}
        </tr>)}</tbody>
      </table>
    </div>}
  </div>;
}

export function Reports({ locale }: { locale: Locale }) {
  const t = reportMessages[locale];
  const [programs, setPrograms] = useState<Program[]>();
  const [selected, setSelected] = useState('');
  const [report, setReport] = useState<SeasonReport>();
  const [refresh, setRefresh] = useState(0);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [reportFailed, setReportFailed] = useState(false);
  const program = preferredSeason(programs, selected);
  const programId = program?.id;

  useEffect(() => {
    let active = true;
    listPrograms({ admin: true }).then(({ data }) => {
      if (active) {
        setPrograms(data.filter((item) => item.status !== 'draft'));
        setCatalogFailed(false);
      }
    }).catch(() => { if (active) setCatalogFailed(true); });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    let active = true;
    if (programId) completionReport({ programId }).then(({ data }) => {
      if (active) { setReport(data); setReportFailed(false); }
    }).catch(() => { if (active) setReportFailed(true); });
    return () => { active = false; };
  }, [programId, refresh]);

  const error = catalogFailed || reportFailed;
  return <section className="card account-panel reports" aria-labelledby="reports-title">
    <h2 id="reports-title">{t.title}</h2>
    <div className="account-links">
      {programId && <label>{t.season}<select aria-label={t.season} value={programId} onChange={(event) => {
        setReport(undefined);
        setReportFailed(false);
        setSelected(event.target.value);
      }}>
        {programs?.map((item) => <option key={item.id} value={item.id}>{item.title[locale]}</option>)}
      </select></label>}
      <button type="button" className="secondary" onClick={() => {
        setCatalogFailed(false);
        setReportFailed(false);
        setReport(undefined);
        setRefresh(refresh + 1);
      }}>{t.refresh}</button>
    </div>
    {error && <p role="alert">{t.error}</p>}
    {!error && programs?.length === 0 && <p>{t.empty}</p>}
    {!error && (!programs || (programId && !report)) && <p role="status">{t.loading}</p>}
    {report && program && <>
      <p><strong>{t.date}:</strong> <time dateTime={report.today}>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(report.today))}</time> ({report.timeZone})</p>
      <Enrollment totals={report.enrollment} locale={locale} />
      <p>{t.distinct}</p>
      <Completion totals={report.completion} locale={locale} />
      <p>{t.denominator}</p>
      <div className="report-plans">{report.plans.map((plan) => <details key={`${program.id}:${plan.id}`}>
        <summary>{plan.title[locale]} · {t.complete} {ratio(plan.completion.complete, plan.completion.eligible, locale)}</summary>
        <Enrollment totals={plan.enrollment} locale={locale} />
        <Completion totals={plan.completion} locale={locale} />
        <PlanDetails plan={plan} program={program} locale={locale} />
        <div className="report-table" role="region" aria-label={plan.title[locale]} tabIndex={0}>
          <table>
            <thead><tr><th scope="col">{t.cycle}</th><th scope="col">{t.eligible}</th><th scope="col">{t.paired}</th><th scope="col">{t.pending}</th>{completionMetrics.map((key) => <th key={key} scope="col">{t[key]}</th>)}</tr></thead>
            <tbody>{plan.cycles.map((cycle) => <tr key={cycle.id}>
              <th scope="row">{cycleDates(locale, cycle.start, cycle.end)}</th>
              {cycle.upcoming ? <td colSpan={7}>{t.future}</td> : <>
                <td>{cycle.eligible.toLocaleString(locale)}</td>
                <td>{cycle.paired.toLocaleString(locale)}</td><td>{cycle.pending.toLocaleString(locale)}</td>
                {completionMetrics.map((key) => <td key={key}><Metric metric={key} totals={cycle} locale={locale} /></td>)}
              </>}
            </tr>)}</tbody>
          </table>
        </div>
      </details>)}</div>
    </>}
  </section>;
}
