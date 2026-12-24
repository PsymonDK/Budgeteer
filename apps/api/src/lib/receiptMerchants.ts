// Shops on Danish receipts: one spelling per chain, so a shop's learned products are
// found again whatever the branch or OCR made of its name, and what an unknown line
// from there most likely is.

import { foldReceiptText } from './receiptText'
import type { KindKey } from './receiptVocabulary'

interface KnownMerchant {
  name: string
  pattern: RegExp
  /** What an unrecognized line is, as a guess to review. */
  usually?: KindKey
  /** Everything bought there is this kind unless the label says otherwise. */
  always?: KindKey
  /** An everyday word: only counts when it is the whole line. */
  wholeLine?: boolean
}

const MERCHANTS: KnownMerchant[] = [
  { name: 'Netto', pattern: /netto/, usually: 'groceries' },
  { name: 'Føtex', pattern: /f[øo0]tex|foetex/, usually: 'groceries' },
  { name: 'Bilka', pattern: /bilka(?: ?tog ?o)?/, usually: 'groceries' },
  { name: 'Rema 1000', pattern: /rema(?: ?1[0o]{3})?/, usually: 'groceries' },
  { name: 'Lidl', pattern: /lidl/, usually: 'groceries' },
  { name: 'Aldi', pattern: /aldi/, usually: 'groceries' },
  { name: 'Kvickly', pattern: /kvickly/, usually: 'groceries' },
  { name: 'SuperBrugsen', pattern: /super ?brugsen/, usually: 'groceries' },
  { name: "Dagli'Brugsen", pattern: /dagli ?brugsen/, usually: 'groceries' },
  { name: 'Coop 365', pattern: /(?:coop )?365 ?discount|coop 365/, usually: 'groceries' },
  { name: 'Brugsen', pattern: /(?:lokal)?brugsen/, usually: 'groceries' },
  { name: 'Irma', pattern: /irma/, usually: 'groceries' },
  { name: 'Meny', pattern: /meny/, usually: 'groceries' },
  { name: 'Min Købmand', pattern: /min k[øo]bmand/, usually: 'groceries' },
  { name: 'Let-Køb', pattern: /let k[øo]b/, usually: 'groceries' },
  { name: 'Løvbjerg', pattern: /l[øo]vbjerg/, usually: 'groceries' },
  { name: 'ABC Lavpris', pattern: /abc lavpris/, usually: 'groceries' },
  { name: 'Nemlig.com', pattern: /nemlig(?: com)?/, usually: 'groceries' },
  { name: 'Spar', pattern: /(?:euro)?spar/, usually: 'groceries', wholeLine: true },
  { name: '7-Eleven', pattern: /7 ?eleven/, usually: 'groceries' },
  { name: 'Matas', pattern: /matas/, usually: 'care' },
  { name: 'Normal', pattern: /normal/, usually: 'care', wholeLine: true },
  { name: 'Apotek', pattern: /\S*apotek(?:et)?/, usually: 'pharmacy' },
  { name: 'Silvan', pattern: /silvan/ },
  { name: 'Bauhaus', pattern: /bauhaus/ },
  { name: 'Jem & Fix', pattern: /jem ?(?:og ?|& ?)?fix/ },
  { name: 'Harald Nyborg', pattern: /harald nyborg/ },
  { name: 'IKEA', pattern: /ikea/, usually: 'goods' },
  { name: 'JYSK', pattern: /jysk/, usually: 'goods' },
  { name: 'Søstrene Grene', pattern: /s[øo]strene grene/, usually: 'goods' },
  { name: 'Flying Tiger', pattern: /flying tiger(?: copenhagen)?/, usually: 'goods' },
  { name: 'Plantorama', pattern: /plantorama/, usually: 'flowers' },
  { name: 'Maxi Zoo', pattern: /maxi ?zoo/, usually: 'petsupplies' },
  { name: 'H&M', pattern: /h ?& ?m(?: hennes.*)?/, usually: 'clothing', wholeLine: true },
  { name: 'Bog & idé', pattern: /bog (?:og |& )?ide/, usually: 'books' },
  { name: 'Circle K', pattern: /circle ?k/, usually: 'groceries' },
  { name: 'Q8', pattern: /q8/ },
  { name: 'Shell', pattern: /shell/ },
  { name: 'Uno-X', pattern: /uno ?x/, usually: 'fuel' },
  { name: 'F24', pattern: /f24/, usually: 'fuel' },
  { name: 'INGO', pattern: /ingo/, usually: 'fuel', wholeLine: true },
  { name: 'OK', pattern: /ok(?: benzin| plus)?/, wholeLine: true },
  { name: 'EasyPark', pattern: /easypark/, always: 'parking' },
  { name: 'DSB', pattern: /dsb/, usually: 'transit' },
  { name: "McDonald's", pattern: /mc ?donald ?s?/, always: 'dining' },
  { name: 'Burger King', pattern: /burger king/, always: 'dining' },
  { name: 'Sunset Boulevard', pattern: /sunset boulevard/, always: 'dining' },
  { name: 'Joe & The Juice', pattern: /joe (?:and |& )?the juice/, always: 'dining' },
  { name: 'Espresso House', pattern: /espresso house/, always: 'dining' },
]

const RESTAURANT = /(?<!\p{L})(?:restaurant|restauranten|cafe|cafeen|kaffebar|pizzeria|pizzaria|grill|bistro|brasserie|sushi|spisehus|gasthof|kro|kroen|bodega|bar)(?!\p{L})/u
const GROCER = /(?<!\p{L})(?:supermarked|supermarket|k[øo]bmand|grocery|groceries|dagligvarer|minimarket|market)(?!\p{L})/u
const TAXI = /(?<!\p{L})(?:taxa|taxi|dantaxi)(?!\p{L})/u
const BAKER = /(?<!\p{L})(?:bageri|bageriet|bager|bageren|konditori)(?!\p{L})|lagkagehuset/u

function words(line: string): string {
  return foldReceiptText(line).replace(/[^\p{L}\p{N}&]+/gu, ' ').trim()
}

/** The known chain a line of text names, or null. */
export function findKnownMerchant(line: string): string | null {
  const known = match(line)
  // Each pharmacy has its own name, not a chain's
  return known?.name === 'Apotek' ? line.replace(/^[^\p{L}]+/u, '').trim() : known?.name ?? null
}

function match(line: string): KnownMerchant | undefined {
  const text = words(line)
  if (/^cvr|vat|moms/.test(text)) return undefined
  return MERCHANTS.find(({ pattern, wholeLine }) =>
    new RegExp(wholeLine ? `^(?:${pattern.source})$` : `(?<![\\p{L}\\p{N}])(?:${pattern.source})(?![\\p{L}\\p{N}])`, 'u').test(text))
}

export interface MerchantHints { usually?: KindKey; always?: KindKey }

/** What lines from this merchant are when their label doesn't settle it. */
export function merchantHints(merchantName: string | null | undefined): MerchantHints {
  if (!merchantName) return {}
  const known = match(merchantName)
  if (known) return { usually: known.usually, always: known.always }
  const text = words(merchantName)
  if (RESTAURANT.test(text)) return { always: 'dining' }
  if (TAXI.test(text)) return { always: 'taxi' }
  if (BAKER.test(text)) return { usually: 'bakery' }
  if (GROCER.test(text)) return { usually: 'groceries' }
  return {}
}
