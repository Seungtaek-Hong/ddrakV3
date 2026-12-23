import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { at, CLUB, createEvents, prisma, seed, updateEvent, USER } from './helpers'

const eventA = (title: string, start: number, end: number) => ({
  title,
  start: at(start),
  end: at(end),
  clubId: CLUB.A,
})
const eventB = (title: string, start: number, end: number) => ({
  title,
  start: at(start),
  end: at(end),
  clubId: CLUB.B,
})
const countNew = () => prisma.event.count({ where: { start: { gte: at(0), lt: at(24) } } })

describe('일정 겹침', () => {
  beforeEach(async () => {
    await seed()
    await createEvents(USER.ADMIN_A, eventA('기준', 13, 15))
  })

  it('다른 동아리와 조금이라도 겹치면 거부하고 어떤 일정인지 알려준다', async () => {
    for (const [start, end] of [
      [14, 16],
      [12, 14],
      [13.5, 14],
      [12, 16],
      [13, 15],
    ]) {
      const { error } = await createEvents(USER.ADMIN_B, eventB('겹침', start, end))
      assert.equal(error?.extensions.extraCode, 'EVENT_OVERLAP', `${start}~${end}시가 허용됨`)
      assert.match(error.message, /동아리A - 기준 \(1월 5일 13:00~15:00\)/)
    }
    assert.equal(await countNew(), 1)
  })

  it('앞 일정이 끝나는 시각에 바로 시작할 수 있다', async () => {
    const { data } = await createEvents(USER.ADMIN_B, eventB('이전', 11, 13), eventB('이후', 15, 17))
    assert.equal(data.createEvents, 2)
  })

  it('여러 개 중 하나라도 겹치면 전부 저장하지 않는다', async () => {
    const { error } = await createEvents(USER.ADMIN_B, eventB('정상', 18, 19), eventB('겹침', 14, 16))
    assert.ok(error)
    assert.equal(await countNew(), 1)
  })

  it('같은 동아리끼리는 겹쳐도 된다', async () => {
    const { data } = await createEvents(USER.ADMIN_A, eventA('다른 합주', 14, 16))
    assert.equal(data.createEvents, 1)
  })

  it('소속 동아리가 없는 기타 대여와도 겹칠 수 없다', async () => {
    await createEvents(USER.ADMIN_A, { ...eventA('외부 대여', 20, 21), clubId: null, isRental: true })
    const { error } = await createEvents(USER.ADMIN_B, eventB('겹침', 20, 21))
    assert.ok(error)
  })

  it('수정해서 겹치는 시간으로 옮길 수 없다', async () => {
    await createEvents(USER.ADMIN_B, eventB('B', 16, 17))
    const { id } = await prisma.event.findFirst({ where: { title: 'B' } })
    assert.ok((await updateEvent(USER.ADMIN_B, id, eventB('B', 14, 17))).error)
    assert.equal((await updateEvent(USER.ADMIN_B, id, eventB('제목만 변경', 16, 17))).error, undefined)
  })

  it('최고 관리자의 월간 시간표는 겹침 검사를 하지 않는다', async () => {
    const { data } = await createEvents(USER.SUPER, eventA('배정', 9, 22), eventB('배정', 9, 22))
    assert.equal(data.createEvents, 2)
    assert.equal((await createEvents(USER.ADMIN_B, eventB('배정 시간 합주', 9, 10))).error, undefined)
  })
})

describe('동시 요청', () => {
  beforeEach(seed)

  it('두 동아리가 같은 시간을 동시에 등록하면 한 동아리만 저장된다', async () => {
    for (let round = 0; round < 10; round++) {
      const day = eventA('', round, round + 1)
      await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          i % 2
            ? createEvents(USER.ADMIN_A, { ...day, title: `동시 ${i}` })
            : createEvents(USER.ADMIN_B, { ...day, title: `동시 ${i}`, clubId: CLUB.B }),
        ),
      )
      const saved = await prisma.event.findMany({ where: { start: day.start }, select: { clubId: true } })
      assert.equal(new Set(saved.map(event => event.clubId)).size, 1)
    }
  })

  it('같은 등록을 10번 동시에 보내도 하나만 저장된다', async () => {
    await Promise.all(Array.from({ length: 10 }, () => createEvents(USER.ADMIN_A, eventA('연타', 13, 15))))
    assert.equal(await countNew(), 1)
  })
})
