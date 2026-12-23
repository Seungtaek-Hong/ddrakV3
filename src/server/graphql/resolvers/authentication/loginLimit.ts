import { createHmac } from 'crypto'
import { Context } from '@server/apollo/types'
import prisma from '@server/prisma'

export const MAX_LOGIN_ATTEMPTS = 10
export const LOGIN_BLOCK_MINUTES = 10

/**
 * 여러 명이 동아리 계정 하나를 함께 쓰므로 계정 전체를 잠그지 않고 접속한 곳(IP)과 계정의 조합으로 제한한다.
 * IP를 그대로 저장하지 않도록 해시 값만 사용한다.
 */
export function getLoginKey(ctx: Context, userId: number): string {
  const headers = ctx.req?.headers ?? {}
  const forwardedFor = String(headers['x-forwarded-for'] ?? '')
    .split(',')[0]
    .trim()
  const ip = headers['x-real-ip'] || forwardedFor || 'unknown'
  return createHmac('sha256', process.env.APP_SECRET).update(`${ip}|${userId}`).digest('hex')
}

/**
 * 비밀번호를 확인하기 전에 시도 횟수를 먼저 1 올린다. (한꺼번에 여러 요청을 보내 제한을 피하는 것을 방지)
 * 제한 중이면 아무것도 갱신하지 않으므로, 마지막 시도로부터 LOGIN_BLOCK_MINUTES가 지나면 자동으로 풀린다.
 *
 * @returns 이번 시도까지의 횟수. 제한 중이면 null
 */
export async function reserveLoginAttempt(key: string): Promise<number | null> {
  try {
    const rows = await prisma.$queryRaw<{ count: number }[]>`
      INSERT INTO "LoginAttempt" AS attempt ("key", "count", "lastAttemptAt")
      VALUES (${key}, 1, now() AT TIME ZONE 'UTC')
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE
          WHEN attempt."lastAttemptAt" <= (now() AT TIME ZONE 'UTC') - make_interval(mins => ${LOGIN_BLOCK_MINUTES}::int) THEN 1
          ELSE attempt."count" + 1
        END,
        "lastAttemptAt" = now() AT TIME ZONE 'UTC'
      WHERE attempt."count" < ${MAX_LOGIN_ATTEMPTS}::int
        OR attempt."lastAttemptAt" <= (now() AT TIME ZONE 'UTC') - make_interval(mins => ${LOGIN_BLOCK_MINUTES}::int)
      RETURNING "count"`
    return rows.length > 0 ? rows[0].count : null
  } catch (e) {
    /** 횟수 기록에 문제가 생겨도 정상 사용자의 로그인까지 막지는 않는다 */
    console.error('[loginLimit]', e)
    return 1
  }
}

export async function resetLoginAttempts(key: string) {
  try {
    await prisma.loginAttempt.deleteMany({ where: { key } })
  } catch (e) {
    console.error('[loginLimit]', e)
  }
}
