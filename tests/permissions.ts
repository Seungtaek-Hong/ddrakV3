import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import {
  at,
  CLUB,
  createEvents,
  EVENT,
  GUEST,
  isPasswordUnchanged,
  prisma,
  request,
  seed,
  updateEvent,
  USER,
} from './helpers'

const slot = { title: '새 일정', start: at(1), end: at(2) }

async function assertDenied(run: () => Promise<{ error?: unknown }>) {
  const before = await prisma.event.findMany({ orderBy: { id: 'asc' } })
  const { error } = await run()
  assert.ok(error, '거부되어야 하는 요청이 성공함')
  assert.deepEqual(await prisma.event.findMany({ orderBy: { id: 'asc' } }), before, '거부된 요청이 일정을 변경함')
}

async function assertAllowed(run: () => Promise<{ error?: { message: string } }>) {
  const { error } = await run()
  assert.equal(error, undefined, error?.message)
}

describe('비로그인', () => {
  beforeEach(seed)

  it('일정을 등록/수정/삭제할 수 없다', async () => {
    await assertDenied(() => createEvents(GUEST, { ...slot, clubId: CLUB.A }))
    await assertDenied(() => updateEvent(GUEST, EVENT.A, { ...slot, clubId: CLUB.A }))
    await assertDenied(() => request(GUEST, `mutation { deleteEvent(id: ${EVENT.A}) { id } }`))
    await assertDenied(() => request(GUEST, `mutation { deleteEvents(ids: [${EVENT.A}, ${EVENT.B}]) }`))
  })

  it('계정이나 동아리를 만들 수 없고 기존 비밀번호도 바뀌지 않는다', async () => {
    await assertDenied(() => request(GUEST, 'mutation { signup(name: "new", password: "x", isAdmin: true) { token } }'))
    await assertDenied(() => request(GUEST, 'mutation { signup(name: "super", password: "x") { token } }'))
    await assertDenied(() => request(GUEST, 'mutation { createClub(name: "new") { id } }'))
    await assertDenied(() => request(GUEST, `mutation { deleteClub(id: ${CLUB.A}) { id } }`))
    assert.equal(await prisma.user.count(), 4)
    assert.equal(await prisma.club.count(), 2)
    assert.ok(await isPasswordUnchanged(USER.SUPER))
  })

  it('로그인과 조회는 할 수 있다', async () => {
    await assertAllowed(() => request(GUEST, 'mutation { login(name: "adminA", password: "password") { token } }'))
    await assertAllowed(() => request(GUEST, '{ clubs { id name } }'))
  })
})

describe('일반 계정', () => {
  beforeEach(seed)

  it('일정을 등록하거나 삭제할 수 없다', async () => {
    await assertDenied(() => createEvents(USER.MEMBER_A, { ...slot, clubId: CLUB.A }))
    await assertDenied(() => request(USER.MEMBER_A, `mutation { deleteEvent(id: ${EVENT.A}) { id } }`))
  })

  it('본인 비밀번호만 바꿀 수 있다', async () => {
    const change = (id: number) => () =>
      request(USER.MEMBER_A, `mutation { changePassword(id: ${id}, password: "password", newPassword: "n") { token } }`)
    await assertDenied(change(USER.ADMIN_A))
    assert.ok(await isPasswordUnchanged(USER.ADMIN_A))
    await assertAllowed(change(USER.MEMBER_A))
  })
})

describe('동아리 관리자', () => {
  beforeEach(seed)

  it('자기 동아리 일정을 등록/수정/삭제할 수 있다', async () => {
    await assertAllowed(() => createEvents(USER.ADMIN_A, { ...slot, clubId: CLUB.A }))
    await assertAllowed(() => updateEvent(USER.ADMIN_A, EVENT.A, { ...slot, clubId: CLUB.A }))
    await assertAllowed(() => request(USER.ADMIN_A, `mutation { deleteEvent(id: ${EVENT.A}) { id } }`))
  })

  it('다른 동아리 일정은 등록/수정/삭제할 수 없다', async () => {
    await assertDenied(() => createEvents(USER.ADMIN_A, { ...slot, clubId: CLUB.B }))
    await assertDenied(() => updateEvent(USER.ADMIN_A, EVENT.B, { ...slot, clubId: CLUB.B }))
    await assertDenied(() => request(USER.ADMIN_A, `mutation { deleteEvent(id: ${EVENT.B}) { id } }`))
    await assertDenied(() => request(USER.ADMIN_A, `mutation { deleteEvents(ids: [${EVENT.A}, ${EVENT.B}]) }`))
  })

  it('최고 관리자가 만든 월간 시간표는 삭제할 수 없다', () =>
    assertDenied(() => request(USER.ADMIN_A, `mutation { deleteEvent(id: ${EVENT.MONTHLY_A}) { id } }`)))

  it('대여 일정은 빌려준 쪽과 빌린 쪽 모두 관리할 수 있다', async () => {
    await assertAllowed(() => updateEvent(USER.ADMIN_A, EVENT.RENTAL_A_TO_B, { ...slot, clubId: CLUB.B }))
    await assertAllowed(() => request(USER.ADMIN_B, `mutation { deleteEvent(id: ${EVENT.RENTAL_A_TO_B}) { id } }`))
  })

  it('수정하면서 소속 동아리나 대여 여부를 바꿀 수 없다', async () => {
    await updateEvent(USER.ADMIN_A, EVENT.A, { ...slot, clubId: CLUB.B, isRental: true })
    const event = await prisma.event.findUnique({ where: { id: EVENT.A } })
    assert.equal(event.clubId, CLUB.A)
    assert.equal(event.isRental, false)
  })

  it('계정이나 동아리를 만들 수 없다', async () => {
    await assertDenied(() => request(USER.ADMIN_A, 'mutation { signup(name: "new", password: "x") { token } }'))
    await assertDenied(() => request(USER.ADMIN_A, 'mutation { createClub(name: "new") { id } }'))
  })
})

describe('최고 관리자', () => {
  beforeEach(seed)

  it('계정을 만들고 다른 계정의 비밀번호를 재설정할 수 있다', async () => {
    await assertAllowed(() =>
      request(USER.SUPER, 'mutation { signup(name: "new", password: "x", clubId: 1) { token } }'),
    )
    await assertAllowed(() => request(USER.SUPER, `mutation { updateUser(id: ${USER.ADMIN_B}, password: "n") { id } }`))
    assert.equal(await isPasswordUnchanged(USER.ADMIN_B), false)
  })

  it('이미 있는 이름으로 등록해도 기존 계정을 덮어쓰지 않는다', async () => {
    await assertDenied(() => request(USER.SUPER, 'mutation { signup(name: "adminA", password: "x") { token } }'))
    assert.ok(await isPasswordUnchanged(USER.ADMIN_A))
  })

  it('삭제할 목록이 없으면 전체 일정이 지워지지 않는다', () =>
    assertDenied(() => request(USER.SUPER, 'mutation { deleteEvents }')))
})
