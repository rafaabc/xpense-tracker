// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { importMonthlyTotal } from '@/lib/norevify-import'
import { NorevifyConfigError, NorevifyError } from '@/lib/norevify-client'

// Each select() consumes the next queued result, in the order the importer reads
const rows = vi.hoisted(() => [] as unknown[][])
const mocks = vi.hoisted(() => ({ batch: vi.fn(), insert: vi.fn(), listPeople: vi.fn() }))

vi.mock('@/lib/db', () => {
  const query = () => {
    const chain = {
      from: () => chain,
      innerJoin: () => chain,
      where: () => Promise.resolve(rows.shift()),
    }
    return chain
  }
  return {
    db: {
      select: query,
      insert: () => ({ values: (v: unknown) => (mocks.insert(v), v) }),
      batch: mocks.batch,
    },
  }
})
vi.mock('@/lib/people', () => ({ listPeople: mocks.listPeople }))

const report = { month: '2026-11', total: 120.75, currency: 'DKK' }
const run = (overrides: Partial<typeof report> = {}) => importMonthlyTotal({ ...report, ...overrides }, '2026-11-30')

const OWNER = [{ currency: 'DKK' }]
const NOT_IMPORTED: unknown[] = []
const SUBCATEGORY = [{ id: 'car' }]

beforeEach(() => {
  rows.length = 0
  vi.stubEnv('NOREVIFY_IMPORT_USER_ID', 'user-1')
  vi.stubEnv('NOREVIFY_SUBCATEGORY_ID', 'car')
  mocks.listPeople.mockResolvedValue([{ id: 'me', isSelf: true }, { id: 'other', isSelf: false }])
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetAllMocks()
})

describe('importMonthlyTotal', () => {
  it('writes the expense and both shares in one batch', async () => {
    rows.push(OWNER, NOT_IMPORTED, SUBCATEGORY)

    await expect(run()).resolves.toBe('imported')

    const [[expense], [shares]] = mocks.insert.mock.calls
    expect(expense).toMatchObject({
      userId: 'user-1', subcategoryId: 'car', amount: '120.75', date: '2026-11-30',
      payerPersonId: 'me', splitMode: 'split', externalRef: 'norevify:2026-11',
    })
    expect(shares).toMatchObject([
      { expenseId: expense.id, personId: 'me', shareBps: 5000, amount: '60.38' },
      { expenseId: expense.id, personId: 'other', shareBps: 5000, amount: '60.37' },
    ])
    expect(mocks.batch).toHaveBeenCalledOnce()
  })

  it.each([
    ['already_imported', '120.75', 120.75],
    ['drift', '100.00', 120.75],
    ['drift', '120.75', 0],
  ])('returns %s when the stored amount is %s and Norevify says %s', async (status, amount, total) => {
    rows.push(OWNER, [{ amount }])
    await expect(run({ total })).resolves.toBe(status)
    expect(mocks.batch).not.toHaveBeenCalled()
  })

  it('skips a different currency', async () => {
    rows.push(OWNER)
    await expect(run({ currency: 'BRL' })).resolves.toBe('skipped_currency')
    expect(mocks.batch).not.toHaveBeenCalled()
  })

  it('skips a zero total', async () => {
    rows.push(OWNER, NOT_IMPORTED)
    await expect(run({ total: 0 })).resolves.toBe('skipped_zero')
    expect(mocks.batch).not.toHaveBeenCalled()
  })

  it('treats a lost race as already imported', async () => {
    rows.push(OWNER, NOT_IMPORTED, SUBCATEGORY)
    mocks.batch.mockRejectedValue({ code: '23505' })
    await expect(run()).resolves.toBe('already_imported')
  })

  it('lets any other database error through', async () => {
    rows.push(OWNER, NOT_IMPORTED, SUBCATEGORY)
    mocks.batch.mockRejectedValue(new Error('boom'))
    await expect(run()).rejects.toThrow('boom')
  })

  it('rejects an amount that cannot be stored', async () => {
    rows.push(OWNER, NOT_IMPORTED)
    await expect(run({ total: 1.234 })).rejects.toBeInstanceOf(NorevifyError)
  })

  it.each(['NOREVIFY_IMPORT_USER_ID', 'NOREVIFY_SUBCATEGORY_ID'])('requires %s', async (name) => {
    vi.stubEnv(name, '')
    await expect(run()).rejects.toBeInstanceOf(NorevifyConfigError)
  })

  it('refuses an unknown user', async () => {
    rows.push([])
    await expect(run()).rejects.toBeInstanceOf(NorevifyConfigError)
  })

  it("refuses a subcategory that is not the user's", async () => {
    rows.push(OWNER, NOT_IMPORTED, [])
    await expect(run()).rejects.toBeInstanceOf(NorevifyConfigError)
    expect(mocks.batch).not.toHaveBeenCalled()
  })

  it.each([1, 3])('refuses to split between %i people', async (count) => {
    rows.push(OWNER, NOT_IMPORTED, SUBCATEGORY)
    mocks.listPeople.mockResolvedValue(Array.from({ length: count }, (_, i) => ({ id: `p${i}`, isSelf: i === 0 })))
    await expect(run()).rejects.toBeInstanceOf(NorevifyConfigError)
    expect(mocks.batch).not.toHaveBeenCalled()
  })
})
