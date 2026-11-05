/** Checks a scrape must pass before it starts, shared by Adam's confirm card and the Start Scrape form.
 *  The backend enforces the market/site rule too; these show the problem before anything is sent. */

// Markets in config/locales.json; each one's country domain is its code (toyota.jp -> JP).
export const MARKETS = ['US', 'CN', 'DE', 'JP'] as const
export const MIN_YEAR = 2010
export const MAX_YEAR = 2028
// The command-line runs that reached 60-85% coverage used these; 16 calls / 6 steps found almost nothing (run 279).
export const SCRAPE_LIMITS = { max_model_calls: 40, max_steps: 15, browser_step_limit: 12 }

export type ScrapeCheck = { brand: string; model: string; year: number; url?: string; market?: string }

export function hostOf(url?: string): string {
  try { return new URL(url || '').hostname } catch { return '' }
}

/** Every reason the scrape should not start; empty when it may. */
export function scrapeProblems({ brand, model, year, url, market }: ScrapeCheck): string[] {
  const problems: string[] = []
  if (!brand?.trim() || !model?.trim()) problems.push('Brand and model are required.')
  else if (brand.trim().toUpperCase() === model.trim().toUpperCase()) problems.push('The model name repeats the brand; give the actual model.')
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) problems.push(`Model year must be between ${MIN_YEAR} and ${MAX_YEAR}.`)
  if (!market) problems.push('Choose the market (US, JP, ...): the seat words the scraper looks for depend on it.')
  else if (!(MARKETS as readonly string[]).includes(market)) problems.push(`Unknown market ${market}; known: ${MARKETS.join(', ')}.`)
  if (url !== undefined) {
    const host = hostOf(url)
    if (!host || !url.startsWith('https://')) problems.push(`The starting page must be a full https:// address (got "${url || 'nothing'}").`)
    const country = host.split('.').pop()?.toUpperCase() ?? ''
    if (market && (MARKETS as readonly string[]).includes(country) && country !== market)
      problems.push(`${host} is a ${country} site but the market is ${market}.`)
  }
  return problems
}
