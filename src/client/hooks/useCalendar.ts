import { useRef, useState } from 'react'
import { useRecoilValue } from 'recoil'
import { calendarState } from '@client/recoil/calendarApi/atoms'
import { useAccount, useClubs, useGlobal, useEvent } from '@client/hooks'

import { queryClient } from '@client/shared/react-query'
import { useMutation } from 'react-query'
import { createEventsMutation, deleteEventsMutation, monthlyEventsQuery } from '@client/shared/queries'

import { EventApiArg, feToBeArg, getErrorMessage, isSameDateTime, leftPadZero } from '@client/utils'
import { NexusGenObjects } from '@root/src/shared/generated/nexus-typegen'

export function useCalendar() {
  const { prev, next, today, goToDate, addEvent, getEvents, clearCalendar } = useRecoilValue(calendarState)
  const { me, isLoggedIn } = useAccount()
  const { timeSlots, setDraggableDuration, setTimeSlots } = useEvent()
  const { date, mode, setDate, enableClubCalendarMode } = useGlobal()
  const { data } = useClubs(isLoggedIn)
  const { clubs } = data ?? {}

  /** ref는 리렌더링 전에 들어오는 연타까지 막고, state는 버튼 표시에 사용한다 */
  const isSubmittingRef = useRef(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  function startSubmit() {
    if (isSubmittingRef.current) return false
    isSubmittingRef.current = true
    setIsSubmitting(true)
    return true
  }

  function finishSubmit() {
    isSubmittingRef.current = false
    setIsSubmitting(false)
  }

  /** 시간표 설정을 끝내고(저장 또는 취소) 기본 화면인 동아리 시간표로 돌아간다 */
  function exitSetting() {
    enableClubCalendarMode()
    setTimeSlots([])
  }

  function finishSetting() {
    exitSetting()
    queryClient.refetchQueries(['events'])
  }

  const { mutate: createEvents } = useMutation(createEventsMutation, {
    onSuccess: finishSetting,
    onError: error => {
      alert(getErrorMessage(error, '일정 등록에 실패했습니다. 다시 시도해주세요.'))
      /** 그 사이 다른 동아리가 등록한 일정을 화면에 반영 */
      queryClient.refetchQueries(['events'])
    },
    onSettled: finishSubmit,
  })

  /** handle Calendar */
  function handlePrevWeek() {
    const newDate = new Date(date)
    newDate.setDate(newDate.getDate() - 7)
    setDate(newDate)
    /** fullcalendar api */
    prev()
  }

  function handleNextWeek() {
    const newDate = new Date(date)
    newDate.setDate(newDate.getDate() + 7)
    setDate(newDate)
    /** fullcalendar api */
    next()
  }

  function handleToday() {
    setDate(new Date())
    /** fullcalendar api */
    today()
  }

  function handleGoToDate(date: Date) {
    setDate(date)
    /** fullcalendar api */
    goToDate(date)
  }

  function eventReceive(info: any) {
    const { event } = info

    setTimeSlots([
      ...timeSlots,
      {
        start: event.start,
        end: event.end,
        title: event.title,
        color: event.backgroundColor,
        rentalClubId: event.extendedProps.rentalClubId,
      },
    ])
    event.remove()
  }

  function eventChange(info: any) {
    const { event } = info

    if (me?.isSuper) {
      const newTimeSlots = timeSlots.map((timeSlot, idx) => {
        if (idx.toString() === event.groupId) {
          const { start, end } = event
          return {
            ...timeSlot,
            start: [leftPadZero(start.getHours()), leftPadZero(start.getMinutes())].join(':'),
            end: [leftPadZero(end.getHours()), leftPadZero(end.getMinutes())].join(':'),
          }
        }
        return timeSlot
      })
      setTimeSlots(newTimeSlots)
    } else {
      const newTimeSlots = timeSlots.map((timeSlot, idx) => {
        if (idx.toString() === event.id) {
          return {
            ...timeSlot,
            start: event.start,
            end: event.end,
          }
        }
        return timeSlot
      })
      setTimeSlots(newTimeSlots)
    }
  }

  /** handle new monthly events; used at super's setCalendar mode */
  function renderMonthlyEvents(clubs: NexusGenObjects['Club'][]) {
    /** fullcalendar api */
    clearCalendar()
    timeSlots?.forEach((timeSlot, idx) => {
      if (!timeSlot.start || !timeSlot.end) return

      clubs?.forEach(club => {
        const daysOfWeek = []
        for (let i = 0; i < 7; i++) {
          if (timeSlot.club[i] === club.name) {
            daysOfWeek.push((i + 1) % 7)
          }
        }
        const startStrs = (timeSlot.start as string).split(':')
        const endStrs = (timeSlot.end as string).split(':')

        if (daysOfWeek.length === 0) return

        /** props that are not supported by fullcalendar EventApi */
        const extendedProps = {
          clubId: club.id,
          startTime: timeSlot.start + ':00',
          endTime: timeSlot.end + ':00',
          startRecur: new Date(date.getFullYear(), date.getMonth(), 1),
          endRecur: new Date(date.getFullYear(), date.getMonth() + 1, 1),
          color: club.color,
          daysOfWeek,
        }

        addEvent({
          title: club.name,
          start: new Date(
            new Date(date).setHours(
              Number(startStrs[0]), // hour
              Number(startStrs[1]), // minute
            ),
          ),
          end: new Date(
            new Date(date).setHours(
              Number(endStrs[0]), // hour
              Number(endStrs[1]), // minute
            ),
          ),
          allDay: false,
          groupId: idx.toString(),
          editable: true,

          /** for rendering */
          ...extendedProps,

          /** for saving data */
          extendedProps,
        })
      })
    })
  }

  async function mutateMonthlyEvents() {
    const renderedEvents = getEvents()
    const clubNames = new Set(renderedEvents.map(event => event.title))
    const groupIds = new Set(renderedEvents.map(event => event.groupId))

    /** extract unique groupid and clubnames; there are duplication at render */
    const eventsInput = Array.from(groupIds)
      .flatMap(groupId =>
        Array.from(clubNames).map(clubName =>
          renderedEvents.find(event => event.groupId === groupId && event.title === clubName),
        ),
      )
      /** 해당 시간대에 배정되지 않은 동아리는 제외 */
      .filter(event => !!event)
      .map(feToBeArg)

    if (eventsInput.length === 0 || !startSubmit()) return
    try {
      /** 저장 직전에 최신 목록을 가져와야 이전 시간표를 빠짐없이 지울 수 있다 */
      const { monthlyEvents } = await queryClient.fetchQuery(['monthlyEvents', { target: date }], monthlyEventsQuery, {
        staleTime: 0,
      })
      /** 새 시간표를 먼저 저장해서 중간에 실패해도 기존 시간표가 사라지지 않게 한다 */
      await createEventsMutation({ eventsInput })
      await deleteEventsMutation({ ids: monthlyEvents.map(event => event.id) })
      finishSetting()
    } catch (e) {
      alert(getErrorMessage(e, '월간 시간표 저장에 실패했습니다. 새로고침 후 시간표를 확인해주세요.'))
    } finally {
      finishSubmit()
    }
  }

  function isDatesInvalid(start: Date | string, end: Date | string) {
    return !start || !end || end < start || isSameDateTime(start as Date, end as Date)
  }

  /** handle new events; used at club admin's setCalendar mode */
  function renderNewEvents() {
    const events = getEvents()

    timeSlots?.forEach((timeSlot, idx) => {
      /** update event if there is already created event */
      const target = events?.find(event => event.id === idx.toString())
      if (target) {
        if (isDatesInvalid(timeSlot.start, timeSlot.end)) {
          target.remove()
          return
        }
        target.setProp('title', timeSlot.title)
        target.setProp('color', timeSlot.color)
        target.setStart(timeSlot.start)
        target.setEnd(timeSlot.end)
        return
      }

      if (isDatesInvalid(timeSlot.start, timeSlot.end)) return
      /** if not, create new one */
      addEvent({
        id: idx,
        title: timeSlot.title,
        start: timeSlot.start as Date,
        end: timeSlot.end as Date,
        color: timeSlot.color,
      })
    })
  }

  function mutateNewEvents() {
    const isRental = mode === 'rental'
    const eventsInput = timeSlots
      ?.map(timeSlot => {
        const { rentalClubId, ...eventInput } = timeSlot
        const title = isRental
          ? eventInput.title ?? clubs?.find(club => club.id === rentalClubId)?.name
          : timeSlot.title

        if (isDatesInvalid(eventInput.start, eventInput.end) || !eventInput.title) return
        return { ...eventInput, clubId: isRental ? rentalClubId : me?.club?.id, isRental, title } as EventApiArg
      })
      .filter(event => !!event)

    if (eventsInput?.length > 0 && startSubmit()) createEvents({ eventsInput })
  }

  return {
    isSubmitting,
    exitSetting,
    setTimeSlots,
    setDraggableDuration,
    handlePrevWeek,
    handleNextWeek,
    handleToday,
    handleGoToDate,
    addEvent,
    eventReceive,
    eventChange,
    renderMonthlyEvents,
    mutateMonthlyEvents,
    renderNewEvents,
    mutateNewEvents,
  }
}