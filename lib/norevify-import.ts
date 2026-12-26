// Turns Norevify's monthly total into one split expense. Session-agnostic: the
// cron route calls it, and the user comes from the environment.
import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { expenses, expenseShares, groups, subcategories, users } from '@/lib/schema'
import { NorevifyConfigError, NorevifyError, type MonthlyTotal } from '@/lib/norevify-client'
import { listPeople } from '@/lib/people'
import { allocateShares, toCents } from '@/lib/split'
import { validateAmount } from '@/lib/validations/expenses'
import { isUniqueViolation } from '@/lib/action-result'

export type ImportStatus =
  | 'imported'
  | 'already_imported'
  /** Already imported, but Norevify's total changed since. Never overwritten. */
  | 'drift'
  | 'skipped_zero'
  | 'skipped_currency'

const HALF_BPS = 5000

export async function importMonthlyTotal(
  { month, total, currency }: MonthlyTotal,
  date: string,
): Promise<ImportStatus> {
  const userId = process.env.NOREVIFY_IMPORT_USER_ID
  const subcategoryId = process.env.NOREVIFY_SUBCATEGORY_ID
  if (!userId || !subcategoryId) {
    throw new NorevifyConfigError('NOREVIFY_IMPORT_USER_ID and NOREVIFY_SUBCATEGORY_ID must be set')
  }

  const [user] = await db.select({ currency: users.currency }).from(users).where(eq(users.id, userId))
  if (!user) throw new NorevifyConfigError('NOREVIFY_IMPORT_USER_ID does not match a user')
  if (user.currency !== currency) return 'skipped_currency'

  const externalRef = `norevify:${month}`
  const [existing] = await db
    .select({ amount: expenses.amount })
    .from(expenses)
    .where(and(eq(expenses.userId, userId), eq(expenses.externalRef, externalRef)))
  if (existing) {
    return toCents(existing.amount) === toCents(total.toFixed(2)) ? 'already_imported' : 'drift'
  }
  if (total === 0) return 'skipped_zero'

  const amount = validateAmount(String(total))
  if (!amount.ok) throw new NorevifyError(`Norevify sent an unusable total: ${amount.error}`)

  const [owned] = await db
    .select({ id: subcategories.id })
    .from(subcategories)
    .innerJoin(groups, eq(subcategories.groupId, groups.id))
    .where(and(eq(subcategories.id, subcategoryId), eq(groups.userId, userId)))
  if (!owned) throw new NorevifyConfigError('NOREVIFY_SUBCATEGORY_ID does not belong to the user')

  const persons = await listPeople(userId)
  const payer = persons.find((p) => p.isSelf)
  if (!payer || persons.length !== 2) {
    throw new NorevifyConfigError('A 50/50 split needs exactly two people, one of them the user')
  }

  const id = crypto.randomUUID()
  const shares = allocateShares(
    amount.value,
    persons.map((p) => ({ personId: p.id, bps: HALF_BPS })),
    payer.id,
  )

  try {
    await db.batch([
      db.insert(expenses).values({
        id, userId, subcategoryId, amount: amount.value, date,
        payerPersonId: payer.id, splitMode: 'split', externalRef,
      }),
      db.insert(expenseShares).values(
        shares.map((s) => ({ expenseId: id, personId: s.personId, shareBps: s.bps, amount: s.amount })),
      ),
    ])
  } catch (e) {
    // Another run inserted the same month between the check above and this write
    if (isUniqueViolation(e)) return 'already_imported'
    throw e
  }
  return 'imported'
}
