// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { GET } from '@/app/api/cron/norevify/route'

const fetchMock = vi.fn()
const importMock = vi.hoisted(() => vi.fn())
vi.mock('@/lib/norevify-import', () => ({ importMonthlyTotal: importMock }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
const call = (authorization?: string) =>
  GET(new Request('http://localhost/api/cron/norevify', { headers: authorization ? { authorization } : {} }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-01T03:00:00Z'))
  vi.stubEnv('CRON_SECRET', 'test-cron-secret')
  vi.stubEnv('NOREVIFY_URL', 'https://norevify.test')
  vi.stubEnv('NOREVIFY_TOKEN', 'test-token')
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  importMock.mockReset().mockResolvedValue('imported')
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  fetchMock.mockReset()
})

describe('GET /api/cron/norevify', () => {
  it.each([undefined, 'Bearer wrong'])('returns 401 for %s and calls nothing', async (header) => {
    expect((await call(header)).status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects "Bearer undefined" when CRON_SECRET is unset', async () => {
    delete process.env.CRON_SECRET
    expect((await call('Bearer undefined')).status).toBe(401)
  })

  it('imports the previous month, dated on its last day', async () => {
    const body = { month: '2026-11', total: 100.5, currency: 'DKK' }
    fetchMock.mockResolvedValue(new Response(JSON.stringify(body)))

    const res = await call('Bearer test-cron-secret')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ...body, status: 'imported' })
    expect(importMock).toHaveBeenCalledWith(body, '2026-11-30')
    expect(console.log).toHaveBeenCalledWith('[cron/norevify] 2026-11: 100.5 DKK imported')
  })

  it('returns 500 when the import fails', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ month: '2026-11', total: 1, currency: 'DKK' })))
    importMock.mockRejectedValue(new Error('database down'))
    expect((await call('Bearer test-cron-secret')).status).toBe(500)
  })

  it('recovers the same month on the next day after a failure', async () => {
    fetchMock
      .mockRejectedValueOnce(new DOMException('timed out', 'TimeoutError'))
      .mockResolvedValue(new Response(JSON.stringify({ month: '2026-11', total: 1, currency: 'DKK' })))

    expect((await call('Bearer test-cron-secret')).status).toBe(502)
    vi.setSystemTime(new Date('2026-12-02T03:00:00Z'))
    expect((await call('Bearer test-cron-secret')).status).toBe(200)
    expect(importMock).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ month: '2026-11' }), '2026-11-30')
  })

  it('returns 502 when Norevify fails', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 500 }))
    expect((await call('Bearer test-cron-secret')).status).toBe(502)
    expect(console.error).toHaveBeenCalled()
  })

  it('returns 500 when the integration is not configured', async () => {
    vi.stubEnv('NOREVIFY_TOKEN', '')
    expect((await call('Bearer test-cron-secret')).status).toBe(500)
  })
})
