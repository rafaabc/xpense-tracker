import { revalidatePath } from 'next/cache'
import { isValidBearer } from '@/lib/cron-auth'
import { fetchMonthlyTotal, NorevifyError } from '@/lib/norevify-client'
import { importMonthlyTotal } from '@/lib/norevify-import'
import { previousMonth } from '@/lib/previous-month'

export async function GET(req: Request) {
  if (!isValidBearer(req.headers.get('authorization'), process.env.CRON_SECRET)) {
    return new Response('Unauthorized', { status: 401 })
  }

  const { month, lastDay } = previousMonth(new Date())
  try {
    const result = await fetchMonthlyTotal(month)
    const status = await importMonthlyTotal(result, lastDay)
    if (status === 'imported') revalidatePath('/expenses')

    const line = `[cron/norevify] ${result.month}: ${result.total} ${result.currency} ${status}`
    if (status === 'drift' || status === 'skipped_currency') console.warn(line)
    else console.log(line)
    return Response.json({ ...result, status })
  } catch (e) {
    console.error(`[cron/norevify] ${month}:`, e)
    // 502: the other service failed; 500: the problem is on this side
    return Response.json({ ok: false }, { status: e instanceof NorevifyError ? 502 : 500 })
  }
}
