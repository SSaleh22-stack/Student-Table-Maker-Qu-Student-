/**
 * Extract GPA data from QU student portal GPA page
 */

export interface GPAData {
  cumulativeGPA: number;
  earnedHours: number;
  termNumber: string;
}

interface TermSummary {
  termNumber: number;
  gpa: number;
  hours: number;
}

/**
 * Reads the "تراكمي" (cumulative) row of a term's summary table.
 * Columns: label, الساعات المسجلة, الساعات المكتسبة, الساعات المجتازة, النقاط, المعدل
 */
function readCumulative(table: Element): { gpa: number; hours: number } {
  let gpa = 0;
  let hours = 0;
  table.querySelectorAll('tr').forEach((tr) => {
    const cells = tr.querySelectorAll('td');
    if (cells.length < 6) return;
    const firstCellText = cells[0].textContent?.trim() || '';
    if (firstCellText.includes('تراكمي')) {
      hours = parseFloat((cells[2]?.textContent?.trim() || '0').replace(/[^\d.]/g, '')) || 0;
      gpa = parseFloat((cells[5]?.textContent?.trim() || '0').replace(/[^\d.]/g, '')) || 0;
    }
  });
  return { gpa, hours };
}

/**
 * Old portal layout: each term is a <tr> whose text holds the term number, like
 * "الفصل الأول 1447&nbsp;&nbsp;(471)", with the summary in a table whose id contains "osama".
 */
function readTermRows(doc: Document): TermSummary[] {
  const terms: TermSummary[] = [];
  doc.querySelectorAll('tr').forEach((row) => {
    const termMatch = (row.textContent || '').match(/\((\d+)\)/);
    if (!termMatch) return;
    const cumulativeTable = row.querySelector('table[id*="osama"]');
    if (!cumulativeTable) return;
    // Always add term data, even if GPA is 0 (for latest term detection)
    terms.push({ termNumber: parseInt(termMatch[1]), ...readCumulative(cumulativeTable) });
  });
  return terms;
}

/**
 * New portal layout (2026): each term is a card (.trSem) with the term number in its header,
 * "الفصل الأول 1448 (481)", and the summary in table.trSum.
 */
function readTermCards(doc: Document): TermSummary[] {
  const terms: TermSummary[] = [];
  doc.querySelectorAll('.trSem').forEach((card) => {
    const header = card.querySelector('.trHead') || card;
    const termMatch = (header.textContent || '').match(/\((\d+)\)/);
    const summary = card.querySelector('table.trSum');
    if (!termMatch || !summary) return;
    terms.push({ termNumber: parseInt(termMatch[1]), ...readCumulative(summary) });
  });
  return terms;
}

export function extractGPAFromDom(doc: Document): GPAData | null {
  try {
    const semesterData = readTermRows(doc);
    if (semesterData.length === 0) semesterData.push(...readTermCards(doc));

    if (semesterData.length === 0) {
      return null;
    }

    // Sort by term number (descending - latest first)
    semesterData.sort((a, b) => b.termNumber - a.termNumber);

    // Take the latest term (471) - even if it has no GPA
    let selectedData = semesterData[0];

    // If the latest term has no GPA (gpa === 0), use the second biggest term (462)
    if (selectedData.gpa === 0 && semesterData.length >= 2) {
      selectedData = semesterData[1]; // Second biggest term
    }

    return {
      cumulativeGPA: selectedData.gpa,
      earnedHours: selectedData.hours,
      termNumber: selectedData.termNumber.toString(),
    };
  } catch (error) {
    console.error('Error extracting GPA data:', error);
    return null;
  }
}
