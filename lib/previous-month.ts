import { clampDayOfMonth } from '@/lib/recurrence'

/** The month before `now` in UTC, and its last day: { month: "2026-11", lastDay: "2026-11-30" }. */
export function previousMonth(now: Date): { month: string; lastDay: string } {
  const previous = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  const month = previous.toISOString().slice(0, 7)
  const day = clampDayOfMonth(previous.getUTCFullYear(), previous.getUTCMonth() + 1, 31)
  return { month, lastDay: `${month}-${day}` }
}
