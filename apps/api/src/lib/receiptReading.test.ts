import { describe, expect, it, vi } from 'vitest'

vi.mock('./prisma', () => ({ prisma: {}, notDeleted: { deletedAt: null }, includingTrashed: { deletedAt: undefined } }))

import { normalizeReceiptLabel, parseReceiptText } from './receiptParser'
import { readReceiptItems, receiptLineLabel, splitReceiptLines } from './receiptLines'
import { RECEIPT_KINDS, classifyReceiptLabel } from './receiptVocabulary'
import { EXAMPLE_LABELS, EXAMPLE_RECEIPTS } from './receiptExamples.fixture'

const read = (...lines: string[]) => readReceiptItems(lines).map((item) => [item.label, item.amount, item.quantity])

describe('whole receipts', () => {
  it.each(EXAMPLE_RECEIPTS.map((receipt) => [receipt.name, receipt] as const))('reads %s', (_name, expected) => {
    const receipt = parseReceiptText({ rawText: expected.text, fallbackCurrency: 'DKK' })
    expect(receipt.lineItems.map((item) => [item.label.replace(/\s+/g, ' '), item.amount]))
      .toEqual(expected.items.map(([label, amount]) => [label.replace(/\s+/g, ' '), amount]))
    expect(receipt).toMatchObject({ merchantName: expected.merchant, purchaseDate: expected.date, totalAmount: expected.total, confidence: 'HIGH' })
  })
})

describe('product names', () => {
  it('knows what the example products are', () => {
    const wrong: string[] = []
    for (const [subcategories, labels] of Object.entries(EXAMPLE_LABELS)) {
      for (const label of labels) {
        const found = classifyReceiptLabel(normalizeReceiptLabel(label))
        const name = found ? RECEIPT_KINDS[found.kind].subcategories[0] : 'nothing'
        if (!subcategories.toLowerCase().split('/').includes(name)) wrong.push(`${label}: ${name}, not ${subcategories}`)
      }
    }
    expect(wrong).toEqual([])
  })

  it.each([
    ['makrel i tomat', 'fish'],
    ['torskefilet', 'fish'],
    ['jordbærmarmelade', 'condiments'],
    ['grillpølser ost', 'meat'],
    ['hindbær skyr', 'dairy'],
    ['maelk', 'dairy'],
    ['kyl1ing', 'meat'],
    ['solsikkerugbrod', 'bakery'],
    ['lime', 'fruit'],
  ])('reads %s as %s', (label, kind) => {
    expect(classifyReceiptLabel(label)?.kind).toBe(kind)
  })

  it('says nothing about words it does not know', () => {
    expect(classifyReceiptLabel('xyzzy')).toBeNull()
  })
})

describe('receipt lines', () => {
  it.each([
    ['a wide gap after a price', `KAFFE 10,00${' '.repeat(5000)}foo bar`],
    ['a wide gap after a quantity', `2 x 10,00${' '.repeat(5000)}1`],
    ['tabs', `a${'\t'.repeat(5000)}b`],
    ['a long row of marks', '!@'.repeat(5000)],
    ['a long number', '1'.repeat(5000)],
  ])('reads %s without stalling', (_name, line) => {
    const started = performance.now()
    readReceiptItems(splitReceiptLines(`${line}\nTOTAL 10,00`))
    receiptLineLabel(line)
    expect(performance.now() - started).toBeLessThan(1000)
  })

  it('gives a discount to the product it is under, or the one it names', () => {
    expect(read('KAFFE 50,00', 'RABAT -10,00', 'MÆLK 12,00')).toEqual([['KAFFE', 40, undefined], ['MÆLK', 12, undefined]])
    expect(read('KAFFE 50,00', 'MÆLK 12,00', 'RABAT KAFFE -10,00')).toEqual([['KAFFE', 40, undefined], ['MÆLK', 12, undefined]])
  })

  it('keeps bottle returns as money back', () => {
    expect(read('MÆLK 12,00', 'PANT RETUR -24,00')).toEqual([['MÆLK', 12, undefined], ['PANT RETUR', -24, undefined]])
  })

  it('reads quantities above or below the product', () => {
    expect(read('BANANER 18,00', '9 x 2,00')).toEqual([['BANANER', 18, 9]])
    expect(read('2 STK A 14,50', 'JUICE 29,00')).toEqual([['JUICE', 29, 2]])
    expect(read('365 MÆLK 9,95')).toEqual([['365 MÆLK', 9.95, undefined]])
    expect(read('JUICE', '2 x 14,50')).toEqual([['JUICE', 29, 2]])
  })

  it('stops at the total and skips payment lines, but not products named like them', () => {
    expect(read('KORT PASTA 15,00', 'TOTAL 15,00', 'POINT OPTJENT 1,50', 'KAFFE 20,00')).toEqual([['KORT PASTA', 15, undefined]])
  })

  it('drops a discount summary that is already in the prices', () => {
    const items = readReceiptItems(['KAFFE 50,00', 'RABAT -10,00', 'MÆLK 12,00', 'SUBTOTAL 52,00', 'RABAT I ALT -10,00'], undefined, undefined, 52)
    expect(items.map((item) => item.amount)).toEqual([40, 12])
  })

  it('marks an amount with a stray digit as uncertain', () => {
    expect(readReceiptItems(['PANT 6,009'])[0]).toMatchObject({ amount: 6, amountUncertain: true })
  })

  it('finds the printed name in a stored line', () => {
    expect(receiptLineLabel('5700426012345 ARLA MÆLK 13,50 / RABAT -1,00')).toBe('ARLA MÆLK')
  })
})
