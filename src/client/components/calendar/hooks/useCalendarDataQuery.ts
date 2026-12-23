import { useAccount, useGlobal } from '@root/src/client/hooks'
import { useQuery } from 'react-query'
import { defaultEventsQuery, clubEventsQuery } from '@root/src/client/shared/queries'
import { beResponseToEventApiArg, EventApiArg, RecurringEventApiArg } from '@root/src/client/utils'

export function useCalendarDataQuery() {
  const { date, mode } = useGlobal()
  const { me, isLoggedIn } = useAccount()
  const enableDefaultCalendar = mode === 'default'
  const enableClubCalendar = mode === 'clubCalendar' || mode === 'rental' || (!!me?.club && mode === 'setCalendar')

  /** 두 쿼리의 결과 형태가 다르므로 queryKey 마지막 값으로 캐시를 분리한다 */
  /** Query events before 3 months from current to 1 month after current */

  /** default: show monthly schedule & rental events */
  const { data: defaultData, isLoading: defaultLoading } = useQuery(
    [
      'events',
      {
        from: new Date(date.getFullYear(), date.getMonth() - 1, 1).toISOString(),
        to: new Date(date.getFullYear(), date.getMonth() + 2, 1).toISOString(),
      },
      'default',
    ],
    defaultEventsQuery,
    {
      /** 다른 달로 넘어갈 때 달력이 비지 않도록 새 데이터가 올 때까지 기존 일정을 유지 */
      keepPreviousData: true,
      enabled: !!date && enableDefaultCalendar && isLoggedIn,
    },
  )
  const defaultEventApiArgs: RecurringEventApiArg[] =
    defaultData?.defaultEvents?.map(event => {
      const eventApiArg = beResponseToEventApiArg(event)

      if (event.isRental) {
        eventApiArg.backgroundColor = 'rgba(255, 255, 255, 0.65)'
        eventApiArg.borderColor = eventApiArg.color
        eventApiArg.textColor = eventApiArg.color
      }
      return eventApiArg
    }) ?? []

  /** club: show club events and unavailable schedule */
  const { data: clubData, isLoading: clubLoading } = useQuery(
    [
      'events',
      {
        from: new Date(date.getFullYear(), date.getMonth() - 1, 1).toISOString(),
        to: new Date(date.getFullYear(), date.getMonth() + 2, 1).toISOString(),
      },
      'club',
    ],
    clubEventsQuery,
    {
      /** 다른 달로 넘어갈 때 달력이 비지 않도록 새 데이터가 올 때까지 기존 일정을 유지 */
      keepPreviousData: true,
      enabled: !!date && enableClubCalendar && isLoggedIn,
    },
  )

  const clubEventApiArgs: EventApiArg[] =
    clubData?.clubEvents?.map(event => {
      let eventApiArg = beResponseToEventApiArg(event)

      if (event.creator.isSuper) {
        /** gray color; unavailable */
        eventApiArg.color = '#777'
      } else if (event.isRental && event?.club?.id !== me?.club?.id) {
        eventApiArg.backgroundColor = '#eee'
        eventApiArg.borderColor = '#777'
        eventApiArg.textColor = '#777'
      } else if (event?.club?.id !== me?.club?.id) {
        eventApiArg.color = event?.club?.color
        /*
        eventApiArg.backgroundColor = 'rgba(255, 255, 255, 0.65)'
        eventApiArg.borderColor = event?.club?.color
        eventApiArg.textColor = event?.club?.color
        */
      }
      return eventApiArg
    }) ?? []

  /** 비활성화된 쿼리에 남아 있는 캐시가 로그아웃 후나 월간 시간표 설정 화면에 보이지 않도록 한다 */
  const events = !isLoggedIn
    ? []
    : enableDefaultCalendar
    ? defaultEventApiArgs
    : enableClubCalendar
    ? clubEventApiArgs
    : []
  const isEventsLoading = mode === 'default' ? defaultLoading : clubLoading

  return {
    events,
    isEventsLoading,
  }
}