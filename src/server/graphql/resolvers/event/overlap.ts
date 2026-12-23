import { ApolloError } from 'apollo-server-micro'
import { Prisma } from '@prisma/client'
import prisma from '@server/prisma'

/** 일정 등록/수정을 한 번에 하나씩 처리하기 위한 잠금 키 (값 자체는 임의) */
const EVENT_WRITE_LOCK_KEY = 20260929

export interface EventSlot {
  id?: number
  title: string
  start?: Date | null
  end?: Date | null
  clubId?: number | null
}

/**
 * 겹침 확인과 저장 사이에 다른 요청이 끼어들지 못하게 한다.
 * 잠금은 트랜잭션이 끝나면 자동으로 풀린다.
 */
export function withEventWriteLock<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${EVENT_WRITE_LOCK_KEY}::bigint)`
      return await callback(tx)
    },
    { maxWait: 5000, timeout: 8000 },
  )
}

function formatRange(start: Date, end: Date) {
  const time = (date: Date) =>
    date.toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false })
  const day = start.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' })
  return `${day} ${time(start)}~${time(end)}`
}

/**
 * 다른 동아리의 일정과 시간이 겹치면 에러를 던진다.
 * - 같은 동아리끼리 겹치는 것은 허용
 * - 최고 관리자가 만든 월간 시간표는 동아리별 배정 시간이므로 비교 대상에서 제외
 * - 앞 일정이 끝나는 시각에 바로 시작하는 것은 겹침이 아님
 */
export async function assertNoOtherClubOverlap(tx: Prisma.TransactionClient, slots: EventSlot[]) {
  for (const { id, start, end, clubId } of slots) {
    if (!start || !end) continue

    const conflict = await tx.event.findFirst({
      where: {
        id: id ? { not: id } : undefined,
        start: { lt: end },
        end: { gt: start },
        creator: { isSuper: false },
        /** clubId가 null인 일정(기타 단체 대여)은 항상 다른 동아리로 취급. SQL의 not은 null을 제외하므로 따로 명시한다 */
        OR: clubId ? [{ clubId: null }, { clubId: { not: clubId } }] : undefined,
      },
      select: { title: true, start: true, end: true, club: { select: { name: true } } },
      orderBy: { start: 'asc' },
    })
    if (!conflict) continue

    const owner = conflict.club?.name ?? '기타'
    throw new ApolloError(
      `다른 동아리 일정과 시간이 겹칩니다.\n${owner} - ${conflict.title} (${formatRange(conflict.start, conflict.end)})`,
      'EVENT_OVERLAP',
      { extraCode: 'EVENT_OVERLAP' },
    )
  }
}

function getSlotKey({ title, start, end, clubId }: EventSlot) {
  return JSON.stringify([title, start?.getTime(), end?.getTime(), clubId ?? null])
}

/** 버튼 연타 등으로 동아리, 제목, 시간이 모두 같은 일정이 다시 들어오면 제외한다 */
export async function excludeDuplicates<T extends EventSlot>(tx: Prisma.TransactionClient, slots: T[]): Promise<T[]> {
  const existing = await tx.event.findMany({
    where: {
      creator: { isSuper: false },
      OR: slots.map(({ title, start, end, clubId }) => ({
        title,
        start: start ?? null,
        end: end ?? null,
        clubId: clubId ?? null,
      })),
    },
    select: { title: true, start: true, end: true, clubId: true },
  })
  const seen = new Set(existing.map(getSlotKey))

  return slots.filter(slot => {
    const key = getSlotKey(slot)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
