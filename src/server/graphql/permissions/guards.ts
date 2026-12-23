import { ApolloError } from 'apollo-server-micro'
import prisma from '@server/prisma'

export interface Requester {
  id: number
  isSuper: boolean
  isAdmin: boolean
  clubId: number | null
}

interface EventOwnership {
  clubId: number | null
  creatorId: number
  creator: { isSuper: boolean }
}

/** 이벤트 권한 판단에 필요한 최소 필드 */
export const eventOwnershipSelect = {
  id: true,
  clubId: true,
  creatorId: true,
  isRental: true,
  creator: { select: { isSuper: true } },
}

export function forbidden() {
  return new ApolloError('권한이 없습니다', 'FORBIDDEN', { extraCode: 'FORBIDDEN' })
}

/** 토큰의 userId로 DB의 최신 권한을 조회한다 (토큰에는 권한 정보가 없음) */
export async function getRequester(userId: number): Promise<Requester | null> {
  if (!userId) return null

  return await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, isSuper: true, isAdmin: true, clubId: true },
  })
}

/** 일정을 등록/수정/삭제할 수 있는 관리자 계정인지 확인 */
export async function requireEventManager(userId: number): Promise<Requester> {
  const requester = await getRequester(userId)
  if (!requester || (!requester.isSuper && !requester.isAdmin)) throw forbidden()
  return requester
}

/**
 * EventModal의 editable 조건과 동일한 규칙
 * - 최고 관리자: 모든 일정
 * - 동아리 관리자: 최고 관리자가 만든 일정을 제외하고, 자기 동아리 일정이거나 본인이 만든 일정
 */
export function canManageEvent(requester: Requester, event: EventOwnership): boolean {
  if (requester.isSuper) return true
  if (!requester.isAdmin || event.creator.isSuper) return false

  const isOwnClubEvent = requester.clubId !== null && event.clubId === requester.clubId
  return isOwnClubEvent || event.creatorId === requester.id
}

/** 동아리 관리자는 대여가 아닌 일정을 자기 동아리 이름으로만 등록할 수 있다 */
export function canCreateEvent(
  requester: Requester,
  eventInput: { clubId?: number | null; isRental?: boolean | null },
): boolean {
  if (requester.isSuper) return true
  if (!requester.isAdmin) return false
  return !!eventInput.isRental || (requester.clubId !== null && eventInput.clubId === requester.clubId)
}
