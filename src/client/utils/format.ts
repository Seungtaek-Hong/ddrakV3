/**
 * 12시간제 시각을 24시간제로 변환한다. 12시는 0시로 계산해야 한다 (오전 12시 = 0시, 오후 12시 = 12시)
 * 13 이상은 이미 24시간제로 입력한 값으로 본다.
 */
export function to24Hour(hour: number, meridiem: 'AM' | 'PM'): number {
  if (hour > 12) return hour % 24
  return (hour % 12) + (meridiem === 'PM' ? 12 : 0)
}

export function to12Hour(hour24: number): number {
  return hour24 % 12 || 12
}

export function leftPadZero(tar: string | number): string {
  return tar.toLocaleString('ko-kr', { minimumIntegerDigits: 2, useGrouping: false })
}
