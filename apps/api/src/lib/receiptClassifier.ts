import { Decimal } from '@prisma/client/runtime/client'
import { prisma } from './prisma'
import type { ParsedReceipt, ParsedReceiptLineItem, ReceiptConfidence } from './receiptParser'
import {
  FALLBACK_CLASSIFIER_CONFIG,
  FALLBACK_LOW_VALUE_WORDS,
  FALLBACK_NOISE_TOKENS,
  FALLBACK_OCR_ALIASES,
  parseOcrAlias,
  normalizeReceiptLabel,
  merchantMappingKey,
  receiptWords,
  type ReceiptClassifierConfig,
} from './receiptText'
import { RECEIPT_KINDS, classifyReceiptLabel, isKnownProductWord, receiptSoundKey, withinEdits, type KindKey } from './receiptVocabulary'
import { merchantHints } from './receiptMerchants'
import { receiptLineLabel } from './receiptLines'

// Normalization lives in the pure receiptText module (shared with the seed script)
export { fallbackReceiptClassifierConfig, merchantMappingKey, normalizeReceiptLabel, type ReceiptClassifierConfig } from './receiptText'

interface CategoryCandidate {
  id: string
  name: string
  isSystemWide: boolean
  householdId: string | null
  receiptSubcategories: Array<{ id: string; name: string; isSystemWide: boolean; householdId: string | null }>
}

interface MappingCandidate {
  scopeKey: string
  householdId: string | null
  categoryId: string
  subcategoryId: string | null
  normalizedLabel: string
  merchantKey: string
  hitCount: number
  lastUsedAt: Date
}

interface CategorySuggestion {
  categoryId: string
  subcategoryId?: string | null
  confidence?: ReceiptConfidence
}

// How much of the longer label a shorter learned one must cover to stand for it:
// "organic milk" does for "organic whole milk", "ost" doesn't for "grillpølser ost"
const MIN_LABEL_COVERAGE = 0.6
type ReceiptClassifierTermType = 'NOISE_TOKEN' | 'LOW_VALUE_WORD' | 'OCR_ALIAS'

export async function loadReceiptClassifierConfig(householdId: string): Promise<ReceiptClassifierConfig> {
  const delegate = (prisma as Partial<typeof prisma>).receiptClassifierTerm
  if (!delegate?.findMany) return FALLBACK_CLASSIFIER_CONFIG

  const rows = await delegate.findMany({
    where: {
      OR: [
        { scopeKey: 'system' },
        { scopeKey: householdId },
      ],
    },
    select: { scopeKey: true, termType: true, term: true, isActive: true, source: true },
    orderBy: [{ term: 'asc' }],
  }) as Array<{ scopeKey: string; termType: ReceiptClassifierTermType; term: string; isActive: boolean; source?: string }>

  if (rows.length === 0) return FALLBACK_CLASSIFIER_CONFIG
  const config: ReceiptClassifierConfig = { noiseTokens: new Set(), lowValueWords: new Set(), ocrAliases: new Map() }
  for (const row of rows.sort((a, b) => Number(a.scopeKey !== 'system') - Number(b.scopeKey !== 'system'))) {
    const term = normalizeClassifierTerm(row.term)
    if (!term) continue
    // Earlier versions could learn a product's name as noise, which hid it from every label
    if (row.termType === 'NOISE_TOKEN' && row.source === 'LEARNED' && isKnownProductWord(term)) continue
    if (row.termType === 'OCR_ALIAS') {
      const alias = parseOcrAlias(term)
      if (!alias) continue
      if (row.scopeKey === householdId && !row.isActive) {
        config.ocrAliases.delete(alias.source)
      } else if (row.isActive) {
        config.ocrAliases.set(alias.source, alias.target)
      }
      continue
    }
    const target = row.termType === 'NOISE_TOKEN' ? config.noiseTokens : config.lowValueWords
    if (row.scopeKey === householdId && !row.isActive) {
      target.delete(term)
    } else if (row.isActive) {
      target.add(term)
    }
  }
  if (config.noiseTokens.size === 0) config.noiseTokens = new Set(FALLBACK_NOISE_TOKENS)
  if (config.lowValueWords.size === 0) config.lowValueWords = new Set(FALLBACK_LOW_VALUE_WORDS)
  if (config.ocrAliases.size === 0) config.ocrAliases = new Map(FALLBACK_OCR_ALIASES)
  return config
}

export function correctReceiptOcrText(value: string, config: ReceiptClassifierConfig = FALLBACK_CLASSIFIER_CONFIG): string {
  if (!value || config.ocrAliases.size === 0) return value
  const aliases = [...config.ocrAliases.entries()]
    .filter(([source, target]) => source && target && source !== target)
    .sort((a, b) => b[0].length - a[0].length)

  let corrected = value
  for (const [source, target] of aliases) {
    const sourcePattern = source.split(/\s+/).filter(Boolean).map(escapeRegExp).join('\\s+')
    if (!sourcePattern) continue
    const boundaryPattern = `(^|[^\\p{Letter}\\p{Number}@])(${sourcePattern})(?=$|[^\\p{Letter}\\p{Number}@])`
    corrected = corrected.replace(new RegExp(boundaryPattern, 'giu'), (_match, prefix: string) => `${prefix}${target}`)
  }
  return corrected
}

export async function applyCategorySuggestions(
  receipt: ParsedReceipt,
  householdId: string,
  preloadedConfig: ReceiptClassifierConfig | null = null,
): Promise<ParsedReceipt> {
  if (receipt.lineItems.length === 0) return receipt

  const [categories, classifierConfig] = await Promise.all([
    prisma.category.findMany({
      where: {
        categoryType: 'EXPENSE',
        isActive: true,
        OR: [{ isSystemWide: true }, { householdId }],
      },
      select: {
        id: true,
        name: true,
        isSystemWide: true,
        householdId: true,
        receiptSubcategories: {
          where: { isActive: true, OR: [{ isSystemWide: true }, { householdId }] },
          select: { id: true, name: true, isSystemWide: true, householdId: true },
          orderBy: [{ isSystemWide: 'desc' }, { name: 'asc' }],
        },
      },
    }),
    preloadedConfig ?? loadReceiptClassifierConfig(householdId),
  ])

  const normalizedItems = receipt.lineItems.map((item) => ({
    ...item,
    normalizedLabel: normalizeReceiptLabel(item.label, classifierConfig) || item.normalizedLabel,
  }))
  const rawMappings = await loadMappingCandidates(householdId, normalizedItems.map((item) => item.normalizedLabel))
  const mappings = rawMappings.filter((mapping) => isValidSuggestion(mapping, categories))
  const merchantKey = merchantMappingKey(receipt.merchantName, classifierConfig)
  const firstPassItems = categorizeDiscounts(
    normalizedItems.map((item) => classifyWithoutAi(item, receipt.merchantName, merchantKey, categories, mappings)),
  )
  const aiIndexes = firstPassItems
    .map((item, index) => (!item.categoryId ? index : -1))
    .filter((index) => index >= 0)

  if (aiIndexes.length === 0) {
    return { ...receipt, lineItems: firstPassItems }
  }

  try {
    const aiSuggestions = await classifyWithLocalAi(receipt, firstPassItems, aiIndexes, categories)
    if (aiSuggestions.size === 0) return { ...receipt, lineItems: firstPassItems }

    const withAi = firstPassItems.map((item, index) => {
      if (item.categoryId) return item
      const suggestion = aiSuggestions.get(index)
      return suggestion ? { ...item, ...suggestion } : item
    })
    return { ...receipt, lineItems: withAi }
  } catch (err) {
    return {
      ...receipt,
      notes: [...receipt.notes, err instanceof Error ? err.message : 'Local AI receipt categorization failed.'],
      lineItems: firstPassItems,
    }
  }
}

const MAPPING_SELECT = { scopeKey: true, householdId: true, categoryId: true, subcategoryId: true, normalizedLabel: true, merchantKey: true, hitCount: true, lastUsedAt: true } as const
const FUZZY_POOL_PER_SCOPE = 2000

/**
 * Mappings to classify a receipt with: every exact match for its labels (no cap),
 * plus the most-used mappings of the household and the system defaults as fuzzy
 * candidates, capped per scope. One shared cap used to let a large system set push
 * all of a household's own mappings out.
 */
async function loadMappingCandidates(householdId: string, labels: string[]) {
  const scopes = { OR: [{ scopeKey: 'system' }, { scopeKey: householdId }] }
  const byUsage = [{ hitCount: 'desc' as const }, { lastUsedAt: 'desc' as const }]
  const [exact, householdPool, systemPool] = await Promise.all([
    prisma.receiptCategoryMapping.findMany({ where: { ...scopes, normalizedLabel: { in: [...new Set(labels.filter(Boolean))] } }, select: MAPPING_SELECT }),
    prisma.receiptCategoryMapping.findMany({ where: { scopeKey: householdId }, select: MAPPING_SELECT, orderBy: byUsage, take: FUZZY_POOL_PER_SCOPE }),
    prisma.receiptCategoryMapping.findMany({ where: { scopeKey: 'system' }, select: MAPPING_SELECT, orderBy: byUsage, take: FUZZY_POOL_PER_SCOPE }),
  ])
  const seen = new Set<string>()
  return [...exact, ...householdPool, ...systemPool].filter((mapping) => {
    const key = `${mapping.scopeKey}|${mapping.normalizedLabel}|${mapping.merchantKey}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export async function learnReceiptMappings(args: {
  householdId: string
  merchantName?: string | null
  items: Array<{ originalText?: string; label?: string; normalizedLabel: string; categoryId?: string | null; subcategoryId?: string | null; isIgnored?: boolean; confidence?: ReceiptConfidence }>
  learnTerms?: boolean
}) {
  const classifierConfig = await loadReceiptClassifierConfig(args.householdId)
  const merchantKey = merchantMappingKey(args.merchantName, classifierConfig)
  const usable = args.items.filter((item) => item.categoryId && !item.isIgnored && item.normalizedLabel)

  // A renamed line is learned under both names: the next receipt has the shop's name again
  const learned = new Map<string, (typeof usable)[number]>()
  for (const item of usable) {
    const printed = item.originalText ? normalizeReceiptLabel(receiptLineLabel(item.originalText), classifierConfig) : ''
    if (printed) learned.set(printed, item)
  }
  for (const item of usable) learned.set(item.normalizedLabel, item)

  for (const [normalizedLabel, item] of learned) {
    await prisma.receiptCategoryMapping.upsert({
      where: { scopeKey_normalizedLabel_merchantKey: { scopeKey: args.householdId, normalizedLabel, merchantKey } },
      create: {
        scopeKey: args.householdId,
        householdId: args.householdId,
        normalizedLabel,
        merchantKey,
        categoryId: item.categoryId!,
        subcategoryId: item.subcategoryId ?? null,
        confidence: new Decimal(1),
      },
      update: {
        categoryId: item.categoryId!,
        subcategoryId: item.subcategoryId ?? null,
        hitCount: { increment: 1 },
        confidence: new Decimal(1),
        lastUsedAt: new Date(),
      },
    })
  }

  // Correcting one line of a receipt that already taught its words must not count them again
  if (args.learnTerms === false) return
  await learnReceiptClassifierTerms(args.householdId, args.items, classifierConfig)
}

function classifyWithoutAi(
  item: ParsedReceiptLineItem,
  merchantName: string | null | undefined,
  merchantKey: string,
  categories: CategoryCandidate[],
  mappings: MappingCandidate[],
): ParsedReceiptLineItem {
  // An amount that had to be guessed stays marked for review however sure the category is
  const withConfidence = (confidence: ReceiptConfidence) => (item.amountUncertain ? 'LOW' as const : confidence)
  const exact = findBestExactMapping(item.normalizedLabel, mappings, (mapping) => mapping.merchantKey === merchantKey)
    ?? findBestExactMapping(item.normalizedLabel, mappings)
  if (exact) return { ...item, ...mappingToSuggestion(exact), confidence: withConfidence(bumpConfidence(item.confidence)) }

  const similar = findSimilarMapping(item.normalizedLabel, merchantKey, mappings.filter((mapping) => mapping.scopeKey !== 'system'))
    ?? findSimilarMapping(item.normalizedLabel, merchantKey, mappings.filter((mapping) => mapping.scopeKey === 'system'), 1)
  if (similar) return { ...item, ...mappingToSuggestion(similar.mapping), confidence: withConfidence(similar.confidence) }

  const suggestion = suggestCategory(item.normalizedLabel, merchantName, categories)
  return suggestion ? { ...item, ...suggestion, confidence: withConfidence(suggestion.confidence ?? item.confidence) } : item
}

/** The household's own mapping before a system one; among several, the latest choice wins. */
function findBestExactMapping(
  label: string,
  mappings: MappingCandidate[],
  predicate: (mapping: MappingCandidate) => boolean = () => true,
): MappingCandidate | undefined {
  return mappings
    .filter((mapping) => mapping.normalizedLabel === label && predicate(mapping))
    .sort((a, b) => Number(a.scopeKey === 'system') - Number(b.scopeKey === 'system') || b.lastUsedAt.getTime() - a.lastUsedAt.getTime())[0]
}

/**
 * A learned label that names the same product: the same words, give or take letters OCR
 * misread, or a few words more or less. Sharing one word isn't enough: "hakket oksekød"
 * says nothing about "hakkede tomater". The system's general words ("peber") only count
 * when all of the label matches, since the vocabulary knows more of them.
 */
function findSimilarMapping(label: string, merchantKey: string, mappings: MappingCandidate[], minCoverage = MIN_LABEL_COVERAGE) {
  const words = label.split(' ').filter(Boolean)
  let best: { mapping: MappingCandidate; coverage: number; sameMerchant: boolean } | null = null
  for (const mapping of mappings) {
    if (mapping.normalizedLabel === label) continue
    const coverage = labelCoverage(words, mapping.normalizedLabel.split(' ').filter(Boolean))
    if (coverage < minCoverage) continue
    const sameMerchant = Boolean(mapping.merchantKey) && mapping.merchantKey === merchantKey
    if (!best
      || coverage > best.coverage
      || (coverage === best.coverage && (Number(sameMerchant) - Number(best.sameMerchant) || mapping.hitCount - best.mapping.hitCount) > 0)) {
      best = { mapping, coverage, sameMerchant }
    }
  }
  if (!best) return null
  return { mapping: best.mapping, confidence: best.sameMerchant || best.coverage === 1 ? 'HIGH' as const : 'MEDIUM' as const }
}

/** Share of the longer label the shorter one covers, or 0 unless all its words are in it. */
export function labelCoverage(a: string[], b: string[]): number {
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a]
  if (shorter.length === 0) return 0
  const left = [...longer]
  for (const word of shorter) {
    const at = left.findIndex((candidate) => sameWord(word, candidate))
    if (at < 0) return 0
    left.splice(at, 1)
  }
  const length = (list: string[]) => list.reduce((sum, word) => sum + word.length, 0)
  return 1 - (length(left) / length(longer))
}

/** Equal, or one read wrongly by OCR; two different products a letter apart are not. */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true
  if (a.length < 4 || b.length < 4) return false
  const [soundA, soundB] = [receiptSoundKey(a), receiptSoundKey(b)]
  if (soundA === soundB) return true
  if (a.length < 5 || b.length < 5 || (isKnownProductWord(a) && isKnownProductWord(b))) return false
  return withinEdits(soundA, soundB, Math.min(a.length, b.length) >= 9 ? 2 : 1)
}

/** A discount on the whole receipt goes where most of the money on it went. */
function categorizeDiscounts(items: ParsedReceiptLineItem[]): ParsedReceiptLineItem[] {
  if (!items.some((item) => item.isDiscount)) return items
  const spent = new Map<string | null, number>()
  for (const item of items) {
    const category = item.categoryId ?? null
    if (!item.isDiscount) spent.set(category, (spent.get(category) ?? 0) + item.amount)
  }
  const top = [...spent].sort((a, b) => b[1] - a[1])[0]?.[0]
  return items.map((item) => (item.isDiscount ? { ...item, categoryId: top ?? null, subcategoryId: null } : item))
}

async function classifyWithLocalAi(
  receipt: ParsedReceipt,
  lineItems: ParsedReceiptLineItem[],
  aiIndexes: number[],
  categories: CategoryCandidate[],
): Promise<Map<number, CategorySuggestion>> {
  if (process.env.RECEIPT_AI_CATEGORIZE !== 'true') return new Map()
  const baseUrl = process.env.LOCAL_AI_BASE_URL
  const model = process.env.LOCAL_AI_MODEL
  if (!baseUrl || !model) return new Map()

  const url = new URL(baseUrl)
  if (!isAllowedLocalAiHost(url.hostname)) {
    throw new Error('LOCAL_AI_BASE_URL must point to a local/self-hosted model endpoint')
  }

  const categoryChoices = categories.map((category) => ({
    id: category.id,
    name: category.name,
    subcategories: category.receiptSubcategories.map((subcategory) => ({ id: subcategory.id, name: subcategory.name })),
  }))
  const items = aiIndexes.map((index) => ({
    index,
    label: lineItems[index].label,
    normalizedLabel: lineItems[index].normalizedLabel,
    amount: lineItems[index].amount,
  }))
  const prompt = [
    'Classify receipt line items into the provided Budgeteer expense categories.',
    'Return JSON only. Choose only categoryId and subcategoryId values from the allowed list. Use null when no safe match exists.',
    'Do not create categories. Do not change labels, amounts, totals, dates, or merchant values.',
    `Merchant: ${receipt.merchantName ?? 'Unknown'}`,
    `Allowed categories: ${JSON.stringify(categoryChoices)}`,
    `Line items: ${JSON.stringify(items)}`,
  ].join('\n\n')

  const payload = {
    model,
    prompt,
    stream: false,
    format: {
      type: 'object',
      additionalProperties: false,
      properties: {
        suggestions: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            properties: {
              index: { type: 'number' },
              categoryId: { anyOf: [{ type: 'string' }, { type: 'null' }] },
              subcategoryId: { anyOf: [{ type: 'string' }, { type: 'null' }] },
              confidence: { type: 'number' },
            },
            required: ['index', 'categoryId', 'subcategoryId', 'confidence'],
          },
        },
      },
      required: ['suggestions'],
    },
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
    if (!response.ok) throw new Error(`Local AI categorizer failed with ${response.status}`)
    const data = await response.json() as { response?: string }
    if (!data.response) return new Map()
    return normalizeAiSuggestions(data.response, aiIndexes, categories)
  } finally {
    clearTimeout(timeout)
  }
}

function normalizeAiSuggestions(rawJson: string, aiIndexes: number[], categories: CategoryCandidate[]): Map<number, CategorySuggestion> {
  const parsed = JSON.parse(rawJson) as { suggestions?: unknown }
  const allowedIndexes = new Set(aiIndexes)
  const suggestions = new Map<number, CategorySuggestion>()
  if (!Array.isArray(parsed.suggestions)) return suggestions

  for (const raw of parsed.suggestions) {
    if (!raw || typeof raw !== 'object') continue
    const candidate = raw as { index?: unknown; categoryId?: unknown; subcategoryId?: unknown; confidence?: unknown }
    const index = typeof candidate.index === 'number' ? candidate.index : Number(candidate.index)
    if (!Number.isInteger(index) || !allowedIndexes.has(index)) continue

    const confidenceScore = typeof candidate.confidence === 'number' ? candidate.confidence : Number(candidate.confidence)
    if (!Number.isFinite(confidenceScore) || confidenceScore < 0.6) continue
    const categoryId = typeof candidate.categoryId === 'string' ? candidate.categoryId : null
    const subcategoryId = typeof candidate.subcategoryId === 'string' ? candidate.subcategoryId : null
    if (!categoryId) continue

    const suggestion = { categoryId, subcategoryId, confidence: confidenceScore >= 0.85 ? 'HIGH' as const : 'MEDIUM' as const }
    if (isValidSuggestion(suggestion, categories)) {
      suggestions.set(index, suggestion)
    }
  }
  return suggestions
}

function isValidSuggestion(
  suggestion: { scopeKey?: string; categoryId: string; subcategoryId?: string | null },
  categories: CategoryCandidate[],
): boolean {
  const category = categories.find((candidate) => candidate.id === suggestion.categoryId)
  if (!category) return false
  const isGlobal = suggestion.scopeKey === 'system'
  if (isGlobal && !category.isSystemWide) return false
  if (!suggestion.subcategoryId) return true
  const subcategory = category.receiptSubcategories.find((candidate) => candidate.id === suggestion.subcategoryId)
  if (!subcategory) return false
  return !isGlobal || subcategory.isSystemWide
}

function mappingToSuggestion(mapping: MappingCandidate): CategorySuggestion {
  return { categoryId: mapping.categoryId, subcategoryId: mapping.subcategoryId }
}

/** What the label says the product is, else what this merchant mostly sells (to review). */
export function suggestCategory(
  label: string,
  merchantName: string | null | undefined,
  categories: CategoryCandidate[],
): CategorySuggestion | null {
  const hints = merchantHints(merchantName)
  if (hints.always) return resolveKind(hints.always, categories, 'MEDIUM')
  const found = classifyReceiptLabel(label)
  if (found) {
    const suggestion = resolveKind(found.kind, categories, found.certain ? 'MEDIUM' : 'LOW')
    if (suggestion) return suggestion
  }
  return hints.usually ? resolveKind(hints.usually, categories, 'LOW') : null
}

/** The household's category for a kind of product; a subcategory's full name wins over part of one. */
function resolveKind(kindKey: KindKey, categories: CategoryCandidate[], confidence: ReceiptConfidence): CategorySuggestion | null {
  const kind = RECEIPT_KINDS[kindKey]
  const category = firstMatch(kind.categories, (name) => categories.find((candidate) => candidate.name.toLowerCase().includes(name)))
  if (!category) return null
  const subcategory = firstMatch(kind.subcategories, (name) =>
    category.receiptSubcategories.find((candidate) => candidate.name.toLowerCase() === name)
      ?? category.receiptSubcategories.find((candidate) => new RegExp(`\\b${name}`, 'i').test(candidate.name)))
  return { categoryId: category.id, subcategoryId: subcategory?.id ?? null, confidence }
}

function firstMatch<T>(names: string[], find: (name: string) => T | undefined): T | undefined {
  for (const name of names) {
    const found = find(name)
    if (found) return found
  }
  return undefined
}

type LearnItem = { originalText?: string; label?: string; normalizedLabel: string; isIgnored?: boolean }

/**
 * Classifier terms a confirmed receipt suggests. Noise tokens are OCR words the user
 * trimmed away, taken only from lines that were trimmed rather than renamed (every
 * kept word appears in the OCR text): a renamed line ("KYLLINGEBRYST" → "Chicken
 * breast") says nothing about noise, and learning from it used to make real product
 * names vanish from later receipts. Ignored lines suggest their whole label as a line to skip.
 */
export function classifierTermCandidates(items: LearnItem[], classifierConfig: ReceiptClassifierConfig): { noise: Set<string>; lowValue: Set<string> } {
  const noise = new Set<string>()
  const lowValue = new Set<string>()
  const ocrAliasSourceTokens = new Set(
    [...classifierConfig.ocrAliases.keys()].flatMap((source) => tokenizeClassifierTerms(source)),
  )
  for (const item of items) {
    const sourceTokens = tokenizeClassifierTerms(item.originalText || item.label || item.normalizedLabel)
    const normalizedTokens = new Set(tokenizeClassifierTerms(item.normalizedLabel))
    if (item.isIgnored) {
      // The whole label, never its words: ignoring "arla gavekort" must not hide Arla's milk
      const label = [...normalizedTokens].join(' ')
      if (label && !classifierConfig.lowValueWords.has(label)) lowValue.add(label)
    }
    const sourceSet = new Set(sourceTokens)
    const trimmedNotRenamed = normalizedTokens.size > 0 && [...normalizedTokens].every((token) => sourceSet.has(token))
    if (!trimmedNotRenamed) continue
    for (const token of sourceTokens) {
      if (normalizedTokens.has(token) || classifierConfig.noiseTokens.has(token) || classifierConfig.lowValueWords.has(token)) continue
      // A product's name is never noise, also when it was trimmed from this line
      if (!ocrAliasSourceTokens.has(token) && !isKnownProductWord(token)) noise.add(token)
    }
  }
  return { noise, lowValue }
}

async function learnReceiptClassifierTerms(householdId: string, items: LearnItem[], classifierConfig: ReceiptClassifierConfig) {
  const { noise, lowValue } = classifierTermCandidates(items, classifierConfig)
  await Promise.all([
    ...[...noise].map((term) => observeClassifierTerm(householdId, 'NOISE_TOKEN', term, 3)),
    ...[...lowValue].map((term) => observeClassifierTerm(householdId, 'LOW_VALUE_WORD', term, 3)),
  ])
}

async function observeClassifierTerm(householdId: string, termType: ReceiptClassifierTermType, rawTerm: string, activationThreshold: number) {
  const term = normalizeClassifierTerm(rawTerm)
  const delegate = (prisma as Partial<typeof prisma>).receiptClassifierTerm
  if (!term || !delegate?.upsert) return
  await delegate.upsert({
    where: { scopeKey_termType_term: { scopeKey: householdId, termType, term } },
    create: {
      scopeKey: householdId,
      householdId,
      termType,
      term,
      isActive: false,
      source: 'LEARNED',
      hitCount: 1,
      lastSeenAt: new Date(),
    },
    update: {
      hitCount: { increment: 1 },
      lastSeenAt: new Date(),
    },
  })
  await delegate.updateMany({
    where: { scopeKey: householdId, termType, term, hitCount: { gte: activationThreshold } },
    data: { isActive: true },
  })
}

function tokenizeClassifierTerms(value: string): string[] {
  return receiptWords(value)
    .map(normalizeClassifierTerm)
    .filter((term): term is string => Boolean(term))
}

function normalizeClassifierTerm(value: string): string | null {
  const term = value.trim().toLowerCase()
  if (!term || term.length < 2 || term.length > 80) return null
  if (/^\d+$/.test(term)) return null
  return term
}



function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function bumpConfidence(confidence: ReceiptConfidence): ReceiptConfidence {
  return confidence === 'LOW' ? 'MEDIUM' : 'HIGH'
}

export function isAllowedLocalAiHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname === '::1' ||
    hostname === '[::1]' ||
    hostname === 'host.docker.internal' ||
    hostname === 'ollama' ||
    hostname === 'local-ai' ||
    hostname === 'localai' ||
    hostname.endsWith('.local')
  )
}
