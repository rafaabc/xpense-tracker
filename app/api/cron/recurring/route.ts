import { isValidBearer } from '@/lib/cron-auth'
import { runCatchUpAllUsers } from '@/lib/recurrence-engine'
import { revalidatePath } from 'next/cache'

export async function GET(req: Request) {
  const authHeader = req.headers.get('authorization')
  if (!isValidBearer(authHeader, process.env.CRON_SECRET)) {
    return new Response('Unauthorized', { status: 401 })
  }

  const today = new Date().toISOString().slice(0, 10)
  await runCatchUpAllUsers(today)
  revalidatePath('/expenses')

  return Response.json({ ok: true })
}
