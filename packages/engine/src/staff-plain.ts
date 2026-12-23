/**
 * Shop-owner wording for a staff spending check.
 */
import { formatWat } from './dates';
import { isLanguage, translate, type Language } from './i18n';
import { formatNaira } from './money';
import { WHATSAPP_LIMIT, type PlainIssue, type PlainReportText } from './plain';
import type { StaffCheckReport } from './staff';

export function plainStaffReport(report: StaffCheckReport, language: Language = 'en'): PlainReportText {
  if (!isLanguage(language)) throw new Error(`Unknown language "${language}"`);
  const lost = report.issues.reduce((sum, issue) => sum + (issue.variance < 0 ? -issue.variance : 0), 0);
  const period = periodOf(report, language);
  const headline =
    report.issues.length === 0
      ? translate(language, 'staff.headline.clear', { period })
      : lost > 0
        ? translate(language, 'staff.headline.look', { period, count: String(report.issues.length), amount: formatNaira(lost) })
        : translate(language, 'staff.headline.issues', { period, count: String(report.issues.length) });

  const issues: PlainIssue[] = report.issues.map((issue) => {
    const vars = {
      reference: issue.reference ?? translate(language, 'staff.reference.unknown'),
      amount: formatNaira(issue.amount),
      staff: issue.staff ?? translate(language, 'staff.person.unknown'),
    };
    return {
      id: issue.id,
      findingId: issue.type,
      sentence: translate(language, `staff.issue.${issue.type}`, vars),
      next: translate(language, `staff.next.${issue.type}`),
    };
  });

  const dropped =
    report.dropped.count > 0
      ? translate(language, 'dropped', {
          count: String(report.dropped.count),
          file: report.dropped.files.map((file) => file.file).join(', ') || 'the file',
        })
      : null;

  return { language, headline, lost, issues, dropped, whatsapp: whatsAppText(headline, issues, dropped, language) };
}

function periodOf(report: StaffCheckReport, language: Language): string {
  const months = new Set(report.issues.flatMap((issue) => (issue.date === null ? [] : [formatWat(issue.date).slice(0, 7)])));
  if (months.size !== 1) return translate(language, 'period.statement');
  const stamp = [...months][0] ?? '';
  const [year, month] = stamp.split('-');
  return `${translate(language, `month.${Number(month)}`)} ${year ?? ''}`.trim();
}

function whatsAppText(headline: string, issues: PlainIssue[], dropped: string | null, language: Language): string {
  const footer = translate(language, 'whatsapp.footer');
  const render = (list: PlainIssue[], hidden: number) => {
    const lines = [headline, ''];
    for (const issue of list) lines.push(`• ${issue.sentence} ${issue.next}`);
    if (hidden > 0) lines.push(translate(language, 'whatsapp.more', { count: String(hidden) }));
    if (dropped) lines.push('', dropped);
    lines.push('', footer);
    return lines.join('\n');
  };
  if (render(issues, 0).length <= WHATSAPP_LIMIT) return render(issues, 0);
  let keep = issues.length;
  while (keep > 0 && render(issues.slice(0, keep), issues.length - keep).length > WHATSAPP_LIMIT) keep -= 1;
  return render(issues.slice(0, keep), issues.length - keep);
}
