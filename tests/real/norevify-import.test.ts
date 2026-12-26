import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { users, groups, subcategories, people, expenses, expenseShares } from '@/lib/schema'
import { importMonthlyTotal } from '@/lib/norevify-import'

let userId: string
let subcategoryId: string

beforeEach(async () => {
  userId = crypto.randomUUID()
  subcategoryId = crypto.randomUUID()
  const groupId = crypto.randomUUID()
  await db.batch([
    db.insert(users).values({ id: userId, name: 'Real test', email: `${userId}@real.invalid` }),
    db.insert(people).values([
      { userId, name: 'Me', isSelf: true, defaultShareBps: 5000 },
      { userId, name: 'Ana', defaultShareBps: 5000 },
    ]),
    db.insert(groups).values({ id: groupId, userId, name: 'Transport' }),
    db.insert(subcategories).values({ id: subcategoryId, groupId, name: 'Car' }),
  ])
  vi.stubEnv('NOREVIFY_IMPORT_USER_ID', userId)
  vi.stubEnv('NOREVIFY_SUBCATEGORY_ID', subcategoryId)
})

afterEach(async () => {
  vi.unstubAllEnvs()
  await db.delete(users).where(eq(users.id, userId))
})

const run = () => importMonthlyTotal({ month: '2026-11', total: 120.75, currency: 'DKK' }, '2026-11-30')
const stored = () => db.select().from(expenses).where(eq(expenses.userId, userId))

async function expectOneExpense() {
  const all = await stored()
  expect(all).toHaveLength(1)
  const shares = await db.select().from(expenseShares).where(eq(expenseShares.expenseId, all[0].id))
  expect(shares.map((s) => s.amount).sort()).toEqual(['60.37', '60.38'])
}

describe('Norevify import on the real database', () => {
  it('running five times creates one expense', async () => {
    const results = []
    for (let i = 0; i < 5; i++) results.push(await run())

    expect(results).toEqual(['imported', ...Array(4).fill('already_imported')])
    await expectOneExpense()
  })

  it('five simultaneous runs create one expense', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, run))

    expect(results.filter((r) => r === 'imported')).toHaveLength(1)
    await expectOneExpense()
  })
})
