import { describe, it, expect } from 'vitest'
import { previousMonth } from '@/lib/previous-month'

describe('previousMonth', () => {
  it.each([
    ['2026-12-01', '2026-11', '2026-11-30'],
    ['2027-01-05', '2026-12', '2026-12-31'],
    ['2028-03-01', '2028-02', '2028-02-29'],
    ['2027-03-01', '2027-02', '2027-02-28'],
  ])('on %s returns %s ending on %s', (today, month, lastDay) => {
    expect(previousMonth(new Date(`${today}T00:30:00Z`))).toEqual({ month, lastDay })
  })
})
