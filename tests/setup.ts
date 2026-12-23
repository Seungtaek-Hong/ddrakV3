/**
 * 테스트는 모든 데이터를 지우고 다시 만들기 때문에 실제 서비스 DB에 연결되면 안 된다.
 * 로컬 DB 주소가 TEST_DATABASE_URL로 명시된 경우에만 실행한다.
 */
const testDatabaseUrl = process.env.TEST_DATABASE_URL
const host = testDatabaseUrl ? new URL(testDatabaseUrl).hostname : undefined

if (!['localhost', '127.0.0.1'].includes(host)) {
  console.error('TEST_DATABASE_URL에 로컬 테스트 DB 주소를 설정해야 합니다. (실제 DB 보호를 위해 중단)')
  process.exit(1)
}

process.env.POSTGRES_PRISMA_URL = testDatabaseUrl
process.env.POSTGRES_URL_NON_POOLING = testDatabaseUrl
process.env.APP_SECRET = 'test-secret'
Object.assign(process.env, { NODE_ENV: 'production' }) // 쿼리 로그 출력 방지
