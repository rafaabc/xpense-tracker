// HTTP client for Norevify's monthly total endpoint.
import { z } from 'zod'

const TIMEOUT_MS = 10_000

const monthlyTotalSchema = z.object({
  month: z.string(),
  total: z.number().nonnegative(),
  currency: z.string().length(3),
})

export type MonthlyTotal = z.infer<typeof monthlyTotalSchema>

/** Norevify failed or answered something unusable. */
export class NorevifyError extends Error {}

/** This app is missing its own settings. */
export class NorevifyConfigError extends Error {}

export async function fetchMonthlyTotal(month: string): Promise<MonthlyTotal> {
  const { NOREVIFY_URL, NOREVIFY_TOKEN } = process.env
  if (!NOREVIFY_URL || !NOREVIFY_TOKEN) {
    throw new NorevifyConfigError('NOREVIFY_URL and NOREVIFY_TOKEN must be set')
  }

  const url = new URL('/api/integrations/monthly-total', NOREVIFY_URL)
  url.searchParams.set('month', month)

  let response: Response
  try {
    response = await fetch(url, {
      headers: { authorization: `Bearer ${NOREVIFY_TOKEN}` },
      // A redirect to another domain would drop the Authorization header
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (e) {
    throw new NorevifyError(`Norevify is unreachable: ${(e as Error).name}`)
  }

  if (response.status !== 200) throw new NorevifyError(`Norevify responded ${response.status}`)

  const parsed = monthlyTotalSchema.safeParse(await response.json().catch(() => null))
  if (!parsed.success) throw new NorevifyError('Norevify response does not match the contract')
  if (parsed.data.month !== month) throw new NorevifyError('Norevify answered for another month')

  return parsed.data
}
