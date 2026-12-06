import { base, pagesDemo, request } from './api.js'
import { button, escape, icon, isAssembled, productTitle } from './ui.js'
import { mountShiftPanelHeight, mountPackageRails, overviewView, packingView } from '../pages/shift/view.js'
import { packingPrintView } from '../pages/shift/packing-print.js'
import { showPackingCalculation } from '../pages/shift/packing-calculation.js'
import { animatePackingQuality, readPackingQuality } from '../pages/shift/packing-quality-motion.js'
import { animatePackingLanes, highlightPackingProduct } from '../pages/shift/packing-motion.js'
import { mountToast } from './toast.js'
import { updatePackageWaits } from './package-timing.js'
import { allocationMarkup, groupKey, lotKey, mountTicketEditor, productGroups, readAllocations, readTicketComments, updateDisputeTotal } from '../pages/shift/distribution.js'
import { disputeBoard, disputeTarget, moveMarkup, moveOptions, packageTokens, packingBoard, packingQuality, readToken, stockList, stockTarget } from '../pages/shift/packing-board.js'
import { findStockProduct, mountStockViewport, readStockProduct, updateReceipt, updateStockView } from '../pages/shift/stock.js'
import { mountAddressSearch } from '../pages/shift/address-search.js'
import { mountProductSearch } from '../pages/shift/product-search.js'
import { formMarkup, readLocation } from '../pages/shift/forms.js'
import { courierLinkView, deliveryView, handoffPoints } from '../pages/delivery/view.js'
import { mountPicker, mountPointMap } from '../pages/delivery/map.js'
import '@fontsource-variable/manrope'
import './styles.css'

const root = document.querySelector('#app')
const showToast = mountToast(root)
const pages = { overview: ['Смена', 'home'], packing: ['Фасовка', 'box'], delivery: ['Выдача', 'route'] }
const routeMatch = location.hash.match(/^#courier\/(demo|work)\/([a-f0-9]{32})$/)
const courierKey = routeMatch?.[2]
const storedScope = pagesDemo ? 'demo' : localStorage.getItem('basket:scope')
let scope = pagesDemo ? 'demo' : routeMatch?.[1] ?? (storedScope === 'work' ? 'work' : 'demo')
let state = null
let mapCleanup
let cleanupStockViewport
let cleanupShiftPanelHeight
let cleanupPackageRails
let message = ''
let busy = false
let loadGeneration = 0
let packingDrag
const packingStockFilters = { query: '', sort: 'name', hideEmpty: false }
const packageSearches = new Map()
let packingLayout = 'stages'
let packingStage = 'review'
let activeTicket
let closedTicketScroll = 0
const ticketDrafts = new Map()
const stockFilters = { query: '', sort: 'added' }

const page = () => Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : 'overview'
const setPage = next => {
  if (location.hash !== '#' + next) history.pushState(null, '', '#' + next)
}

function summary(s) {
  const { families, products } = s.draft
  const prepared = s.packages.filter(isAssembled).length
  const handedOff = s.packages.filter(pack => pack.status === 'handedOff').length
  const total = s.packages.length
  const packingProgress = page() === 'packing' && total > 0
  const rows = [
    ['users', 'Семьи', families.length],
    ['box', 'Позиций на складе', products.length],
    ['pin', 'Пакеты собраны', packingProgress ? `${prepared} из ${total}` : `${prepared} / ${families.length}`,
      packingProgress ? `<progress value="${prepared}" max="${total}" aria-label="Собрано пакетов"></progress>` : ''],
    ...(packingProgress ? [[
      'edit', 'На проверке', s.packages.filter(pack => pack.status === 'planned').length,
      `<span class="metric-stage">К сборке: ${s.packages.filter(pack => pack.status === 'approved').length}</span>`,
    ]] : []),
    ['check', 'Передано курьеру', handedOff + ' / ' + families.length],
  ]
  return `<section class="summary${packingProgress ? ' summary-packing' : ''}" aria-label="Итоги смены">${rows.map(([glyph, label, count, detail = '']) => `
    <div class="metric panel">
      <div class="metric-icon">${icon(glyph)}</div>
      <div class="metric-body"><span>${label}</span><strong>${count}</strong>${detail}</div>
    </div>`).join('')}</section>`
}

function shell(content) {
  return `
    <header class="topbar">
      <a class="brand" href="#overview"><img class="brand-mark" src="${import.meta.env.BASE_URL}logo.png" alt="" width="41" height="41"><span>Пакет добра</span></a>
      ${pagesDemo ? '<span class="demo-label">Демоверсия · данные в этом браузере</span>' : `<div class="nav-group" aria-label="Режим смены">
        <button type="button" data-action="scope" data-id="work" aria-pressed="${scope === 'work'}">Рабочая смена</button>
        <button type="button" data-action="scope" data-id="demo" aria-pressed="${scope === 'demo'}">Учебный пример</button>
      </div>`}
      <nav class="step-nav" aria-label="Этапы смены">
        ${Object.entries(pages).map(([id, [label, glyph]]) => `<a href="#${id}" ${page() === id ? 'aria-current="page"' : ''}>
          ${icon(glyph)}${label}</a>`).join('')}
      </nav>
      ${pagesDemo ? '' : `<a class="swagger-link" href="./swagger.html">${icon('tools')}Swagger API</a>`}
    </header>
    <main class="workspace">
      <header class="workspace-header">
        <h1>${escape(state?.draft.name || 'Загрузка смены')}</h1>
        <div class="actions header-actions">
          ${page() === 'overview' && state ? button('Параметры смены', 'settings', { glyph: 'edit', disabled: state.packages.length > 0 }) : ''}
          ${button('Обновить', 'refresh', { style: 'subtle' })}
          ${scope === 'demo' && state ? button('Сбросить пример', 'reset', { style: 'subtle' }) : ''}
        </div>
      </header>
      ${state ? summary(state) : ''}
      ${content}
    </main>`
}

function captureTicket() {
  const form = root.querySelector('.ticket-editor form')
  if (!activeTicket || form?.dataset.id !== activeTicket.id) return
  activeTicket.allocations = readAllocations(form)
  activeTicket.packageComments = readTicketComments(form)
  activeTicket.openAnswers = new Set([...form.querySelectorAll('.ticket-answer[open] [data-ticket-answer]')]
    .map(answer => answer.dataset.ticketAnswer))
  activeTicket.accepted = form.elements.acceptShortage.checked
}

function previewState() {
  if (!activeTicket?.allocations) return state
  return { ...state, disputes: state.disputes.map(ticket => ticket.id === activeTicket.id && !ticket.resolved
    ? { ...ticket, pending: activeTicket.allocations } : ticket) }
}

function updatePackageCoverage(form) {
  const coverage = new Map([...form.querySelectorAll('[data-ticket-package]')]
    .map(row => [row.dataset.ticketPackage, row.dataset.covered]))
  for (const card of root.querySelectorAll('.pack-card-in-ticket')) {
    const covered = coverage.get(card.dataset.packId)
    if (card.dataset.covered === covered) continue
    card.dataset.covered = covered
    card.querySelector('.pack-ticket-label').textContent = covered === 'true'
      ? 'Потребность закрыта' : 'Есть недостача'
  }
}

function refreshPackageTokens(card, board) {
  const pack = board.packages.get(card.dataset.packId)
  card.querySelector('.packing-package-tokens').outerHTML =
    packageTokens(board, pack, activeTicket?.id, packageSearches.get(pack.id))
}

function syncTicketPreview() {
  captureTicket()
  const form = root.querySelector('.ticket-editor form')
  const moveSlot = form.querySelector('[data-ticket-move]')
  moveSlot.hidden = true
  moveSlot.replaceChildren()
  updatePackageCoverage(form)
  const board = packingBoard(previewState())
  const panel = root.querySelector('.disputes-panel')
  const scroll = panel.querySelector('.disputes-list').scrollTop
  panel.outerHTML = disputeBoard(board, productGroups(state.draft.products), activeTicket.id)
  root.querySelector('.disputes-list').scrollTop = scroll
  const quality = root.querySelector('.packing-quality')
  if (quality) {
    const previousQuality = readPackingQuality(root)
    quality.outerHTML = packingQuality(board)
    animatePackingQuality(root, previousQuality)
  }
  for (const card of root.querySelectorAll('[data-pack-id]')) {
    refreshPackageTokens(card, board)
  }
}

function showTicket(id) {
  captureTicket()
  if (!ticketDrafts.has(id)) {
    const ticket = state.disputes.find(item => item.id === id)
    const baseline = new Map(state.packages.filter(pack => ticket.packageIds.includes(pack.id))
      .map(pack => [pack.id, new Map(pack.lines.map(line => [line.productId, line.quantity]))]))
    ticketDrafts.set(id, { id, baseline })
  }
  activeTicket = ticketDrafts.get(id)
  render()
  root.querySelector('#ticket-editor-title')?.focus()
}

function packingRailPositions() {
  return new Map([...root.querySelectorAll('[data-package-rail]')].map(rail => [rail.dataset.packageRail, rail.scrollLeft]))
}

function packingMarkup(options) {
  return packingView(state, {
    packingStockFilters, packageSearches, layout: packingLayout, stage: packingStage,
    activeTicket, preview: previewState(), ...options,
  })
}

function render() {
  captureTicket()
  const previousQuality = readPackingQuality(root)
  mapCleanup?.()
  mapCleanup = null
  cleanupStockViewport?.()
  cleanupShiftPanelHeight?.()
  cleanupPackageRails?.()
  let points
  let markup
  const ticketPanel = root.querySelector('.ticket-editor')
  const renderedTicketId = ticketPanel?.querySelector('form')?.dataset.id
  const previousGrid = root.querySelector('.packing-review-grid')
  const previousColumns = previousGrid && getComputedStyle(previousGrid).gridTemplateColumns
  const ticketScroll = renderedTicketId === activeTicket?.id
    ? ticketPanel?.querySelector('.dialog-fields').scrollTop ?? 0 : 0
  const disputeScroll = root.querySelector('.disputes-list')?.scrollTop ?? 0
  const previousArchive = root.querySelector('.closed-ticket-scroll')
  if (state && previousArchive) closedTicketScroll = previousArchive.scrollTop
  const stockScroll = root.querySelector('[data-packing-stock-list]')?.scrollTop ?? 0
  const overviewStockScroll = root.querySelector('[data-stock-viewport]')?.scrollTop ?? 0
  const familyScroll = root.querySelector('[data-family-viewport]')?.scrollTop ?? 0
  const packageScroll = packingRailPositions()
  if (courierKey) {
    markup = state ? courierLinkView(state) : '<main class="workspace"><p>Загружаем ссылку на Яндекс Карты.</p></main>'
  } else {
    let content = '<section class="panel empty"><p>Загружаем данные смены.</p></section>'
    if (state) {
      if (page() === 'packing') {
        const current = state.disputes?.find(ticket => ticket.id === activeTicket?.id)
        if (!current || !current.packageIds.every(id => state.packages.some(pack => pack.id === id && pack.status === 'planned'))) activeTicket = undefined
        content = packingMarkup()
      }
      else if (page() === 'delivery') {
        points = handoffPoints(state)
        content = deliveryView(state, scope, points)
      }
      else content = overviewView(state, scope, stockFilters)
    } else if (message) {
      content = '<section class="panel empty"><p>Данные смены пока недоступны.</p></section>'
    }
    markup = shell(content)
    if (page() === 'packing' && state?.packages.length) markup += packingPrintView(state)
  }
  root.innerHTML = markup
  animatePackingQuality(root, previousQuality)
  cleanupStockViewport = mountStockViewport(root)
  cleanupShiftPanelHeight = mountShiftPanelHeight(root)
  if (renderedTicketId !== activeTicket?.id) packageScroll.delete('review')
  cleanupPackageRails = mountPackageRails(root, packageScroll)
  const overviewStock = root.querySelector('[data-stock-viewport]')
  if (overviewStock) overviewStock.scrollTop = overviewStockScroll
  const families = root.querySelector('[data-family-viewport]')
  if (families) families.scrollTop = familyScroll
  const stockListNode = root.querySelector('[data-packing-stock-list]')
  if (stockListNode) stockListNode.scrollTop = stockScroll
  const archive = root.querySelector('.closed-ticket-scroll')
  if (archive) archive.scrollTop = closedTicketScroll
  const disputeList = root.querySelector('.disputes-list')
  if (disputeList) disputeList.scrollTop = disputeScroll
  const ticketForm = root.querySelector('.ticket-editor form')
  const reviewGrid = root.querySelector('.packing-review-grid')
  if (previousColumns && reviewGrid && Boolean(renderedTicketId) !== Boolean(ticketForm) &&
      matchMedia('(min-width: 851px) and (prefers-reduced-motion: no-preference)').matches) {
    const columns = getComputedStyle(reviewGrid).gridTemplateColumns
    reviewGrid.animate(
      [{ gridTemplateColumns: previousColumns }, { gridTemplateColumns: columns }],
      { duration: 190, easing: 'ease-out' },
    )
  }
  if (ticketForm) {
    mountTicketEditor(ticketForm)
    updatePackageCoverage(ticketForm)
    ticketForm.querySelector('.dialog-fields').scrollTop = ticketScroll
  }
  const map = root.querySelector('#handoff-map')
  if (map) mapCleanup = mountPointMap(map, points)
}

function notify(text, kind = '') {
  message = text
  showToast(text, kind)
}

function apiPath() {
  return base(scope) + (courierKey ? '/courier/' + courierKey : '')
}

async function load() {
  const id = ++loadGeneration
  notify('')
  try {
    const next = await request(apiPath())
    if (id !== loadGeneration) return
    state = next
  } catch (error) {
    if (id !== loadGeneration) return
    notify(error.message, 'error')
  }
  render()
}

async function save(method, path, body, options = {}) {
  if (busy) return
  const { success, next, form, afterRender } = options
  const trigger = form?.querySelector('[type=submit]')
  const errorOutput = form?.querySelector('.form-error')
  if (trigger) trigger.disabled = true
  if (errorOutput) errorOutput.hidden = true
  notify('')
  loadGeneration++
  busy = true
  try {
    state = await request(apiPath() + path, { method, version: state.version, body })
    await next?.()
    closeDialog()
    notify(success ?? '')
    render()
    afterRender?.()
  } catch (error) {
    if (errorOutput) {
      errorOutput.textContent = error.message
      errorOutput.hidden = false
    } else notify(error.message, 'error')
  } finally {
    busy = false
    if (trigger) trigger.disabled = false
  }
}

function closeDialog() {
  document.querySelector('dialog')?.close()
}

async function calculatePacking() {
  const calculation = showPackingCalculation(root, !state.hasCalculatedPlan)
  try {
    await save('POST', '/plan', undefined, { success: 'План фасовки готов', next: async () => {
      await calculation.complete()
      packingStage = 'review'
      setPage('packing')
    } })
  } finally {
    calculation.dialog.close()
  }
}

function createEditor(markup, wide = false) {
  const dialog = document.createElement('dialog')
  dialog.className = 'editor'
  dialog.setAttribute('aria-label', 'Редактирование смены')
  if (wide) {
    dialog.classList.add('allocation-editor')
    dialog.setAttribute('aria-labelledby', 'allocation-editor-title')
  }
  dialog.innerHTML = markup
  root.appendChild(dialog)
  dialog.addEventListener('close', () => dialog.remove(), { once: true })
  return dialog
}

function openForm(kind, id) {
  const allocation = kind === 'edit-pack'
  const dialog = createEditor(allocation ? allocationMarkup(state, kind, id) : formMarkup(kind, state.draft, id), allocation)
  let picker
  let stopSearch
  dialog.addEventListener('close', () => {
    stopSearch?.()
    picker?.dispose()
  }, { once: true })
  dialog.showModal()

  if (kind === 'product') {
    stopSearch = mountProductSearch(dialog)
    if (!id) {
      const form = dialog.querySelector('form')
      const preview = () => updateReceipt(form, state.draft.products)
      form.addEventListener('input', preview)
      form.addEventListener('change', preview)
      preview()
      dialog.querySelector('.catalog-search input').focus()
    }
    return
  }

  const details = dialog.querySelector('.coordinates')
  if (!details) return
  const lat = details.querySelector('[name=lat]')
  const lng = details.querySelector('[name=lng]')
  function mountWhenOpen() {
    if (!details.open || !dialog.open) return
    if (picker) {
      picker.resize()
      return
    }
    const point = lat.value && lng.value ? { lat: Number(lat.value), lng: Number(lng.value) } : null
    picker = mountPicker(details.querySelector('.point-picker'), point, coordinates => {
      lat.value = coordinates.lat.toFixed(6)
      lng.value = coordinates.lng.toFixed(6)
    })
  }
  details.addEventListener('toggle', mountWhenOpen)
  mountWhenOpen()
  stopSearch = mountAddressSearch(dialog, state.draft.warehouse.point, point => {
    if (!point && !lat.value && !lng.value) return
    lat.value = point ? point.lat.toFixed(6) : ''
    lng.value = point ? point.lng.toFixed(6) : ''
    picker?.dispose()
    picker = null
    if (point) details.open = true
    mountWhenOpen()
  })
}

function moveProduct(move, target, quantity, form) {
  const to = target === stockTarget || target === disputeTarget(move.disputeId) ? '' : target
  const success = to ? 'Товар добавлен в пакет' : move.disputeId ? 'Товар возвращён в спорные позиции' : 'Товар возвращён в остатки'
  save('POST', '/plan/moves', { ...move, to, quantity }, {
    form, success,
    afterRender: to ? () => highlightPackingProduct(root, to, move.productId) : undefined,
  })
}

function moveInTicket(move, options, target) {
  const form = root.querySelector('.ticket-editor form')
  if (!form) return
  const local = move.disputeId === activeTicket.id
  const family = [...form.querySelectorAll('[data-ticket-package]')]
    .find(row => row.dataset.ticketPackage === target)
  const apply = (destination, quantity) => {
    if (!local) {
      moveProduct(move, destination, quantity, form)
      return
    }
    const fields = [...form.querySelectorAll('[data-product]')].filter(input => input.dataset.product === move.productId)
    const source = fields.find(input => input.dataset.package === move.from)
    const receiver = fields.find(input => input.dataset.package === destination)
    if (source) source.value = String(Number(source.value) - quantity)
    if (receiver) receiver.value = String(Number(receiver.value) + quantity)
    form.elements.acceptShortage.checked = false
    updateDisputeTotal(form)
    syncTicketPreview()
    if (destination) highlightPackingProduct(root, destination, move.productId)
  }
  if (target && (options[0].max === 1 || family)) {
    apply(target, 1)
    return
  }

  const slot = form.querySelector('[data-ticket-move]')
  if (family) family.append(slot)
  else form.querySelector('.ticket-families').after(slot)
  const product = state.draft.products.find(item => item.id === move.productId)
  slot.innerHTML = `<strong>${escape(productTitle(product))}</strong>
    <div class="ticket-move-controls">
      <select aria-label="Куда переместить">
        ${options.map(option => `<option value="${escape(option.id)}" data-max="${option.max}" ${target === option.id ? 'selected' : ''}>${escape(option.name)}</option>`).join('')}
      </select>
      <input type="number" aria-label="Сколько переместить" min="1" step="1" value="1" required>
      <button class="button" type="button" data-apply>Переместить</button>
      <button class="icon-button" type="button" aria-label="Отменить перенос">${icon('x')}</button>
    </div>`
  slot.hidden = false
  const select = slot.querySelector('select')
  const amount = slot.querySelector('input')
  const updateQuantity = () => {
    amount.max = select.selectedOptions[0].dataset.max
    amount.value = '1'
    amount.hidden = Number(amount.max) === 1
    amount.disabled = amount.hidden
  }
  select.addEventListener('change', updateQuantity)
  updateQuantity()
  const confirmMove = () => {
    if (amount.reportValidity()) apply(select.value, Number(amount.value))
  }
  slot.querySelector('[data-apply]').onclick = confirmMove
  amount.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    confirmMove()
  })
  slot.querySelector('.icon-button').onclick = () => {
    slot.hidden = true
    slot.replaceChildren()
    family?.focus({ preventScroll: true })
  }
  if (!target) select.focus()
  else if (!amount.hidden) {
    amount.focus({ preventScroll: true })
    amount.select()
    slot.scrollIntoView({ block: 'nearest' })
  }
}

function ticketDropAllowed(move, zone) {
  if (!zone.hasAttribute('data-ticket-package')) return true
  return move.disputeId ? move.disputeId === activeTicket?.id : zone.dataset.covered === 'false'
}

function beginPackingMove(move, target, insideTicket = false) {
  if (busy) return
  const board = packingBoard(previewState())
  const options = moveOptions(board, move, activeTicket?.id).filter(option => !target || option.id === target)
  const ticketFamilies = [...root.querySelectorAll('[data-ticket-package]')]
  if (ticketFamilies.length && (insideTicket || move.disputeId === activeTicket.id || (!target && !move.from && !move.disputeId))) {
    const inlineOptions = target || move.disputeId ? options : options.filter(option =>
      ticketFamilies.some(zone => zone.dataset.ticketPackage === option.id && ticketDropAllowed(move, zone)))
    if (inlineOptions.length) {
      moveInTicket(move, inlineOptions, target)
      return
    }
  }
  if (!options.length) {
    notify('Для этого товара сейчас нет подходящего пакета.', 'error')
    return
  }
  if (target && (options[0].max === 1 || (!move.from && !move.disputeId))) {
    moveProduct(move, target, 1)
    return
  }
  notify('')
  const dialog = createEditor(moveMarkup(board, move, options, target))
  const { to, quantity } = dialog.querySelector('form').elements
  to.addEventListener('change', () => {
    quantity.max = to.selectedOptions[0].dataset.max
    quantity.value = String(Math.min(Number(quantity.value) || 1, Number(quantity.max)))
  })
  dialog.showModal()
  if (target) quantity.select()
}

function clearPackingDrag() {
  packingDrag = null
  for (const zone of root.querySelectorAll('[data-packing-can-drop]')) {
    delete zone.dataset.packingCanDrop
    delete zone.dataset.packingOver
  }
}

root.addEventListener('dragstart', event => {
  const chip = event.target.closest('[data-packing-product]')
  if (!chip || busy || !event.dataTransfer) return
  const move = readToken(chip)
  const targets = new Set(moveOptions(packingBoard(previewState()), move, activeTicket?.id).map(option => option.id))
  if (!targets.size) {
    event.preventDefault()
    notify('Для этого товара сейчас нет подходящего пакета.', 'error')
    return
  }
  packingDrag = { move, targets }
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', move.productId)
  for (const zone of root.querySelectorAll('[data-packing-target]')) {
    if (targets.has(zone.dataset.packingTarget) && ticketDropAllowed(move, zone)) zone.dataset.packingCanDrop = ''
  }
})

root.addEventListener('dragover', event => {
  if (!packingDrag) return
  const zone = event.target.closest('[data-packing-can-drop]')
  const previous = root.querySelector('[data-packing-over]')
  if (previous && previous !== zone) delete previous.dataset.packingOver
  if (!zone) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'move'
  zone.dataset.packingOver = ''
})

root.addEventListener('drop', event => {
  if (!packingDrag) return
  const zone = event.target.closest('[data-packing-can-drop]')
  const { move, targets } = packingDrag
  clearPackingDrag()
  const target = zone?.dataset.packingTarget
  if (!targets.has(target)) return
  event.preventDefault()
  beginPackingMove(move, target, zone.hasAttribute('data-ticket-package'))
})

root.addEventListener('dragend', clearPackingDrag)
root.addEventListener('ticket-allocation-change', event => {
  syncTicketPreview()
  if (event.detail) highlightPackingProduct(root, event.detail.packageId, event.detail.productId)
})

function replace(list, value) {
  const index = list.findIndex(item => item.id === value.id)
  if (index < 0) list.push(value)
  else list[index] = value
}

function pruneNeeds(draft) {
  const groups = new Set(draft.products.map(groupKey))
  for (const family of draft.families) {
    if (family.needs) family.needs = family.needs.filter(need => groups.has(need.group))
  }
}

root.addEventListener('submit', event => {
  event.preventDefault()
  const form = event.target
  if (busy) return
  const data = new FormData(form)
  const { form: kind, id } = form.dataset
  const value = name => data.get(name).trim()

  if (kind === 'handoff') {
    const packageId = value('package')
    save('POST', '/routes', { volunteer: value('volunteer'), packageIds: [packageId] }, {
      form, success: 'Пакет передан курьеру',
      afterRender: () => {
        const record = root.querySelector(`[data-handoff-package="${CSS.escape(packageId)}"]`)
        if (record) record.classList.add('handoff-record-new')
      },
    })
    return
  }
  if (kind === 'move-product') {
    moveProduct({ productId: value('productId'), from: value('from'), disputeId: value('disputeId') }, value('to'), Number(value('quantity')), form)
    return
  }

  if (kind === 'edit-pack') {
    const lines = readAllocations(form).map(({ productId, quantity }) => ({ productId, quantity }))
    save('PUT', '/packages/' + encodeURIComponent(id) + '/contents', { lines }, { form, success: 'Состав пакета обновлён' })
    return
  }
  if (kind === 'resolve-dispute') {
    save('PUT', '/disputes/' + encodeURIComponent(id), { allocations: readAllocations(form), acceptShortage: data.has('acceptShortage'), packageComments: readTicketComments(form) },
      { form, success: 'Решение сохранено', next: () => {
        ticketDrafts.delete(id)
        activeTicket = undefined
      } })
    return
  }

  const draft = structuredClone(state.draft)
  let success = 'Изменения сохранены'
  try {
    if (kind === 'settings') {
      draft.name = value('name')
      draft.warehouse = readLocation(data)
    } else if (kind === 'product') {
      const fields = readStockProduct(form)
      const quantity = Number(value('stock'))
      const existing = id ? undefined : findStockProduct(draft.products, fields)
      if (existing) {
        existing.stock += quantity
      } else {
        const original = id ? draft.products.find(item => item.id === id) : undefined
        const sameProduct = id ? undefined : findStockProduct(draft.products, fields, false)
        const product = {
          ...fields, id: id || crypto.randomUUID(), stock: quantity,
          base: sameProduct ? sameProduct.base : Number(value('base')),
          group: sameProduct ? sameProduct.group ?? '' : value('group'),
          lotOf: sameProduct ? lotKey(sameProduct) : original?.lotOf,
        }
        replace(draft.products, product)
        if (original) {
          for (const lot of draft.products) {
            if (lotKey(lot) === lotKey(product)) {
              lot.group = product.group
              lot.base = product.base
            }
          }
        }
        if (product.base) {
          for (const family of draft.families) family.picks = family.picks.filter(pick => pick !== product.id)
        }
        pruneNeeds(draft)
      }
      if (!id) success = 'Остатки пополнены'
    } else if (kind === 'family') {
      const needs = Array.from(form.querySelectorAll('[data-need]'))
        .filter(input => Number(input.value) !== Number(input.dataset.default))
        .map(input => ({ group: input.dataset.need, quantity: Number(input.value) }))
      replace(draft.families, {
        id: id || crypto.randomUUID(), name: value('name'), size: Number(value('size')), place: readLocation(data),
        window: value('window'), picks: data.getAll('picks'),
        priority: Number(value('priority')), priorityReason: value('priorityReason'),
        notes: value('notes'), excluded: data.getAll('excluded'), needs,
      })
    }
    save('PUT', '/draft', draft, { form, success })
  } catch (error) {
    const output = form.querySelector('.form-error')
    output.textContent = error.message
    output.hidden = false
  }
})

root.addEventListener('input', event => {
  if (event.target.matches('[data-package-search]')) {
    const card = event.target.closest('[data-pack-id]')
    packageSearches.set(card.dataset.packId, event.target.value)
    refreshPackageTokens(card, packingBoard(previewState()))
    return
  }
  const packingFilter = event.target.dataset.packingStockFilter
  if (packingFilter) {
    packingStockFilters[packingFilter] = event.target.type === 'checkbox' ? event.target.checked : event.target.value
    const list = root.querySelector('[data-packing-stock-list]')
    list.innerHTML = stockList(packingBoard(previewState()), packingStockFilters)
    list.scrollTop = 0
    return
  }
  if (!event.target.matches('[data-stock-query]')) return
  stockFilters.query = event.target.value
  updateStockView(root, state.draft.products, state.packages.length === 0, stockFilters)
})

root.addEventListener('change', event => {
  if (!event.target.matches('[data-stock-sort]')) return
  stockFilters.sort = event.target.value
  updateStockView(root, state.draft.products, state.packages.length === 0, stockFilters)
})

root.addEventListener('click', event => {
  const chip = event.target.closest('button[data-packing-product]')
  if (chip) {
    beginPackingMove(readToken(chip))
    return
  }
  const target = event.target.closest('[data-action]')
  if (!target || busy) return
  const { action, id } = target.dataset
  switch (action) {
    case 'scope':
      if (scope === id) return
      scope = id
      state = null
      stockFilters.query = ''
      Object.assign(packingStockFilters, { query: '', sort: 'name', hideEmpty: false })
      packageSearches.clear()
      packingStage = 'review'
      closedTicketScroll = 0
      activeTicket = undefined
      ticketDrafts.clear()
      setPage('overview')
      localStorage.setItem('basket:scope', scope)
      render()
      load()
      return
    case 'packing-layout':
    case 'packing-stage': {
      if (target.getAttribute('aria-pressed') === 'true') return
      const previousStage = packingStage
      const changingLayout = action === 'packing-layout'
      if (changingLayout) packingLayout = id
      else packingStage = id
      captureTicket()
      const positions = packingRailPositions()
      cleanupPackageRails?.()
      const packages = root.querySelector('[data-packing-packages]')
      const template = document.createElement('template')
      template.innerHTML = packingMarkup({ packagesOnly: true })
      const fresh = template.content.firstElementChild
      packages.querySelector('.packing-lanes').replaceWith(fresh.querySelector('.packing-lanes'))
      if (changingLayout) {
        const freshStages = fresh.querySelector('.packing-stage-switch')
        if (freshStages) packages.querySelector('.packing-toolbar').prepend(freshStages)
        else packages.querySelector('.packing-stage-switch')?.remove()
      }
      for (const control of packages.querySelectorAll(`[data-action="${action}"]`)) {
        control.setAttribute('aria-pressed', String(control === target))
      }
      cleanupPackageRails = mountPackageRails(packages, positions)
      const ticketForm = root.querySelector('.ticket-editor form')
      if (ticketForm) updatePackageCoverage(ticketForm)
      animatePackingLanes(packages, changingLayout ? 0 : ['review', 'assembly', 'sent'].indexOf(id) -
        ['review', 'assembly', 'sent'].indexOf(previousStage))
      return
    }
    case 'package-search': {
      const card = target.closest('[data-pack-id]')
      const packId = card.dataset.packId
      const field = card.querySelector('.pack-search')
      const input = field.querySelector('input')
      const open = target.getAttribute('aria-expanded') === 'false'
      field.inert = !open
      target.setAttribute('aria-expanded', String(open))
      if (open) {
        packageSearches.set(packId, '')
        input.focus({ preventScroll: true })
      } else {
        packageSearches.delete(packId)
        input.value = ''
        refreshPackageTokens(card, packingBoard(previewState()))
      }
      return
    }
    case 'refresh':
      load()
      return
    case 'print':
      window.print()
      return
    case 'settings':
    case 'product':
    case 'family':
    case 'edit-pack':
      openForm(action, id)
      return
    case 'resolve-dispute':
      showTicket(id)
      return
    case 'collapse-ticket': {
      captureTicket()
      const selectedTicketId = activeTicket.id
      activeTicket = undefined
      render()
      root.querySelector(`[data-action="resolve-dispute"][data-id="${CSS.escape(selectedTicketId)}"]`)?.focus({ preventScroll: true })
      return
    }
    case 'suggest-dispute': {
      const form = target.closest('form')
      const suggestion = state.disputes.find(dispute => dispute.id === id).suggested
      for (const input of form.querySelectorAll('[data-product]')) {
        const { package: packageId, product: productId } = input.dataset
        input.value = suggestion.find(line => line.packageId === packageId && line.productId === productId)?.quantity ?? 0
      }
      form.elements.acceptShortage.checked = false
      updateDisputeTotal(form)
      syncTicketPreview()
      return
    }
    case 'close-dialog':
      closeDialog()
      return
    case 'delete-product':
    case 'delete-family': {
      if (!window.confirm(action === 'delete-product' ? 'Удалить продукт из остатков и выбора семей?' : 'Удалить семью из смены?')) return
      const draft = structuredClone(state.draft)
      const list = action === 'delete-product' ? 'products' : 'families'
      draft[list] = draft[list].filter(item => item.id !== id)
      if (list === 'products') {
        const keys = new Set(draft.products.flatMap(product => [product.id, lotKey(product)]))
        for (const family of draft.families) {
          family.picks = family.picks.filter(pick => pick !== id)
          if (family.excluded) family.excluded = family.excluded.filter(productId => keys.has(productId))
        }
        pruneNeeds(draft)
      }
      save('PUT', '/draft', draft, { form: target.closest('form'), success: 'Карточка удалена' })
      return
    }
    case 'plan':
      calculatePacking()
      return
    case 'remove-plan':
      if (state.packages.some(pack => pack.status === 'handedOff')) {
        notify('План защищён от изменений, потому что часть пакетов уже передана курьеру.', 'error')
        return
      }
      if (state.packages.some(pack => pack.status !== 'planned')) {
        notify('Сначала верните пакеты на проверку на вкладке «Сборка».', 'error')
        return
      }
      if (state.disputes?.some(ticket => ticket.resolved) &&
          !window.confirm('Снятие плана удалит сохранённые решения по фасовке. Снять план?')) return
      save('DELETE', '/plan', undefined, { next: () => setPage('overview') })
      return
    case 'approve':
    case 'revoke-approval':
    case 'pack':
    case 'unpack': {
      const status = { approve: 'approved', 'revoke-approval': 'planned', pack: 'packed', unpack: 'approved' }
      save('PATCH', '/packages/' + encodeURIComponent(id), { status: status[action] })
      return
    }
    case 'reset':
      if (window.confirm('Начать учебный пример заново?')) {
        save('POST', '/reset', undefined, { next: () => setPage('overview') })
      }
      return
    case 'next':
      if (window.confirm('Завершить смену и открыть новую?')) {
        save('POST', '/next', undefined, { success: 'Смена завершена', next: () => setPage('overview') })
      }
      return
  }
})

window.addEventListener('hashchange', () => {
  if (courierKey || location.hash.startsWith('#courier/')) location.reload()
  else if (!busy) {
    notify('')
    render()
  }
})
setInterval(() => updatePackageWaits(root), 1000)
render()
load()
