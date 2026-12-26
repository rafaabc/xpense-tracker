// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fetchMonthlyTotal, NorevifyError, NorevifyConfigError } from '@/lib/norevify-client'
import contract from '../../fixtures/monthly-total.contract.json'

const fetchMock = vi.fn()
const reply = (body: unknown, status = 200) =>
  fetchMock.mockResolvedValue(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }))

beforeEach(() => {
  vi.stubEnv('NOREVIFY_URL', 'https://norevify.test')
  vi.stubEnv('NOREVIFY_TOKEN', 'test-token')
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

describe('fetchMonthlyTotal', () => {
  it('sends the token and accepts the contract response', async () => {
    reply(contract)

    await expect(fetchMonthlyTotal('2026-11')).resolves.toEqual(contract)

    const [url, init] = fetchMock.mock.calls[0]
    expect(String(url)).toBe('https://norevify.test/api/integrations/monthly-total?month=2026-11')
    expect(init.headers).toEqual({ authorization: 'Bearer test-token' })
    expect(init.redirect).toBe('error')
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it.each([400, 401, 500])('rejects status %i', async (status) => {
    reply({ message: 'x' }, status)
    await expect(fetchMonthlyTotal('2026-11')).rejects.toThrow(`Norevify responded ${status}`)
  })

  it.each([
    ['a non-JSON body', '<html></html>'],
    ['a total sent as text', { ...contract, total: '1234.56' }],
    ['a negative total', { ...contract, total: -1 }],
    ['a missing currency', { month: contract.month, total: contract.total }],
    ['another month', { ...contract, month: '2026-10' }],
  ])('rejects %s even with status 200', async (_label, body) => {
    reply(body)
    await expect(fetchMonthlyTotal('2026-11')).rejects.toBeInstanceOf(NorevifyError)
  })

  it('wraps network failures and timeouts', async () => {
    fetchMock.mockRejectedValue(new DOMException('timed out', 'TimeoutError'))
    await expect(fetchMonthlyTotal('2026-11')).rejects.toThrow('Norevify is unreachable: TimeoutError')
  })

  it.each(['NOREVIFY_URL', 'NOREVIFY_TOKEN'])('fails without calling anyone when %s is unset', async (name) => {
    vi.stubEnv(name, '')
    await expect(fetchMonthlyTotal('2026-11')).rejects.toBeInstanceOf(NorevifyConfigError)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
