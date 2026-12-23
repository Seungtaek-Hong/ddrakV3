import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { to12Hour, to24Hour } from '@client/utils/format'
import { CLUB, prisma, request, seed, USER } from './helpers'

describe('12시간제 변환', () => {
  it('12시는 0시/12시로 변환한다', () => {
    assert.equal(to24Hour(12, 'AM'), 0)
    assert.equal(to24Hour(12, 'PM'), 12)
    assert.equal(to24Hour(1, 'PM'), 13)
    assert.equal(to24Hour(11, 'AM'), 11)
  })

  it('0~23시를 변환했다가 되돌리면 원래 값이 나온다', () => {
    for (let hour = 0; hour < 24; hour++) {
      assert.equal(to24Hour(to12Hour(hour), hour >= 12 ? 'PM' : 'AM'), hour)
    }
  })
})

describe('월간 시간표 조회', () => {
  beforeEach(seed)

  it('1일이 월요일인 달도 한국 시간 기준으로 그 달의 시간표만 가져온다', async () => {
    const monthly = (title: string, start: string) => ({
      title,
      start: new Date(start),
      end: new Date(start),
      creatorId: USER.SUPER,
      clubId: CLUB.A,
    })
    await prisma.event.createMany({
      data: [
        monthly('1월 말', '2027-01-31T23:00:00+09:00'),
        monthly('2월 초', '2027-02-01T00:00:00+09:00'),
        monthly('2월 말', '2027-02-28T23:00:00+09:00'),
        monthly('3월 초', '2027-03-01T00:00:00+09:00'),
      ],
    })
    const { data } = await request(USER.SUPER, 'query ($t: DateTime) { monthlyEvents(target: $t) { title } }', {
      t: new Date('2027-02-01T00:00:00+09:00').toISOString(),
    })
    assert.deepEqual(data.monthlyEvents.map(event => event.title).sort(), ['2월 말', '2월 초'])
  })
})
