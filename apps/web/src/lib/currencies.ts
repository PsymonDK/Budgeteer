import type { Currency } from '../api/types'

/**
 * Currencies to offer next to the base currency: those with a rate, since nothing can be saved
 * without one. The entry's current currency stays listed even if it has been disabled since.
 */
export function selectableCurrencies(currencies: Currency[], baseCurrency: string, current: string): { code: string }[] {
  const options: { code: string }[] = currencies.filter((c) => c.code !== baseCurrency && (c.rate !== null || c.code === current))
  if (current && current !== baseCurrency && !options.some((c) => c.code === current)) options.push({ code: current })
  return options
}
