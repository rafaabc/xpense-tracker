import { isValidBearer } from '@/lib/cron-auth'
import { fetchMonthlyTotal, NorevifyError } from '@/lib/norevify-client'
import { previousMonth } from '@/lib/previous-month'

export async function GET(req: Request) {
  if (!isValidBearer(req.headers.get('authorization'), process.env.CRON_SECRET)) {
    return new Response('Unauthorized', { status: 401 })
  }

  const { month } = previousMonth(new Date())
  try {
    const result = await fetchMonthlyTotal(month)
    console.log(`[cron/norevify] ${result.month}: ${result.total} ${result.currency}`)
    return Response.json(result)
  } catch (e) {
    console.error(`[cron/norevify] ${month}:`, e)
    // 502: the other service failed; 500: the problem is on this side
    return Response.json({ ok: false }, { status: e instanceof NorevifyError ? 502 : 500 })
  }
}
