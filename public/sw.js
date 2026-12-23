/**
 * 예전 버전(next-pwa)이 방문자 브라우저에 설치한 서비스 워커를 정리하는 파일.
 * 기존 서비스 워커는 이 경로를 다시 확인하므로, 파일을 지우지 말고 유지해야 옛 캐시가 남지 않는다.
 */
self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys()
      await Promise.all(cacheNames.map(name => caches.delete(name)))
      await self.registration.unregister()
    })(),
  )
})
