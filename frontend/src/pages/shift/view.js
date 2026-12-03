import { badge, button, escape, formatDate, icon, plural, priorityBadge, productTitle } from '../../app/ui.js'
import { packageTiming } from '../../app/package-timing.js'
import { stockView } from './stock.js'
import { missingNeeds, pendingGroups, productGroups, ticketMarkup, usesGroups } from './distribution.js'
import { disputeBoard, packageTokens, packingBoard, packingQuality, stockBoard, ticketOverview } from './packing-board.js'

const countFamilies = n => n + ' ' + plural(n, ['семья', 'семьи', 'семей'])

function deficits(draft) {
  return draft.products.flatMap(product => {
    const amount = product.base * draft.families.length - product.stock
    return amount > 0 ? [escape(productTitle(product)) + ' · ' + amount] : []
  })
}

export function overviewView(state, scope, stockFilters) {
  const { draft, packages, history } = state
  const editing = packages.length === 0
  const missing = deficits(draft)
  const grouped = usesGroups(draft)
  const hasNeed = draft.products.some(product => product.base > 0) ||
    draft.families.some(family => family.needs?.some(need => need.quantity > 0))
  const readyToPlan = draft.families.length && hasNeed && (grouped || !missing.length)
  const groups = productGroups(draft.products)
  const familiesCount = draft.families.length

  return `
    ${!editing ? '<div class="notice">План зафиксирован. Чтобы изменить данные, снимите план на этапе фасовки.</div>' : ''}
    ${!grouped && missing.length ? `<p class="notice danger"><strong>Не хватает для базовых наборов.</strong> ${missing.join('; ')}.</p>` : ''}
    <section class="action-bar shift-plan-bar">
      <div><strong>${escape(draft.warehouse.address || (draft.warehouse.point ? 'Указана точка фасовки' : 'Пункт фасовки пока не указан'))}</strong>
      <p>${editing ? 'Система распределит продукты по семьям и покажет, где их не хватило.' : 'Состав пакетов можно проверить на вкладке «Фасовка».'}</p></div>
      ${editing ? button('Рассчитать фасовку', 'plan', { style: 'primary', disabled: !readyToPlan })
        : '<a class="button primary" href="#packing">К фасовке</a>'}
    </section>
    <div class="setup-grid">
      ${stockView(draft.products, editing, stockFilters)}
      <section class="panel" data-family-panel>
        <header class="panel-head"><div class="panel-title">${icon('users')}<div><h3>Семьи</h3><span>${countFamilies(familiesCount)}</span></div></div>
          ${button('Семья', 'family', { glyph: 'plus', disabled: !editing })}</header>
        ${familiesCount ? `<div class="family-list" data-family-viewport tabindex="0" role="region" aria-label="Список семей">${draft.families.map(family => {
          const picked = family.picks.map(id => draft.products.find(item => item.id === id)).filter(Boolean).map(productTitle)
          const needs = (family.needs ?? []).map(need => `${groups.get(need.group)?.name ?? ''}: ${need.quantity}`)
          return `<article class="family-row"><div>
            <h4>${escape(family.name)} <span class="person-count">${family.size} чел.</span> ${priorityBadge(family)}</h4>
            <p>${escape(family.place.address || (family.place.point ? 'Указана точка на карте' : 'Адрес пока отсутствует'))}</p>
            <div class="tags">${[...picked, ...needs].map(name => '<span>' + escape(name) + '</span>').join('') || '<span>Базовый набор</span>'}
              ${family.excluded?.length ? `<span>Исключено: ${family.excluded.length}</span>` : ''}</div>
            ${family.priorityReason ? `<p><strong>Причина приоритета:</strong> ${escape(family.priorityReason)}</p>` : ''}
            ${family.notes ? `<p class="family-note">${escape(family.notes)}</p>` : ''}
            </div>${button('Править', 'family', { id: family.id, style: 'subtle', disabled: !editing })}</article>`
        }).join('')}</div>` : `<div class="empty"><strong>Список семей пуст</strong><p>Добавьте карточку семьи и её предпочтения.</p></div>`}
      </section>
    </div>
    ${scope === 'work' && history.length ? `
      <section class="panel history">
        <header class="panel-head"><h3>Завершённые смены</h3></header>
        ${[...history].reverse().map(shift => `<div class="history-row"><strong>${escape(shift.name)}</strong>
          <span>${shift.handedOff} передано курьеру · ${formatDate(shift.completedAt)}</span></div>`).join('')}
      </section>` : ''}
  `
}

export function mountShiftPanelHeight(root) {
  const panel = root.querySelector('[data-family-panel]')
  if (!panel) return
  const grid = panel.closest('.setup-grid')
  const header = panel.querySelector('.panel-head')
  const viewport = panel.querySelector('[data-family-viewport]')
  const empty = panel.querySelector('.empty')
  const visibleFamilies = 6
  const visibleRows = viewport ? [...viewport.children].slice(0, visibleFamilies) : []

  const measure = () => {
    const height = viewport
      ? visibleRows.at(-1).getBoundingClientRect().bottom - visibleRows[0].getBoundingClientRect().top
      : empty.getBoundingClientRect().height
    if (viewport?.children.length > visibleFamilies) viewport.style.maxBlockSize = `${height}px`
    grid.style.setProperty('--shift-family-content-height', `${header.getBoundingClientRect().height + height}px`)
  }
  const observer = new ResizeObserver(measure)
  for (const part of [header, ...visibleRows]) observer.observe(part, { box: 'border-box' })
  if (empty) observer.observe(empty, { box: 'border-box' })
  measure()
  return () => observer.disconnect()
}

function queueBaseline({ products, families }) {
  const left = new Map(products.filter(product => !product.base).map(product => [product.id, product.stock]))
  let count = 0
  for (const family of families) {
    const product = family.picks.find(id => left.get(id) > 0)
    if (product === undefined) continue
    left.set(product, left.get(product) - 1)
    count++
  }
  return count
}

const packingStages = [
  { id: 'review', label: 'На проверке', glyph: 'edit', empty: 'Пакетов на проверке нет.' },
  { id: 'assembly', label: 'Сборка', glyph: 'box', empty: 'Утверждённые пакеты появятся здесь.' },
  { id: 'sent', label: 'Передано курьеру', glyph: 'route', empty: 'Переданных пакетов пока нет.' },
]

function lane(stage, packs, renderCard, split) {
  const title = 'packing-heading-' + stage.id
  const rail = 'packing-packages-' + stage.id
  return `<section class="packing-lane" data-packing-lane="${stage.id}" aria-labelledby="${title}">
    <div class="packing-family-heading">
      <h3 id="${title}">${split ? stage.label + ' <span class="packing-count">' + packs.length + '</span>' : 'Пакеты семей'}</h3>
      <div class="actions packing-family-controls">
        ${packs.length ? `<div class="actions" role="group" aria-label="Прокрутка пакетов">
        <button class="button" type="button" data-packing-step="-1" aria-controls="${rail}" disabled>‹ Назад</button>
        <button class="button" type="button" data-packing-step="1" aria-controls="${rail}" disabled>Дальше ›</button>
        </div>` : ''}
      </div>
    </div>
    ${packs.length ? `<div class="package-grid" id="${rail}" data-package-rail="${stage.id}" tabindex="0" role="region" aria-labelledby="${title}">
      ${packs.map(renderCard).join('')}
    </div>` : `<div class="panel empty"><p>${stage.empty}</p></div>`}
  </section>`
}

export function packingView(state, { packingStockFilters = {}, packageSearches = new Map(), layout = 'stages', stage = 'review', activeTicket, preview = state, packagesOnly = false } = {}) {
  const { draft, packages } = state
  if (!packages.length) return `
    <div class="section-heading"><div><h2>Фасовка</h2><p>Подготовьте остатки и выбор семей, чтобы получить пакеты.</p></div></div>
    <div class="panel empty"><strong>План ещё не рассчитан</strong><p>На этапе смены добавьте семьи и продукты базового набора.</p>
    <a class="button primary" href="#overview">К подготовке</a></div>`

  const split = layout === 'split'
  const matched = packages.filter(pack => pack.extraId).length
  const byOrder = queueBaseline(draft)
  const ticket = state.disputes?.find(item => item.id === activeTicket?.id)
  const ticketPackages = new Set(ticket?.packageIds)
  const review = packages.filter(pack => pack.status === 'planned')
  const byStage = {
    review: ticket ? [...review.filter(pack => ticketPackages.has(pack.id)), ...review.filter(pack => !ticketPackages.has(pack.id))] : review,
    assembly: packages.filter(pack => pack.status === 'approved' || pack.status === 'packed'),
    sent: packages.filter(pack => pack.status === 'handedOff'),
  }
  const grouped = usesGroups(draft)
  const groups = productGroups(draft.products)
  const board = packingBoard(preview)
  const handoffs = new Map(state.routes.flatMap(route => route.stops.map(stop => [stop.packageId, route])))
  const renderCard = pack => {
    const family = board.families.get(pack.familyId)
    const label = String(pack.number).padStart(2, '0')
    const pending = pendingGroups(state, pack.id)
    const missing = missingNeeds(pack, board.products, pending)
    const inTicket = ticketPackages.has(pack.id)
    const handoff = pack.status === 'handedOff' ? handoffs.get(pack.id) : undefined
    const searchOpen = packageSearches.has(pack.id)
    const query = packageSearches.get(pack.id) ?? ''
    const searchId = 'pack-search-' + pack.id
    const showPriority = pack.status === 'planned' || pack.status === 'approved'
    const priorityReason = showPriority && family.priorityReason
    return `<section class="panel pack-card${inTicket ? ' pack-card-in-ticket' : ''}" data-pack-id="${escape(pack.id)}" data-pack-status="${escape(pack.status)}" ${grouped && pack.status === 'planned' ? `data-packing-target="${escape(pack.id)}"` : ''}>
      <div class="pack-top"><span class="pack-number">Пакет №${label}</span>${badge(pack.status)}</div>
      <div class="pack-family-title"><h3>${escape(family.name)}</h3>${showPriority ? priorityBadge(family) : ''}${inTicket ? '<span class="pack-ticket-label" aria-live="polite"></span>' : ''}</div>
      ${pack.status === 'approved' || pack.status === 'packed' ? packageTiming(pack) : ''}
      ${handoff || priorityReason || family.notes || pending.size || missing.length ? `<div class="pack-meta" tabindex="0" role="region" aria-label="Детали пакета №${label}">
        ${handoff ? `<p class="pack-handoff"><strong>Курьер</strong> ${escape(handoff.volunteer)}<br><time datetime="${escape(handoff.createdAt)}">${formatDate(handoff.createdAt)}</time></p>` : ''}
        ${priorityReason ? `<p class="pack-note"><strong>Причина приоритета:</strong> ${escape(priorityReason)}</p>` : ''}
        ${family.notes ? `<p class="allocation-note"><strong>Комментарий семьи:</strong> ${escape(family.notes)}</p>` : ''}
        ${pending.size ? `<p class="pack-shortage"><strong>Ждёт решения:</strong> ${[...pending].map(key => escape(groups.get(key).name)).join(', ')}</p>` : ''}
        ${missing.length ? `<p class="pack-shortage"><strong>Не хватило:</strong> ${missing.map(need => `${escape(groups.get(need.group).name)} × ${need.quantity}`).join(', ')}</p>` : ''}
      </div>` : ''}
      <div class="pack-products-heading">
        <h4>Товары</h4>
        <button type="button" class="icon-button pack-search-button" data-action="package-search" aria-expanded="${searchOpen}" aria-controls="${escape(searchId)}" aria-label="Поиск по товарам в пакете №${label}">${icon('search')}</button>
      </div>
      <div class="pack-search" id="${escape(searchId)}" ${searchOpen ? '' : 'inert'}>
        <div class="pack-search-content"><label class="field">
          <span class="sr-only">Название товара в пакете №${label}</span>
          <input type="search" data-package-search value="${escape(query)}" placeholder="Поиск по товарам">
        </label></div>
      </div>
      ${packageTokens(board, pack, activeTicket?.id, query)}
      ${pack.status === 'planned' ? `<div class="actions">
        ${button('Утвердить к сборке', 'approve', { id: pack.id, style: 'primary', glyph: 'check', disabled: pending.size > 0 })}
        ${grouped ? button('Изменить состав', 'edit-pack', { id: pack.id, glyph: 'edit' }) : ''}
      </div>` : ''}
      ${pack.status === 'approved' ? `<div class="actions">
        ${button('Пакет готов', 'pack', { id: pack.id, style: 'primary', glyph: 'check' })}
        ${button('Вернуть на проверку', 'revoke-approval', { id: pack.id, style: 'subtle' })}
      </div>` : ''}
      ${pack.status === 'packed' ? button('Вернуть к сборке', 'unpack', { id: pack.id, style: 'subtle' }) : ''}
    </section>`
  }
  const visibleStages = packingStages.filter(item => split ? item.id !== 'sent' : item.id === stage)

  const packageArea = `<div data-packing-packages>
    <div class="packing-toolbar">
      ${split ? '' : `<div class="packing-stage-switch" role="group" aria-label="Этап фасовки">
        ${packingStages.map(item => `<button type="button" data-action="packing-stage" data-id="${item.id}" aria-pressed="${stage === item.id}">
          ${icon(item.glyph)}<span>${item.label}</span><span class="packing-count">${byStage[item.id].length}</span>
        </button>`).join('')}
      </div>`}
      <div class="actions" role="group" aria-label="Действия с планом фасовки">
        <a class="button primary" href="#delivery">К выдаче курьерам</a>
        ${button('Снять план и вернуться к правкам', 'remove-plan', { glyph: 'edit' })}
      </div>
      <div class="packing-layout-switch" role="group" aria-label="Вид фасовки">
        <button type="button" data-action="packing-layout" data-id="stages" aria-pressed="${!split}">${icon('single-view')}По этапам</button>
        <button type="button" data-action="packing-layout" data-id="split" aria-pressed="${split}">${icon('split-view')}Две колонки</button>
      </div>
    </div>
    <div class="packing-lanes${split ? ' packing-lanes-split' : ''}">
      ${visibleStages.map(item => lane(item, byStage[item.id], renderCard, split)).join('')}
    </div>
  </div>`
  if (packagesOnly) return packageArea

  const workbench = grouped ? `<div class="packing-review-grid">
      ${disputeBoard(board, groups, activeTicket?.id)}
      ${activeTicket ? ticketMarkup(state, activeTicket.id, activeTicket) : ticketOverview(board, groups)}
      ${stockBoard(board, packingStockFilters)}${packingQuality(board)}
    </div>` : `<div class="comparison panel">
      <div><span>Учтён выбор</span><strong>${matched} из ${packages.length}</strong><p>В рассчитанном плане</p></div>
      <div><span>Выдача по очереди</span><strong>${byOrder} из ${packages.length}</strong><p>Если брать первый подходящий продукт</p></div>
    </div>`
  return `
    <div class="section-heading">
      <div><h2>Фасовка</h2><p>Проверьте состав пакета, утвердите его и отметьте готовность после сборки.</p></div>
      ${button('Печатный лист', 'print', { glyph: 'print' })}
    </div>
    ${workbench}
    ${grouped ? '' : stockBoard(board, packingStockFilters)}
    ${packageArea}`
}

export function mountPackageRails(root, scrollPositions) {
  const observers = [...root.querySelectorAll('[data-package-rail]')].map(track => {
    const controls = [...track.closest('[data-packing-lane]').querySelectorAll('[data-packing-step]')]
    const update = () => {
      const last = track.scrollWidth - track.clientWidth
      controls[0].disabled = track.scrollLeft <= 1
      controls[1].disabled = track.scrollLeft >= last - 1
    }
    for (const control of controls) {
      control.addEventListener('click', () => {
        const gap = parseFloat(getComputedStyle(track).columnGap)
        const step = track.firstElementChild.getBoundingClientRect().width + gap
        track.scrollBy({
          left: step * Number(control.dataset.packingStep),
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        })
      })
    }
    track.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(track)
    track.scrollLeft = scrollPositions.get(track.dataset.packageRail) ?? 0
    update()
    return observer
  })
  return () => observers.forEach(observer => observer.disconnect())
}
