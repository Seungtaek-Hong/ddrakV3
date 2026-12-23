import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { GUEST, prisma, request, seed } from './helpers'

async function login(password: string, { name = 'adminA', ip = '1.1.1.1' } = {}) {
  const { data, error } = await request(
    GUEST,
    'mutation ($name: String!, $password: String!) { login(name: $name, password: $password) { token } }',
    { name, password },
    { 'x-real-ip': ip },
  )
  return data?.login?.token ? 'SUCCESS' : error.extensions.extraCode
}

async function fail(times: number) {
  for (let i = 0; i < times; i++) assert.equal(await login('wrong'), 'INVALID_CREDENTIALS')
}

describe('로그인 횟수 제한', () => {
  beforeEach(seed)

  it('10번 틀리면 올바른 비밀번호도 막는다', async () => {
    await fail(10)
    assert.equal(await login('password'), 'TOO_MANY_ATTEMPTS')
  })

  it('9번 틀린 뒤 성공하면 횟수가 초기화된다', async () => {
    await fail(9)
    assert.equal(await login('password'), 'SUCCESS')
    await fail(9)
    assert.equal(await login('password'), 'SUCCESS')
  })

  it('다른 곳에서 접속한 사람과 다른 계정은 막지 않는다', async () => {
    await fail(10)
    assert.equal(await login('password', { ip: '2.2.2.2' }), 'SUCCESS')
    assert.equal(await login('password', { name: 'adminB' }), 'SUCCESS')
  })

  it('10분이 지나면 풀리고, 막힌 동안 시도해도 시간이 늘어나지 않는다', async () => {
    await fail(10)
    const minutesAgo = (minutes: number) => ({ lastAttemptAt: new Date(Date.now() - minutes * 60 * 1000) })

    await prisma.loginAttempt.updateMany({ data: minutesAgo(9) })
    assert.equal(await login('password'), 'TOO_MANY_ATTEMPTS')
    const { lastAttemptAt } = await prisma.loginAttempt.findFirst()
    assert.ok(Date.now() - lastAttemptAt.getTime() > 8 * 60 * 1000)

    await prisma.loginAttempt.updateMany({ data: minutesAgo(11) })
    await fail(1)
    assert.equal(await login('password'), 'SUCCESS')
  })

  it('한꺼번에 50번 요청해도 10번까지만 확인한다', async () => {
    const results = await Promise.all(Array.from({ length: 50 }, () => login('wrong')))
    assert.equal(results.filter(result => result === 'INVALID_CREDENTIALS').length, 10)
  })
})
