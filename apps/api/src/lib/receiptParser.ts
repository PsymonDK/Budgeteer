import { BASE_CURRENCY } from './currency'
import {
  applyCategorySuggestions,
  fallbackReceiptClassifierConfig,
  isAllowedLocalAiHost,
  loadReceiptClassifierConfig,
  normalizeReceiptLabel,
  type ReceiptClassifierConfig,
} from './receiptClassifier'
import { extractAmountMatches } from './receiptAmounts'
import { readReceiptItems, splitReceiptLines } from './receiptLines'
import { findKnownMerchant } from './receiptMerchants'
import { foldReceiptText, receiptWords } from './receiptText'

export { extractAmountMatches, parseAmountToken } from './receiptAmounts'
export {
  applyCategorySuggestions,
  correctReceiptOcrText,
  fallbackReceiptClassifierConfig,
  isAllowedLocalAiHost,
  learnReceiptMappings,
  loadReceiptClassifierConfig,
  merchantMappingKey,
  normalizeReceiptLabel,
  suggestCategory,
} from './receiptClassifier'

export type ReceiptConfidence = 'LOW' | 'MEDIUM' | 'HIGH'

export interface ReceiptParseInput {
  rawText?: string
  displayRawText?: string
  fileBase64?: string
  mimeType?: 'application/pdf' | 'image/png' | 'image/jpeg'
  fileName?: string
  fallbackCurrency?: string
}

export interface ParsedReceiptLineItem {
  originalText: string
  label: string
  normalizedLabel: string
  quantity?: number
  amount: number
  confidence: ReceiptConfidence
  categoryId?: string | null
  subcategoryId?: string | null
  /** The amount was hard to read, so the line stays marked for review. */
  amountUncertain?: boolean
  /** A discount on the whole receipt rather than on one product. */
  isDiscount?: boolean
}

export interface ParsedReceipt {
  merchantName?: string | null
  purchaseDate?: string | null
  totalAmount?: number | null
  taxAmount?: number | null
  feeAmount?: number | null
  currencyCode: string
  confidence: ReceiptConfidence
  notes: string[]
  lineItems: ParsedReceiptLineItem[]
}

export async function parseReceipt(
  input: ReceiptParseInput,
  householdId: string,
  // Callers that already loaded the household's classifier config pass it in
  classifierConfig: ReceiptClassifierConfig | null = null,
): Promise<ParsedReceipt> {
  classifierConfig ??= await loadReceiptClassifierConfig(householdId)
  let localAi: ParsedReceipt | null = null
  let localAiNote: string | null = null
  try {
    localAi = await parseWithLocalAi(input, classifierConfig)
  } catch (err) {
    localAiNote = err instanceof Error ? err.message : 'Local AI receipt enhancement failed.'
  }

  const deterministic = parseReceiptText(input, classifierConfig)
  const parsed = localAi ? mergeAiParse(localAi, deterministic) : deterministic
  if (localAiNote) {
    parsed.notes = [...parsed.notes, localAiNote]
  }
  return applyCategorySuggestions(parsed, householdId, classifierConfig)
}

/**
 * Combines a local-AI parse with the deterministic one: the AI's values win where it
 * produced something usable, otherwise the regex parse fills in. An AI reply without
 * line items (or an empty object) no longer wipes the detected lines.
 */
export function mergeAiParse(ai: ParsedReceipt, deterministic: ParsedReceipt): ParsedReceipt {
  const useAiLines = ai.lineItems.length > 0
  return {
    merchantName: ai.merchantName || deterministic.merchantName,
    purchaseDate: normalizeIsoDate(ai.purchaseDate) ?? deterministic.purchaseDate,
    totalAmount: ai.totalAmount ?? deterministic.totalAmount,
    taxAmount: ai.taxAmount ?? deterministic.taxAmount,
    feeAmount: ai.feeAmount ?? deterministic.feeAmount,
    currencyCode: ai.currencyCode || deterministic.currencyCode,
    confidence: useAiLines ? ai.confidence : deterministic.confidence,
    notes: [...deterministic.notes.filter(() => !useAiLines), ...ai.notes],
    lineItems: useAiLines ? ai.lineItems : deterministic.lineItems,
  }
}

export function parseReceiptText(input: ReceiptParseInput, classifierConfig?: ReceiptClassifierConfig): ParsedReceipt {
  const effectiveClassifierConfig = classifierConfig ?? fallbackReceiptClassifierConfig()
  const rawText = input.rawText?.trim() ?? ''
  const fallbackCurrency = normalizeCurrency(input.fallbackCurrency) ?? BASE_CURRENCY
  if (!rawText) {
    return {
      merchantName: input.fileName ? input.fileName.replace(/\.[^.]+$/, '') : null,
      purchaseDate: null,
      totalAmount: null,
      taxAmount: null,
      feeAmount: null,
      currencyCode: fallbackCurrency,
      confidence: 'LOW',
      notes: ['No receipt text was available from server-side OCR or local AI. Review the stored receipt manually.'],
      lineItems: [],
    }
  }

  const lines = splitReceiptLines(rawText)
  const displayLines = input.displayRawText?.trim()
    ? splitReceiptLines(input.displayRawText)
    : lines

  const merchantName = inferMerchant(lines)
  const purchaseDate = inferDate(lines)
  const currencyCode = inferCurrency(rawText) ?? fallbackCurrency
  const totalAmount = inferTotal(lines)
  const taxAmount = inferAmountByKeywords(lines, ['tax', 'vat', 'moms', 'momsen', 'momsbeløb'])
  const feeAmount = inferAmountByKeywords(lines.filter((line) => !/uden\s+gebyr/i.test(line)), ['fee', 'gebyr'])
  const lineItems = readReceiptItems(lines, effectiveClassifierConfig, displayLines, totalAmount)
    .map((item): ParsedReceiptLineItem => ({ ...item, confidence: item.amountUncertain ? 'LOW' : 'MEDIUM' }))
  const itemSum = lineItems.reduce((sum, item) => sum + item.amount, 0)
  const addsUp = totalAmount != null && Math.abs(itemSum - totalAmount) < 0.03

  return {
    merchantName,
    purchaseDate,
    totalAmount,
    taxAmount,
    feeAmount,
    currencyCode,
    confidence: lineItems.length === 0 ? 'LOW' : addsUp ? 'HIGH' : 'MEDIUM',
    notes: lineItems.length > 0 ? [] : ['No line items were detected. Review the OCR text manually before confirming.'],
    lineItems,
  }
}

async function parseWithLocalAi(input: ReceiptParseInput, classifierConfig: ReceiptClassifierConfig): Promise<ParsedReceipt | null> {
  const baseUrl = process.env.LOCAL_AI_BASE_URL
  const model = process.env.LOCAL_AI_MODEL
  if (!baseUrl || !model) return null

  const url = new URL(baseUrl)
  if (!isAllowedLocalAiHost(url.hostname)) {
    throw new Error('LOCAL_AI_BASE_URL must point to a local/self-hosted model endpoint')
  }

  const prompt = [
    'Extract this receipt into JSON only.',
    'Do not infer categories. Return merchantName, purchaseDate ISO date or null, totalAmount, taxAmount, feeAmount, currencyCode, confidence LOW/MEDIUM/HIGH, notes array, and lineItems.',
    'Each line item must include originalText, label, quantity or null, amount, and confidence LOW/MEDIUM/HIGH.',
    input.rawText ? `Receipt text:\n${input.rawText}` : `Receipt file: ${input.fileName ?? 'uploaded receipt'}`,
  ].join('\n\n')

  const payload: Record<string, unknown> = {
    model,
    prompt,
    stream: false,
    format: 'json',
  }

  if (input.fileBase64 && input.mimeType?.startsWith('image/')) {
    payload.images = [input.fileBase64]
  } else if (!input.rawText) {
    return null
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 30_000)
  try {
    const response = await fetch(new URL('/api/generate', url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    if (!response.ok) throw new Error(`Local AI parser failed with ${response.status}`)
    const data = await response.json() as { response?: string }
    if (!data.response) return null
    const parsed = JSON.parse(data.response) as Partial<ParsedReceipt>
    return normalizeParsedReceipt(parsed, input, classifierConfig)
  } finally {
    clearTimeout(timeout)
  }
}

function normalizeParsedReceipt(parsed: Partial<ParsedReceipt>, input: ReceiptParseInput, classifierConfig?: ReceiptClassifierConfig): ParsedReceipt {
  const lineItems = Array.isArray(parsed.lineItems) ? parsed.lineItems : []
  const fallbackCurrency = normalizeCurrency(input.fallbackCurrency) ?? BASE_CURRENCY
  return {
    merchantName: typeof parsed.merchantName === 'string' ? parsed.merchantName : null,
    purchaseDate: normalizeIsoDate(parsed.purchaseDate),
    totalAmount: toNullableNumber(parsed.totalAmount),
    taxAmount: toNullableNumber(parsed.taxAmount),
    feeAmount: toNullableNumber(parsed.feeAmount),
    currencyCode: normalizeCurrency(parsed.currencyCode) ?? inferCurrency(input.rawText ?? '') ?? fallbackCurrency,
    confidence: normalizeConfidence(parsed.confidence),
    notes: Array.isArray(parsed.notes) ? parsed.notes.filter((n): n is string => typeof n === 'string') : [],
    lineItems: lineItems
      .map((item, index): ParsedReceiptLineItem | null => {
        const originalText = String(item.originalText ?? item.label ?? '').trim()
        const label = String(item.label ?? originalText).trim()
        const amount = toNullableNumber(item.amount)
        if (!label || amount == null) return null
        const parsedItem: ParsedReceiptLineItem = {
          originalText: originalText || label,
          label,
          normalizedLabel: normalizeReceiptLabel(label, classifierConfig),
          amount,
          confidence: normalizeConfidence(item.confidence, index === 0 ? 'MEDIUM' : 'LOW'),
        }
        const quantity = toNullableNumber(item.quantity)
        if (quantity != null) parsedItem.quantity = quantity
        return parsedItem
      })
      .filter((item): item is ParsedReceiptLineItem => item != null),
  }
}

/** A known chain named near the top, else the first line there that reads like a name. */
export function inferMerchant(lines: string[]): string | null {
  const top = lines.slice(0, 12)
  for (const line of top) {
    const known = findKnownMerchant(line)
    if (known) return known
  }
  const name = top.find((line) => {
    if (extractAmountMatches(line).length > 0 || /\d{2}[./-]\d{2}/.test(line)) return false
    const words = receiptWords(line)
    if (/^(?:velkommen|kvittering|tak|bon|bilag|cvr|tlf|tel|faktura|kopi)$/.test(words[0] ?? '')) return false
    // Specks at the edge of a photo read as a few scattered letters
    return words.some((word) => /\p{L}{4,}/u.test(word)) || /^\p{L}{2,}(?:\s\p{L}{2,})*$/u.test(line)
  })
  return name?.replace(/^[^\p{L}\p{N}]+/u, '').slice(0, 120) || null
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, maj: 5, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, dec: 12 }

export function inferDate(lines: string[]): string | null {
  for (const line of lines) {
    const iso = line.match(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/)
    if (iso) {
      const date = validDate(Number(iso[1]), Number(iso[2]), Number(iso[3]))
      if (date) return date
    }
    const match = line.match(/(?<!\d)(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?!\d)/)
    if (match) {
      const date = validDate(fullYear(match[3]), Number(match[2]), Number(match[1]))
      if (date) return date
    }
    // "6. dec 2026", "6. december 26"
    const named = foldReceiptText(line).match(/(?<!\d)(\d{1,2})\.?\s*(jan|feb|mar|apr|maj|may|jun|jul|aug|sep|okt|oct|nov|dec)\p{L}*\.?\s*(\d{4}|\d{2})(?!\d)/u)
    if (named) {
      const date = validDate(fullYear(named[3]), MONTHS[named[2]], Number(named[1]))
      if (date) return date
    }
  }
  return null
}

function fullYear(value: string): number {
  return Number(value.length === 2 ? `20${value}` : value)
}

const TOTAL_LINE = /(?<!\p{L})(?:total|totalt|i\s?alt|ialt|at\s+betale|til\s+betaling|amount\s+due)(?!\p{L})/iu
const WEAK_TOTAL_LINE = /(?<!\p{L})(?:sum|beløb|belob)(?!\p{L})/iu
const PAYMENT_LINE = /(?<!\p{L})(?:betalingskort|kreditkort|dankort|visa|mastercard|mobilepay|kort|betalt)(?!\p{L})/iu
// "Rabat i alt", "Moms i alt" and "Bonus i alt" are totals of something else
const OTHER_TOTAL = /(?:sub|del)total|moms|vat|(?<!\p{L})tax|rabat|sparet|bonus|point|saldo|i år|byttepenge|tilbage|netto|brutto|%/iu

/** The amount to pay: the total line, trusted more when a payment line has the same amount. */
export function inferTotal(lines: string[]): number | null {
  const votes = new Map<number, number>()
  const vote = (amount: number | null, weight: number) => {
    if (amount != null && amount > 0) votes.set(amount, (votes.get(amount) ?? 0) + weight)
  }
  lines.forEach((line, index) => {
    const text = line.replace(/T0TA[L1I]/gi, 'TOTAL')
    if (OTHER_TOTAL.test(text)) return
    const amount = extractLastAmount(text, { allowSpaceGrouping: true })
    if (TOTAL_LINE.test(text)) {
      const next = lines[index + 1]
      vote(amount ?? (next && !/\p{L}{2}/u.test(next.replace(/dkk|kr/gi, '')) ? extractLastAmount(next, { allowSpaceGrouping: true }) : null), 3)
    } else if (PAYMENT_LINE.test(text)) vote(amount, 2)
    else if (WEAK_TOTAL_LINE.test(text)) vote(amount, 1)
  })
  let best: number | null = null
  for (const [amount, weight] of votes) if (best == null || weight > votes.get(best)!) best = amount
  return best
}

/** YYYY-MM-DD for a real calendar date, or null (31.02 no longer rolls into March). */
function validDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return date.toISOString().slice(0, 10)
}

/** Accepts only a real YYYY-MM-DD date (e.g. from a local AI model). */
export function normalizeIsoDate(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return match ? validDate(Number(match[1]), Number(match[2]), Number(match[3])) : null
}

function inferCurrency(text: string): string | null {
  const explicit = text.match(/\b(DKK|EUR|USD|GBP|SEK|NOK)\b/i)?.[1]
  if (explicit) return explicit.toUpperCase()
  if (/[€]/.test(text)) return 'EUR'
  if (/[$]/.test(text)) return 'USD'
  if (/[£]/.test(text)) return 'GBP'
  if (/\b(?:kr\.?|kroner)\b/i.test(text) && /\b(?:moms|dankort|beløb|gebyr|kvittering|butik)\b/i.test(text)) return 'DKK'
  return null
}

export function inferAmountByKeywords(lines: string[], keywords: string[]): number | null {
  // Whole words only: "fee" must not match "coffee", "sum" not "Sumatra", "tax" not "taxi"
  const alternatives = keywords.map((keyword) => escapeRegExp(keyword).replace(/ /g, '\\s+')).join('|')
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, 'iu')
  for (const line of [...lines].reverse()) {
    if (pattern.test(line)) {
      // Summary lines never carry quantities, so "1 234,50" is safely one amount here
      const amount = extractLastAmount(line, { allowSpaceGrouping: true })
      if (amount != null) return amount
    }
  }
  return null
}

function extractLastAmount(line: string, options: { allowSpaceGrouping?: boolean } = {}): number | null {
  const matches = extractAmountMatches(line, options)
  return matches.length > 0 ? matches[matches.length - 1].value : null
}

function normalizeConfidence(value: unknown, fallback: ReceiptConfidence = 'LOW'): ReceiptConfidence {
  return value === 'HIGH' || value === 'MEDIUM' || value === 'LOW' ? value : fallback
}

function normalizeCurrency(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Z]{3}$/i.test(value) ? value.toUpperCase() : null
}

function toNullableNumber(value: unknown): number | null {
  if (value == null || value === '') return null
  const numeric = typeof value === 'number' ? value : Number(String(value).replace(',', '.'))
  return Number.isFinite(numeric) ? numeric : null
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
