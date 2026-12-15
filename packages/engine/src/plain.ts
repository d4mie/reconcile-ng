/**
 * A shop-owner report: one headline, one sentence per issue, and a
 * WhatsApp message short enough to paste.
 */
import { formatWat } from './dates';
import { catalogueKeys, isLanguage, translate, type Language } from './i18n';
import { formatNaira, type Kobo } from './money';
import type { ReconcileReport } from './reconcile';

export const WHATSAPP_LIMIT = 1_200;

export interface PlainIssue {
  id: string;
  findingId: string;
  sentence: string;
  next: string;
}

export interface PlainReportText {
  language: Language;
  headline: string;
  lost: Kobo;
  issues: PlainIssue[];
  dropped: string | null;
  whatsapp: string;
}

export function plainReport(report: ReconcileReport, language: Language = 'en'): PlainReportText {
  if (!isLanguage(language)) throw new Error(`Unknown language "${language}"`);
  const lost = report.exceptions.reduce((sum, exception) => sum + (exception.variance < 0 ? -exception.variance : 0), 0);
  const period = periodOf(report, language);
  const headline =
    lost > 0
      ? translate(language, 'headline.lost', { amount: formatNaira(lost), period })
      : report.exceptions.length > 0
        ? translate(language, 'headline.look', { period, count: String(report.exceptions.length) })
        : translate(language, 'headline.clear', { period });

  const issues = report.exceptions.map((exception) => {
    const findingId = exception.finding.id;
    const vars = {
      reference: exception.reference ?? translate(language, 'reference.unknown'),
      amount: formatNaira(exception.amount),
    };
    const sentenceKey = `issue.${findingId}`;
    const nextKey = `next.${findingId}`;
    if (!catalogueKeys('en').includes(sentenceKey) || !catalogueKeys('en').includes(nextKey)) {
      throw new Error(`No plain sentence for finding ${findingId}`);
    }
    return { id: exception.id, findingId, sentence: translate(language, sentenceKey, vars), next: translate(language, nextKey) };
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

function periodOf(report: ReconcileReport, language: Language): string {
  const months = new Set(
    report.exceptions.flatMap((exception) => (exception.date === null ? [] : [formatWat(exception.date).slice(0, 7)])),
  );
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
