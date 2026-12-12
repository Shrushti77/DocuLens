/**
 * CSV cell escaping plus spreadsheet-formula neutralisation for untrusted PDF text.
 * Quoting alone does not stop Excel/Sheets from evaluating formula-like values.
 */
export function csvCell(value: string | number | null | undefined): string {
  const text = String(value ?? '')
  const leadingTrimmed = text.trimStart()
  const numericLiteral = /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)%?$/.test(leadingTrimmed)
  const formulaLike = leadingTrimmed.startsWith('=')
    || leadingTrimmed.startsWith('@')
    || ((leadingTrimmed.startsWith('+') || leadingTrimmed.startsWith('-')) && !numericLiteral)
  const safeText = formulaLike ? `'${text}` : text
  return `"${safeText.replace(/"/g, '""')}"`
}
