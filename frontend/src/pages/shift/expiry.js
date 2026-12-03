import { escape, plural } from '../../app/ui.js'

export const expiryWarningDays = 3
const moscowDate = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
})

export function daysToExpiry(expiresOn, date = moscowDate.format()) {
  if (!expiresOn) return null
  return Math.round((Date.parse(expiresOn) - Date.parse(date)) / 86400000)
}

export function isExpired(product) {
  const days = daysToExpiry(product.expiresOn)
  return days !== null && days <= 0
}

export function compareExpiry(a, b) {
  return (a.expiresOn || '9999-99-99').localeCompare(b.expiresOn || '9999-99-99')
}

export function expiryLabels(expiresOn) {
  const days = daysToExpiry(expiresOn)
  if (days === null) return { date: '—', remaining: 'Не указан', classes: '' }
  const [year, month, day] = expiresOn.split('-')
  const date = `${day}.${month}.${year}`
  const remaining = days < 0 ? 'Просрочен' : days === 0 ? 'Истекает сегодня'
    : `${days} ${plural(days, ['день', 'дня', 'дней'])}`
  const classes = days <= 0 ? ' expiry-expired' : days <= expiryWarningDays ? ' expiry-soon' : ''
  return { date: `<time datetime="${escape(expiresOn)}">${escape(date)}</time>`, remaining, classes }
}
