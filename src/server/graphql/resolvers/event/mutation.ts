import { nonNull, extendType, list, intArg, arg } from 'nexus'
import { ApolloError } from 'apollo-server-micro'
import prisma from '@server/prisma'
import {
  canCreateEvent,
  canManageEvent,
  eventOwnershipSelect,
  forbidden,
  requireEventManager,
} from '@server/graphql/permissions/guards'
import { assertNoOtherClubOverlap, excludeDuplicates, withEventWriteLock } from './overlap'

export const EventMutation = extendType({
  type: 'Mutation',
  definition(t) {
    t.field('createSingleEvent', {
      type: 'Event',
      args: {
        eventInput: nonNull(arg({ type: 'EventInput' })),
      },
      resolve: async (_, { eventInput }, ctx) => {
        const requester = await requireEventManager(ctx.userId)
        if (!canCreateEvent(requester, eventInput)) throw forbidden()

        try {
          return await withEventWriteLock(async tx => {
            if (!requester.isSuper) await assertNoOtherClubOverlap(tx, [eventInput])
            return await tx.event.create({
              data: {
                title: eventInput.title,
                start: eventInput.start,
                end: eventInput.end,
                startTime: eventInput.startTime,
                endTime: eventInput.endTime,
                startRecur: eventInput.startRecur,
                endRecur: eventInput.endRecur,
                daysOfWeek: eventInput.daysOfWeek,
                groupId: eventInput.groupId,
                allDay: eventInput.allDay,
                isRental: eventInput.isRental,
                color: eventInput.color,
                desc: eventInput.desc,

                creator: {
                  connect: {
                    id: ctx.userId,
                  },
                },
                club: {
                  connect: {
                    id: eventInput.clubId,
                  },
                },
              },
            })
          })
        } catch (e) {
          throw e instanceof ApolloError ? e : new ApolloError(e.message)
        }
      },
    })

    t.int('createEvents', {
      args: {
        eventsInput: list(arg({ type: 'EventInput' })),
      },
      resolve: async (_, { eventsInput }, ctx) => {
        const requester = await requireEventManager(ctx.userId)
        if (!eventsInput?.length) return 0
        if (!eventsInput.every(event => canCreateEvent(requester, event))) throw forbidden()

        try {
          const data = eventsInput.map(event => ({
            title: event.title,
            start: event.start,
            end: event.end,
            startTime: event.startTime,
            endTime: event.endTime,
            startRecur: event.startRecur,
            endRecur: event.endRecur,
            daysOfWeek: event.daysOfWeek,
            groupId: event.groupId,
            allDay: event.allDay,
            isRental: event.isRental,
            color: event.color,
            desc: event.desc,

            clubId: event.clubId,
            creatorId: ctx.userId,
          }))

          /** 최고 관리자의 월간 시간표는 겹침 검사 대상이 아니다 */
          if (requester.isSuper) {
            const createManyBatch = await prisma.event.createMany({ data })
            return createManyBatch.count
          }

          return await withEventWriteLock(async tx => {
            const newEvents = await excludeDuplicates(tx, data)
            await assertNoOtherClubOverlap(tx, newEvents)
            const createManyBatch = await tx.event.createMany({ data: newEvents })
            return createManyBatch.count
          })
        } catch (e) {
          throw e instanceof ApolloError ? e : new ApolloError(e.message)
        }
      },
    })

    t.field('updateEvent', {
      type: 'Event',
      args: {
        id: nonNull(intArg()),
        eventInput: nonNull(arg({ type: 'EventInput' })),
      },
      resolve: async (_, { id, eventInput }, ctx) => {
        const requester = await requireEventManager(ctx.userId)
        const target = await prisma.event.findUnique({ where: { id }, select: eventOwnershipSelect })
        if (!target) throw new ApolloError('Event not found')
        if (!canManageEvent(requester, target)) throw forbidden()

        /** 동아리 관리자는 대여 일정의 대상만 바꿀 수 있고, 일반 일정의 소속 동아리나 대여 여부는 바꿀 수 없다 */
        const clubId = requester.isSuper || target.isRental ? eventInput.clubId || null : target.clubId
        const isRental = requester.isSuper ? eventInput.isRental : target.isRental

        try {
          return await withEventWriteLock(async tx => {
            /** 최고 관리자가 만든 월간 시간표는 겹침 검사 대상이 아니다 */
            if (!target.creator.isSuper) {
              await assertNoOtherClubOverlap(tx, [{ ...eventInput, id, clubId }])
            }
            return await tx.event.update({
              where: {
                id,
              },
              data: {
                title: eventInput.title,
                start: eventInput.start,
                end: eventInput.end,
                startTime: eventInput.startTime,
                endTime: eventInput.endTime,
                startRecur: eventInput.startRecur,
                endRecur: eventInput.endRecur,
                daysOfWeek: eventInput.daysOfWeek,
                groupId: eventInput.groupId,
                allDay: eventInput.allDay,
                isRental,
                color: eventInput.color,
                desc: eventInput.desc,
                clubId,
              },
            })
          })
        } catch (e) {
          throw e instanceof ApolloError ? e : new ApolloError(e.message)
        }
      },
    })

    t.field('deleteEvent', {
      type: 'Event',
      args: {
        id: nonNull(intArg()),
      },
      resolve: async (_, { id }, ctx) => {
        const requester = await requireEventManager(ctx.userId)
        const target = await prisma.event.findUnique({ where: { id }, select: eventOwnershipSelect })
        if (!target) throw new ApolloError('Event not found')
        if (!canManageEvent(requester, target)) throw forbidden()

        try {
          const event = await prisma.event.delete({
            where: {
              id,
            },
          })
          return event
        } catch (e) {
          throw e instanceof ApolloError ? e : new ApolloError(e.message)
        }
      },
    })

    t.int('deleteEvents', {
      args: {
        ids: list(intArg()),
      },
      resolve: async (_, { ids }, ctx) => {
        const requester = await requireEventManager(ctx.userId)

        /** ids가 undefined면 Prisma가 조건을 무시하고 모든 일정을 지우므로 반드시 막아야 한다 */
        if (!ids) throw new ApolloError('ids is required')
        if (ids.length === 0) return 0

        const targets = await prisma.event.findMany({ where: { id: { in: ids } }, select: eventOwnershipSelect })
        if (!targets.every(target => canManageEvent(requester, target))) throw forbidden()

        try {
          const deleteManyBatch = await prisma.event.deleteMany({
            where: {
              id: {
                in: ids,
              },
            },
          })
          return deleteManyBatch.count
        } catch (e) {
          throw e instanceof ApolloError ? e : new ApolloError(e.message)
        }
      },
    })
  },
})
