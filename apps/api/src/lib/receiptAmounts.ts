// Amounts as printed on receipts, tolerant of what OCR does to them. Pure.

// An amount with two decimals, e.g. 12,95 / 12.95 / 1.234,50 / 1,234.50 / -5,00 / 5,00-.
// The lookbehind/lookahead stop a token from starting or ending inside a longer
// number (1234567,50 is not 234567.50 and 1.234,50 is not 4.50).
const AMOUNT_TOKEN_PATTERN = /(?<![\d.,])[-+]?(?:\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d{1,6}\s*[,.]\s*\d{2})(?!\d)-?/g
// Also "1 234,50". Only used for summary lines: on item lines "2 125,00" is more
// likely quantity 2 at 125,00 than 2125,00.
const AMOUNT_TOKEN_WITH_SPACE_GROUPING = /(?<![\d.,])[-+]?(?:\d{1,3}(?:[ \u00a0]\d{3})+\s*[,.]\s*\d{2}|\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,3}(?:,\d{3})+\.\d{2}|\d{1,6}\s*[,.]\s*\d{2})(?!\d)-?/g

export interface AmountMatch { value: number; start: number; end: number }

/** Numeric value of an amount token: the last separator is the decimal point. */
export function parseAmountToken(raw: string): number {
  const digits = raw.replace(/[+\-\s\u00a0]/g, '')
  const decimalAt = Math.max(digits.lastIndexOf(','), digits.lastIndexOf('.'))
  if (decimalAt < 0) return Number(digits)
  return Number(`${digits.slice(0, decimalAt).replace(/[.,]/g, '')}.${digits.slice(decimalAt + 1)}`)
}

export function extractAmountMatches(line: string, options: { allowSpaceGrouping?: boolean } = {}): AmountMatch[] {
  const normalized = normalizeAmountSpacing(line)
  const pattern = options.allowSpaceGrouping ? AMOUNT_TOKEN_WITH_SPACE_GROUPING : AMOUNT_TOKEN_PATTERN
  return [...normalized.matchAll(pattern)].flatMap((match) => {
    const raw = match[0].trim()
    const numeric = parseAmountToken(raw)
    if (!Number.isFinite(numeric)) return []
    const start = match.index ?? 0
    return [{ value: raw.startsWith('-') || raw.endsWith('-') ? -numeric : numeric, start, end: start + match[0].length }]
  })
}

/** Rejoins what OCR splits: "31 .95" and "10, 00" are amounts, "1, 5%" a percentage. */
export function normalizeAmountSpacing(line: string): string {
  return line
    .replace(/\s+/g, ' ')
    .replace(/[−–—](?=\s?\d)/g, '-')
    .replace(/(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d{1,6})\s+([,.])\s*(\d{2})(?=\D|$)/g, '$1$2$3')
    .replace(/(?<![\d.,])(\d{1,3}(?:\.\d{3})+|\d{1,6})([,.])\s+(\d{2})(?=\D|$)/g, '$1$2$3')
    .replace(/(?<![\d.,])(\d{1,2})\s*([,.])\s+(\d)\s?%/g, '$1$2$3%')
    .replace(/(^|\s)-\s+(\d{1,6}[,.]\d{2})(?!\d)/g, '$1-$2')
}

// After the price: a currency, a VAT letter ("12,95 B") or specks read as punctuation
const AFTER_PRICE = /^ ?(?:DKK|EUR|USD|GBP|SEK|NOK|kr\.?)? ?(?:[A-Z]{1,2}\d?)? ?[)\]|.,;:*#'"”“’~_-]* ?[a-z]? ?$/

/** The price at the end of an item line, and the text before it; null when there is none. */
export function splitTrailingAmount(line: string): { text: string; amount: number; uncertain: boolean } | null {
  const normalized = normalizeAmountSpacing(line)
  const last = extractAmountMatches(normalized).at(-1)
  if (last && AFTER_PRICE.test(normalized.slice(last.end))) {
    return { text: normalized.slice(0, last.start).trim(), amount: last.value, uncertain: false }
  }
  // "6,009" at the end of a line is 6,00 with a speck read as a digit
  const speck = normalized.match(/(?<![\d.,])(-?\d{1,4},\d{2})\d\s*$/)
  if (!speck) return null
  return { text: normalized.slice(0, speck.index).trim(), amount: Number(speck[1].replace(',', '.')), uncertain: true }
}
