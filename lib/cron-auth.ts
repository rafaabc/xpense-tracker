import { timingSafeEqual } from 'node:crypto'

/**
 * Constant-time check of `Authorization: Bearer <secret>`. An unset secret never
 * authenticates, so a literal "Bearer undefined" header cannot get through.
 */
export function isValidBearer(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false

  const expected = Buffer.from(`Bearer ${secret}`)
  const actual = Buffer.from(header)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}
