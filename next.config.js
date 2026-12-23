/** @type {import('next').NextConfig} */
module.exports = {
  /** FullCalendar 5는 내부에서 CSS를 직접 불러오므로 Next.js가 함께 변환해야 한다 */
  transpilePackages: [
    '@fullcalendar/common',
    '@fullcalendar/daygrid',
    '@fullcalendar/interaction',
    '@fullcalendar/react',
    '@fullcalendar/timegrid',
  ],
}
