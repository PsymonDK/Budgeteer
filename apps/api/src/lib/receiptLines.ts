// Turns the text lines of a receipt into purchased items. Pure: no database access.
//
// Every line is first given a role (product, price or quantity detail, discount,
// return, summary, other), then the roles are put together: details and discounts
// belong to a product next to them, and nothing after the total is a product.

import { extractAmountMatches, normalizeAmountSpacing, splitTrailingAmount } from './receiptAmounts'
import { fallbackReceiptClassifierConfig, foldReceiptText, normalizeReceiptLabel, receiptWords, type ReceiptClassifierConfig } from './receiptText'
import { withinEdits } from './receiptVocabulary'

export interface ReceiptItemLine {
  /** The product's line first, then the detail and discount lines that belong to it. */
  originalText: string
  label: string
  normalizedLabel: string
  amount: number
  quantity?: number
  /** The amount was hard to read. */
  amountUncertain?: boolean
  /** A discount on the whole receipt rather than on one product. */
  isDiscount?: boolean
}

// Words that only occur in totals, payment and VAT lines. A line made of nothing else
// is one of those; "kort pasta" is not.
const SUMMARY_WORDS = new Set(`total totalt subtotal subtotalt sum i alt ialt at betale til betaling betalt betales med beløb belob amount due
  kort betalingskort kreditkort debitkort visa electron dankort mastercard maestro amex contactless kontaktløs mobilepay mobile pay apple google
  kontant kontanter cash card change byttepenge retur tilbage modtaget afrunding øreafrunding
  tax vat moms momsen momsbeløb heraf udgør udgor inkl incl ekskl excl netto brutto grundlag fee gebyr uden
  antal vare varer stk linjer dkk kr eur sek nok usd gbp swipp giftcard bon`.split(/\s+/))
// Words that make any line a summary line, whatever else is on it
const SUMMARY_STARTS = /^(?:(?:sub|del)?total(?:t)?|i ?alt|at betale|til betaling|amount due|(?:heraf |incl |inkl )?moms(?:beløb|pligtigt|en)?|vat|tax|(?:betalings|kredit)kort|visa(?: ?dankort)?|dankort|master ?card|mobile ?pay|kontant(?:er)?|byttepenge|afrunding|øreafrunding|betalt|saldo|kortnr|kort nr|kort uden gebyr|gebyr)(?= |$)/u
const TOTAL_WORDS = /(?:^| )(?:total(?:t)?|i alt|ialt|at betale|til betaling|amount due)(?: |$)/u
// Lines that report money without anything being bought
const INFO_WORDS = /(?:^| )(?:sparet|besparelse|bonus\p{L}*|\p{L}+bonus|optjent|point|saldo|points|autorisation|approval|transaction|transaktion|terminal|kvittering|ordre(?:nr)?|kortnr)(?: |$)/u
const DISCOUNT_WORDS = /(?:^| )(?:\p{L}*rabat(?:ten|ter)?|\p{L}*tilbud|discount|kupon|voucher|prisnedsættelse|nedsat|nedslag|lidl plus|spar|avancerabat)(?: |$)/u
const RETURN_WORDS = /(?:pant|flaske|emballage|retur|refusion)/u

type Role = 'product' | 'detail' | 'discount' | 'return' | 'summary' | 'total' | 'subtotal' | 'other'

interface Line {
  shown: string
  text: string
  words: string
  role: Role
  amount: number | null
  uncertain: boolean
  /** Text before the price, as printed. */
  label: string
}

const MAX_LINE_LENGTH = 300

/** The lines with text on them. Column spacing is folded and no line is longer than paper allows. */
export function splitReceiptLines(text: string): string[] {
  return text.split('\n').map((line) => line.replace(/\s+/g, ' ').trim().slice(0, MAX_LINE_LENGTH).trim()).filter(Boolean)
}

/** Removes specks OCR reads at the paper's edge ("| ", "— ", "\" ") from the start of a line. */
function trimEdge(line: string): string {
  return line.replace(/^[^\p{L}\p{N}+(\-–—−]+/u, '').replace(/^[-–—−]+(?!\s?\d+[,.])\s*/, '').trim()
}

const STRAY_MARKS = new Set(' |~_"“”*.:;,=-')

/** A product label without item numbers, "2 x 24,95" in front, or stray marks behind. */
function cleanLabel(text: string): string {
  const named = trimEdge(text.replace(/\s+/g, ' '))
    .replace(/^\d{6,14} (?=.*\p{L})/u, '')
    .replace(/^\d{1,3} ?(?:x|stk\.? ?[aàáå]?|\*) ?\d{1,6}[,.]\d{2} (?=.*\p{L})/iu, '')
  let end = named.length
  while (end > 0 && STRAY_MARKS.has(named[end - 1])) end--
  // One full stop stays: "STK." is an abbreviation
  if (named[end] === '.') end++
  return named.slice(0, Math.min(end, 200)).trim()
}

/** The product name in a stored line's original text ("ØKO ÆG 32,00 / RABAT -5,00"). */
export function receiptLineLabel(originalText: string): string {
  const first = originalText.split(' / ')[0]
  return cleanLabel(splitTrailingAmount(first)?.text ?? first)
}

// Numbers, units and signs only: "2 x 10,00", "à 18,00", "0,846 kg x 24,95 kr/kg"
const DETAIL_UNITS = /(?<!\p{L})(?:antal|stk|kg|gr|g|l|ltr|liter|x|à|á|a|å|kr|dkk|pr|per|ca|enhed)(?!\p{L})/giu

function isDetail(text: string): boolean {
  return /\d/.test(text) && !/\p{L}/u.test(text.replace(DETAIL_UNITS, ' '))
}

function isMetadata(text: string): boolean {
  return /^(?:cvr|se nr|tlf|tel|telefon|ks|bon|bilag|betjent|eksp|ekspedient|kasse|v\/|www|http|kl|dato|åben|åbningstid|butik|bord|ordre|kunde|faktura)(?![\p{L}])/iu.test(text)
    || /(?<!\p{L})cvr[-\s]?nr/iu.test(text)
    || /\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/.test(text)
    || /\b\d{1,2}[.:]\d{2}\s*-\s*\d{1,2}[.:]\d{2}\b/.test(text)
    || /\b\d{1,2}:\d{2}\b/.test(text)
    || /[^\s@]@[^\s@.]+\.\p{L}{2,}|\.dk\b|\.com\b/iu.test(text)
}

/** A summary word OCR misread by a letter ("T0TAL", "BETALINGSKQRT") counts as one. */
function isSummaryWord(word: string): boolean {
  if (SUMMARY_WORDS.has(word) || /^\d+$/.test(word)) return true
  if (word.length < 5) return false
  return [...SUMMARY_WORDS].some((known) => known.length >= 5 && withinEdits(word, known, 1))
}

function readLine(text: string, shown: string, config: ReceiptClassifierConfig): Line {
  const line = trimEdge(text)
  const words = receiptWords(line).join(' ').replace(/(?<=^| )t0ta[l1i]|(?<=^| )tota[1i](?= |$)/g, 'total')
  const price = splitTrailingAmount(line) ?? splitTrailingAmount(shown)
  const shownPrice = splitTrailingAmount(shown)
  const base = {
    shown, text: line, words,
    amount: price?.amount ?? null,
    uncertain: price?.uncertain ?? false,
    label: cleanLabel(shownPrice?.text ?? trimEdge(shown)),
  }
  const role = (value: Role): Line => ({ ...base, role: value })
  const letters = words.split(' ').filter((word) => /\p{L}/u.test(word))
  const amounts = extractAmountMatches(line)

  if (isDetail(line)) return role(amounts.some((amount) => amount.value < 0) ? 'discount' : 'detail')
  // "Du har sparet 17,00" and "heraf rabat 5,00" are about discounts already counted
  if (INFO_WORDS.test(words) || /^heraf (?!moms)/.test(words)) return role('other')
  const negative = amounts.some((amount) => amount.value < 0)
  // "Pant retur", "Flaskepant -3,00" and "Retur kaffe -49,95" give money back
  if (negative && RETURN_WORDS.test(words) && !DISCOUNT_WORDS.test(words) && !SUMMARY_STARTS.test(words)) return role('return')
  if (/^(?:sub|del)total/.test(words)) return role('subtotal')
  const allSummary = letters.length > 0 && words.split(' ').every(isSummaryWord)
  if ((SUMMARY_STARTS.test(words) || allSummary) && !DISCOUNT_WORDS.test(words)) {
    return role(TOTAL_WORDS.test(words) && !/moms|vat|tax/.test(words) ? 'total' : 'summary')
  }
  if (DISCOUNT_WORDS.test(words) && amounts.length > 0) return role('discount')
  if (negative) return role('discount')
  if (isMetadata(line) || isMetadata(shown)) return role('other')

  // "Betal", a misread "=—", or a line the household has chosen to skip
  if (letters.join('').length < 2) return role('other')
  const normalized = normalizeReceiptLabel(cleanLabel(price?.text ?? line), config) || normalizeWithoutNoise(base.label)
  const skipped = [...config.lowValueWords]
  if (!normalized || skipped.includes(normalized) || normalized.split(' ').every((word) => config.lowValueWords.has(word))) return role('other')
  return role('product')
}

/** A label made of noise words only ("ARLA") still names something. */
function normalizeWithoutNoise(label: string): string {
  return receiptWords(label).filter((word) => word.length > 1 && !/^\d+$/.test(word)).join(' ')
}

/** Quantity and price per unit in a detail line: "9 x 2,00", "0,846 kg x 24,95 kr/kg 21,11". */
function readDetail(text: string): { quantity: number; unitPrice: number } | null {
  const match = normalizeAmountSpacing(text)
    .match(/(\d+(?:[.,]\d{1,3})?)\s*(?:(?:stk\.?|kg|l|ltr|liter)\s*(?:[x*àáaå@]\s*)?|[x*àáaå@]\s*)(\d+[.,]\d{2})(?!\d)/iu)
  if (!match) return null
  const quantity = Number(match[1].replace(',', '.'))
  const unitPrice = Number(match[2].replace(',', '.'))
  return quantity > 0 && unitPrice > 0 ? { quantity, unitPrice } : null
}

function close(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.03
}

function cents(value: number): number {
  return Math.round(value * 100) / 100
}

/** Quantity in front of the label: "2 FLUTES", "2 x 24,95 KAFFE". */
function leadingQuantity(text: string): number | undefined {
  const match = trimEdge(normalizeAmountSpacing(text)).match(/^(\d{1,2})(?:\s*(?:x|stk\.?|\*)(?:\s*[aàáå]?\s*\d+[,.]\d{2})?)?\s+(?=\p{L}{2})/iu)
  const quantity = match ? Number(match[1]) : 0
  return quantity > 1 ? quantity : undefined
}

interface Draft {
  item: ReceiptItemLine
  extra: string[]
}

/**
 * The items on a receipt. `shownLines` are the same lines before spelling corrections:
 * labels are shown as printed, but matched as corrected.
 */
export function readReceiptItems(
  lines: string[],
  config: ReceiptClassifierConfig = fallbackReceiptClassifierConfig(),
  shownLines: string[] = lines,
  printedTotal: number | null = null,
): ReceiptItemLine[] {
  const read = lines.map((line, index) => readLine(line, shownLines[index] ?? line, config))
  const drafts: Draft[] = []
  // A product line without a price, waiting for one below it
  let waiting: Line | null = null
  // A "2 STK A 14,50" line that didn't fit the product above, so may be for the next one
  let ahead: { quantity: number; unitPrice: number; shown: string } | null = null
  let afterSubtotal = false
  // Whether the line above was a product or belongs to one, so a discount here is on it
  let adjacent = false

  const add = (line: Line, amount: number, options: { quantity?: number; extra?: string[]; uncertain?: boolean; isDiscount?: boolean } = {}) => {
    const quantity = options.quantity ?? leadingQuantity(line.text)
    drafts.push({
      item: {
        originalText: line.shown,
        label: line.label || line.shown.slice(0, 200),
        normalizedLabel: normalizeReceiptLabel(cleanLabel(splitTrailingAmount(line.text)?.text ?? line.text), config) || normalizeWithoutNoise(line.label),
        amount: cents(amount),
        ...(quantity != null && { quantity }),
        ...(options.uncertain && { amountUncertain: true }),
        ...(options.isDiscount && { isDiscount: true }),
      },
      extra: options.extra ?? [],
    })
  }

  for (const line of read) {
    if (line.role === 'total' || (line.role === 'summary' && line.amount != null && drafts.length > 0)) {
      // Payment, VAT and club lines follow the total; none of them are purchases
      if (drafts.length > 0 && line.amount != null) break
      waiting = null
      adjacent = false
      continue
    }

    if (line.role === 'subtotal') {
      afterSubtotal = drafts.length > 0
      waiting = null
      adjacent = false
      continue
    }

    if (line.role === 'detail') {
      const detail = readDetail(line.text)
      if (waiting) {
        const amounts = extractAmountMatches(line.text)
        const amount = amounts.length > 1 || !detail ? line.amount : detail.quantity * detail.unitPrice
        if (amount != null && amount > 0) {
          const quantity = detail && close(detail.quantity * detail.unitPrice, amount) && detail.quantity !== 1 ? detail.quantity : undefined
          add(waiting, amount, { quantity: quantity ?? impliedQuantity(amounts), extra: [line.shown], uncertain: line.uncertain })
          waiting = null
          adjacent = true
        }
        continue
      }
      const previous = adjacent ? drafts.at(-1) : undefined
      if (detail && previous && close(detail.quantity * detail.unitPrice, previous.item.amount)) {
        if (detail.quantity !== 1) previous.item.quantity = detail.quantity
        previous.extra.push(line.shown)
      } else if (detail) {
        ahead = { ...detail, shown: line.shown }
      }
      continue
    }

    if (line.role === 'discount') {
      waiting = null
      const amounts = extractAmountMatches(line.text)
      const newPrice = amounts.length > 1 && amounts.at(-1)!.value > 0 ? amounts.at(-1)!.value : null
      const off = Math.abs(amounts.find((amount) => amount.value < 0)?.value ?? amounts[0]?.value ?? line.amount ?? 0)
      const target = discountTarget(line, drafts, adjacent && !afterSubtotal, off)
      if (target) {
        // "-3,00 15,00" prints the new price as well
        target.item.amount = newPrice != null && close(target.item.amount - off, newPrice) ? newPrice : cents(target.item.amount - off)
        target.extra.push(line.shown)
      } else if (off > 0 && drafts.length > 0) {
        add(line, -off, { isDiscount: true, uncertain: line.uncertain })
        adjacent = false
      }
      continue
    }

    if (line.role === 'return') {
      waiting = null
      if (line.amount != null) add(line, -Math.abs(line.amount), { uncertain: line.uncertain })
      adjacent = false
      continue
    }

    if (line.role !== 'product') {
      waiting = null
      adjacent = false
      continue
    }

    if (line.amount == null) {
      waiting = line
      adjacent = false
      continue
    }
    if (line.amount === 0) continue
    const fits: { quantity: number; unitPrice: number; shown: string } | null = ahead && close(ahead.quantity * ahead.unitPrice, line.amount) ? ahead : null
    add(line, line.amount, {
      ...(fits && { quantity: fits.quantity === 1 ? undefined : fits.quantity, extra: [fits.shown] }),
      uncertain: line.uncertain,
    })
    waiting = null
    ahead = null
    adjacent = true
  }

  const items = drafts.map(({ item, extra }) => ({ ...item, originalText: [item.originalText, ...extra].join(' / ').slice(0, 500) }))
  return withoutRepeatedDiscounts(items, printedTotal)
}

/** "à 25,00 50,00" is two of them. */
function impliedQuantity(amounts: Array<{ value: number }>): number | undefined {
  if (amounts.length < 2 || amounts[0].value <= 0) return undefined
  const quantity = amounts.at(-1)!.value / amounts[0].value
  return quantity > 1 && quantity <= 100 && Math.abs(quantity - Math.round(quantity)) < 0.001 ? Math.round(quantity) : undefined
}

/** The product a discount is on: one it names, else the one just above. Null for the whole receipt. */
function discountTarget(line: Line, drafts: Draft[], adjacent: boolean, off: number): Draft | null {
  const candidates = drafts.filter((draft) => draft.item.amount > 0 && !draft.item.isDiscount && draft.item.amount >= off)
  const names = foldReceiptText(line.label).split(/[^\p{L}]+/u)
    .filter((word) => word.length >= 4 && !DISCOUNT_WORDS.test(word) && word !== 'plus' && word !== 'medlems')
  const named = [...candidates].reverse().find((draft) => {
    const label = foldReceiptText(draft.item.label)
    return names.some((name) => label.includes(name))
  })
  if (named) return named
  const previous = adjacent ? drafts.at(-1) : undefined
  return previous && candidates.includes(previous) ? previous : null
}

/** Drops "Rabat i alt" when the items only add up to the printed total without it. */
function withoutRepeatedDiscounts(items: ReceiptItemLine[], printedTotal: number | null): ReceiptItemLine[] {
  if (printedTotal == null || !items.some((item) => item.isDiscount)) return items
  const sum = (list: ReceiptItemLine[]) => list.reduce((total, item) => total + item.amount, 0)
  if (close(sum(items), printedTotal)) return items
  const without = items.filter((item) => !item.isDiscount)
  return close(sum(without), printedTotal) ? without : items
}
