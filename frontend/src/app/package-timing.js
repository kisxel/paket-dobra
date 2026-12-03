import { escape, formatDate } from './ui.js'

function elapsedMinutes(timestamp, now) {
  return Math.max(0, Math.floor((now - timestamp) / 60000))
}

function waitLevel(minutes) {
  if (minutes < 10) return 'short'
  if (minutes < 30) return 'medium'
  return 'long'
}

export function packageTiming(pack) {
  const assembling = pack.status === 'approved'
  const actualDate = assembling ? pack.approvedAt : pack.packedAt
  const approximate = !actualDate
  const date = actualDate || pack.timingObservedAt
  const dateLabel = approximate ? 'Отсчёт с' : assembling ? 'Утверждён' : 'Собран'
  const waitLabel = assembling ? 'В сборке' : 'Ждёт курьера'
  const timestamp = Date.parse(date)
  if (!Number.isFinite(timestamp)) return `<span class="package-timing">${assembling
    ? 'Время утверждения не записано' : 'Время сборки не записано'}</span>`
  const minutes = elapsedMinutes(timestamp, Date.now())
  return `<span class="package-timing">
    <span>${dateLabel} <time datetime="${escape(date)}">${formatDate(date)}</time></span>
    <span class="package-wait" data-wait-since="${timestamp}" data-wait-minutes="${minutes}" data-wait-level="${waitLevel(minutes)}">
      ${waitLabel} · <span data-wait-count>${minutes} мин</span>
    </span>
  </span>`
}

export function updatePackageWaits(container) {
  const now = Date.now()
  for (const badge of container.querySelectorAll('[data-wait-since]')) {
    const minutes = elapsedMinutes(Number(badge.dataset.waitSince), now)
    if (minutes === Number(badge.dataset.waitMinutes)) continue
    badge.dataset.waitMinutes = minutes
    badge.dataset.waitLevel = waitLevel(minutes)
    badge.querySelector('[data-wait-count]').textContent = minutes + ' мин'
  }
}
