import { graphql } from 'graphql'
import { applyMiddleware } from 'graphql-middleware'
import { compare, hashSync } from 'bcryptjs'
import { schema as baseSchema } from '@root/src/pages/api/graphql'
import { permissions } from '@server/graphql/permissions'
import { createContext } from '@server/apollo/context'
import { generateToken } from '@server/apollo/utils'
import prisma from '@server/prisma'

const schema = applyMiddleware(baseSchema, permissions)
const PASSWORD_HASH = hashSync('password', 4)

export const CLUB = { A: 1, B: 2 }
export const USER = { SUPER: 101, ADMIN_A: 102, ADMIN_B: 103, MEMBER_A: 104 }
export const EVENT = { A: 1001, B: 1002, MONTHLY_A: 1003, RENTAL_A_TO_B: 1004 }
export const GUEST = null

/** 2027년 1월 5일 한국 시간 기준 시각 */
export function at(hour: number) {
  return new Date(Date.UTC(2027, 0, 5, -9, hour * 60))
}

export async function seed() {
  await prisma.loginAttempt.deleteMany()
  await prisma.event.deleteMany()
  await prisma.user.deleteMany()
  await prisma.club.deleteMany()

  await prisma.club.createMany({
    data: [
      { id: CLUB.A, name: '동아리A' },
      { id: CLUB.B, name: '동아리B' },
    ],
  })
  await prisma.user.createMany({
    data: [
      { id: USER.SUPER, name: 'super', isAdmin: true, isSuper: true, password: PASSWORD_HASH },
      { id: USER.ADMIN_A, name: 'adminA', isAdmin: true, clubId: CLUB.A, password: PASSWORD_HASH },
      { id: USER.ADMIN_B, name: 'adminB', isAdmin: true, clubId: CLUB.B, password: PASSWORD_HASH },
      { id: USER.MEMBER_A, name: 'memberA', clubId: CLUB.A, password: PASSWORD_HASH },
    ],
  })
  /** 겹침 테스트(1/5)에 영향을 주지 않도록 다른 날짜를 사용 */
  const slot = (day: number) => ({
    start: new Date(Date.UTC(2027, 0, day, 1)),
    end: new Date(Date.UTC(2027, 0, day, 3)),
  })
  await prisma.event.createMany({
    data: [
      { id: EVENT.A, title: 'A 합주', creatorId: USER.ADMIN_A, clubId: CLUB.A, ...slot(10) },
      { id: EVENT.B, title: 'B 합주', creatorId: USER.ADMIN_B, clubId: CLUB.B, ...slot(11) },
      { id: EVENT.MONTHLY_A, title: '월간', creatorId: USER.SUPER, clubId: CLUB.A, ...slot(12) },
      { id: EVENT.RENTAL_A_TO_B, title: '대여', creatorId: USER.ADMIN_A, clubId: CLUB.B, isRental: true, ...slot(13) },
    ],
  })
}

/** 실제 서버와 같은 경로(토큰 해석 -> 권한 검사 -> resolver)로 요청을 실행한다 */
export async function request(
  userId: number | null,
  source: string,
  variables?: Record<string, unknown>,
  extraHeaders?: Record<string, string>,
) {
  const headers = { ...extraHeaders, ...(userId ? { authorization: `Bearer ${generateToken({ userId })}` } : {}) }
  const contextValue = createContext({ req: { headers } } as any)
  const result = await graphql({ schema: schema as any, source, variableValues: variables, contextValue })
  return { data: result.data as any, error: result.errors?.[0] }
}

export interface EventInput {
  title: string
  start: Date
  end: Date
  clubId: number | null
  isRental?: boolean
}

export function createEvents(userId: number | null, ...events: EventInput[]) {
  return request(userId, 'mutation ($events: [EventInput]) { createEvents(eventsInput: $events) }', {
    events: events.map(event => ({ ...event, start: event.start.toISOString(), end: event.end.toISOString() })),
  })
}

export function updateEvent(userId: number | null, id: number, event: EventInput) {
  return request(
    userId,
    'mutation ($id: Int!, $event: EventInput!) { updateEvent(id: $id, eventInput: $event) { id } }',
    { id, event: { ...event, start: event.start.toISOString(), end: event.end.toISOString() } },
  )
}

export async function isPasswordUnchanged(userId: number) {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  return await compare('password', user.password)
}

export { prisma }
