import { button, escape, formatQuantity, icon, plural, priorityBadge, priorityLabel, productPhoto, productTitle } from '../../app/ui.js'
import { familyExcludes, groupKey, missingNeeds, ticketAllocates, ticketLabel, usesGroups } from './distribution.js'
import { expiryLabels, isExpired } from './expiry.js'
import { productNameMatcher } from './stock.js'

export const stockTarget = 'stock'
export const disputeTarget = id => 'dispute:' + id

export function packingBoard(state) {
  const products = new Map(state.draft.products.map(product => [product.id, product]))
  const families = new Map(state.draft.families.map(family => [family.id, family]))
  const packages = new Map(state.packages.map(pack => [pack.id, pack]))
  const free = new Map(state.draft.products.map(product => [product.id, product.stock]))
  const staged = new Map()
  const disputes = new Map((state.disputes ?? []).map(dispute => [dispute.id, { ...dispute, pool: new Map() }]))
  const active = usesGroups(state.draft)

  for (const pack of packages.values()) {
    for (const line of pack.lines) free.set(line.productId, free.get(line.productId) - line.quantity)
  }
  for (const dispute of disputes.values()) {
    if (dispute.resolved || !ticketAllocates(dispute)) continue
    for (const product of products.values()) {
      if (groupKey(product) !== dispute.group || isExpired(product)) continue
      const usable = dispute.packageIds.some(id => !familyExcludes(families.get(packages.get(id).familyId), product))
      if (usable) {
        dispute.pool.set(product.id, free.get(product.id))
        free.set(product.id, 0)
      }
    }
    for (const line of dispute.pending ?? []) {
      dispute.pool.set(line.productId, dispute.pool.get(line.productId) - line.quantity)
      if (!staged.has(line.packageId)) staged.set(line.packageId, [])
      staged.get(line.packageId).push({ productId: line.productId, quantity: line.quantity, from: line.packageId, disputeId: dispute.id })
    }
  }

  return { products, families, packages, free, staged, disputes, active }
}

function token(product, quantity, options) {
  const staged = options?.staged
  const classes = 'packing-token' + (options?.disputed ? ' packing-token-disputed' : '') +
    (staged ? ' packing-token-staged' : '') + (options?.stock ? ' packing-token-stock' : '')
  const label = formatQuantity(quantity, product.unit)
  const title = productTitle(product)
  const status = staged ? 'До подтверждения' : options?.confirmed ? 'Из решения' : options?.extra ? 'По выбору' : ''
  const expiry = expiryLabels(product.expiresOn)
  const contents = `${productPhoto(product) || `<span class="packing-token-icon">${icon('box')}</span>`}
    <span class="packing-token-name"><span class="packing-token-title" title="${escape(title)}">${escape(title)}</span>
      ${status ? `<small>${status}</small>` : ''}</span>
    <span class="packing-token-quantity">${escape(label)}
      ${product.expiresOn ? `<span class="packing-token-expiry expiry-label${expiry.classes}">${expiry.date} · ${expiry.remaining}</span>` : ''}</span>`
  const packageProduct = options?.inPackage ? ` data-package-product="${escape(product.id)}"` : ''
  if (!options?.movable) return `<div class="${classes}"${packageProduct}>${contents}</div>`
  const tag = options.disputeId && !options.from ? 'div' : 'button'
  const buttonAttributes = tag === 'button'
    ? `type="button" aria-label="${escape([title, label, status, 'переместить'].filter(Boolean).join(' · '))}"` : ''
  return `<${tag} class="${classes}"${packageProduct} ${buttonAttributes} draggable="true" data-packing-product="${escape(product.id)}"
      data-from="${escape(options.from)}" data-dispute="${escape(options.disputeId)}">${contents}</${tag}>`
}

function tokenList(tokens) {
  return `<ul class="packing-tokens">${tokens.map(item => '<li>' + item + '</li>').join('')}</ul>`
}

function ticketEntry(board, groups, ticket, selectedId, dropOnCard = false) {
  const editable = ticket.packageIds.every(id => board.packages.get(id)?.status === 'planned')
  const allocates = ticketAllocates(ticket)
  const active = editable && ticket.id === selectedId
  const offered = ticket.suggested.reduce((sum, item) => sum + item.quantity, 0)
  const selected = (ticket.pending ?? []).reduce((sum, item) => sum + item.quantity, 0)
  const cards = [...ticket.pool].filter(([, quantity]) => quantity > 0)
    .map(([id, quantity]) => token(board.products.get(id), quantity, { movable: active, disputed: true, disputeId: ticket.id }))
  const target = active && allocates && dropOnCard ? `data-packing-target="${escape(disputeTarget(ticket.id))}"` : ''
  const action = ticket.id === selectedId ? 'Выбран' : selected ? 'Проверить и сохранить' : 'Открыть'
  return `<li class="dispute-entry" data-ticket-selected="${ticket.id === selectedId}" ${target}><div class="dispute-heading"><div>
    <strong class="dispute-name">${escape(groups.get(ticket.group).name)}</strong>
    <span>${ticketLabel(ticket)} · Семей: ${ticket.packageIds.length}${allocates ? ` · Можно распределить: ${offered}` : ''}</span></div>
    ${editable ? button(action, 'resolve-dispute', { id: ticket.id, disabled: ticket.id === selectedId }) : ''}</div>
    ${cards.length ? tokenList(cards) : ''}
    ${!active && (cards.length || selected) ? '<p class="field-help">Откройте вопрос, чтобы распределить товары.</p>' : ''}
    ${active && selected ? `<p class="dispute-return field-help">Разложено: ${selected}. Сюда можно вернуть товар из пакета.</p>` : ''}
  </li>`
}

export function disputeBoard(board, groups, selectedId) {
  const pending = [...board.disputes.values()].filter(ticket => !ticket.resolved)
  const allocating = pending.filter(ticketAllocates)
  const singleTarget = allocating.length === 1 && allocating[0].id === selectedId
  return `<section class="panel disputes-panel" ${singleTarget ? `data-packing-target="${escape(disputeTarget(selectedId))}"` : ''}>
    <header class="panel-head"><div class="panel-title">${icon('edit')}<div><h3>Нужно решение</h3>
      <span>Открыто: ${pending.length}</span></div></div></header>
    <div class="disputes-list">
      ${pending.length ? `<ul aria-label="Вопросы фасовки без решения">${pending.map(ticket => ticketEntry(board, groups, ticket, selectedId, !singleTarget)).join('')}</ul>`
        : '<p class="ticket-empty field-help">Сейчас ничего решать не нужно.</p>'}
    </div>
  </section>`
}

function closedTicket(board, groups, ticket) {
  const editable = ticket.packageIds.every(id => board.packages.get(id)?.status === 'planned')
  const rows = ticket.packageIds.map(id => {
    const pack = board.packages.get(id)
    const family = board.families.get(pack.familyId)
    const response = ticket.packageComments?.[id]
    const contents = pack.lines.filter(line => groupKey(board.products.get(line.productId)) === ticket.group)
      .map(line => {
        const product = board.products.get(line.productId)
        return productTitle(product) + ' · ' + formatQuantity(line.quantity, product.unit)
      })
    const packed = contents.length ? `В пакете: ${escape(contents.join(', '))}` : ''
    const note = response ? `<span class="closed-ticket-note">${escape(response)}</span>` : ''
    const detail = packed || note || '<span class="field-help">Товара из этой группы в пакете нет.</span>'
    return `<li><strong>${escape(family.name)}</strong> ${priorityBadge(family)} · ${detail}${packed && note ? `<p>${note}</p>` : ''}</li>`
  })
  return `<article class="closed-ticket" data-closed-ticket="${escape(ticket.id)}">
      <h4 class="dispute-name">${icon('check')}${escape(groups.get(ticket.group).name)}</h4>
      <ul class="closed-ticket-answers">${rows.join('')}</ul>
      ${ticket.comment ? `<p class="allocation-note">${escape(ticket.comment)}</p>` : ''}
      ${editable ? button('Изменить решение', 'resolve-dispute', { id: ticket.id }) : ''}
  </article>`
}

export function ticketOverview(board, groups) {
  const closed = [...board.disputes.values()].filter(ticket => ticket.resolved)
  const total = board.disputes.size
  const remaining = total - closed.length
  return `<section class="panel ticket-overview" aria-labelledby="ticket-overview-heading">
    <div class="ticket-overview-summary">
      <h3 id="ticket-overview-heading">Решено вопросов</h3>
      <p class="ticket-progress-count"><strong>${closed.length}</strong><span> / ${total}</span></p>
      ${total ? `<progress value="${closed.length}" max="${total}" aria-label="Решено вопросов"></progress>` : ''}
      <p>${remaining ? `Осталось решить ${remaining} ${plural(remaining, ['вопрос', 'вопроса', 'вопросов'])}`
        : total ? 'Все вопросы решены' : 'Вопросов пока нет'}</p>
    </div>
    <section class="closed-tickets" aria-labelledby="closed-tickets-heading">
      <h3 id="closed-tickets-heading">Принятые решения <span>${closed.length}</span></h3>
      <div class="closed-ticket-scroll" tabindex="0" role="region" aria-label="Список принятых решений">
        ${closed.length ? closed.map(ticket => closedTicket(board, groups, ticket)).join('')
          : '<p class="ticket-empty field-help">Принятых решений пока нет.</p>'}
      </div>
    </section>
  </section>`
}

function qualityMetric(title, value, total, description, label = title, preview = false) {
  const percent = Math.round(value * 100 / total)
  const level = percent >= 80 ? 'high' : percent >= 50 ? 'medium' : 'low'
  return `<div class="panel packing-quality-metric">
    <h3>${title}</h3>
    <div class="packing-quality-gauge" data-level="${level}" data-edge="${percent === 0 || percent === 100}" style="--quality-fill: ${percent}%"
      role="progressbar" aria-label="${label}" aria-valuenow="${value}" aria-valuemax="${total}"
      aria-valuetext="${percent}%. ${description}">
      <strong class="packing-quality-value" aria-hidden="true"><span class="packing-quality-digits">${percent}</span>%</strong>
    </div>
    <div class="packing-quality-detail">
      <p>${description}</p>
      ${preview ? '<p class="packing-quality-preview">С учётом предварительной раскладки</p>' : ''}
    </div>
  </div>`
}

export function packingQuality(board) {
  let requested = 0
  let missing = 0
  let families = 0
  let complete = 0
  for (const pack of board.packages.values()) {
    if (!pack.needs?.length) continue
    requested += pack.needs.reduce((sum, need) => sum + need.quantity, 0)
    const preview = { ...pack, lines: [...pack.lines, ...(board.staged.get(pack.id) ?? [])] }
    const unmet = missingNeeds(preview, board.products)
    missing += unmet.reduce((sum, need) => sum + need.quantity, 0)
    families++
    if (!unmet.length) complete++
  }
  if (!requested) return ''

  const allocated = requested - missing
  return `<section class="packing-quality" aria-label="Оценка распределения" aria-live="polite">
      ${qualityMetric('Покрытие потребностей', allocated, requested, `${allocated} из ${requested} запрошенных единиц`, 'Распределённые единицы', board.staged.size > 0)}
      ${qualityMetric('Семьи с полным набором', complete, families, `Получили всё запрошенное: ${complete} из ${families}`)}
  </section>`
}

export function packageTokens(board, pack, activeTicketId, query = '') {
  const matches = productNameMatcher(query)
  const pending = (board.staged.get(pack.id) ?? []).filter(line => matches(board.products.get(line.productId)))
    .map(line => token(board.products.get(line.productId), line.quantity,
    { ...line, inPackage: true, staged: true, disputed: true, movable: line.disputeId === activeTicketId && pack.status === 'planned' }))
  const resolvedGroups = new Set([...board.disputes.values()]
    .filter(dispute => dispute.resolved && ticketAllocates(dispute) && dispute.packageIds.includes(pack.id)).map(dispute => dispute.group))
  const confirmed = []
  const other = []
  for (const line of pack.lines) {
    const product = board.products.get(line.productId)
    if (!matches(product)) continue
    const fromDecision = resolvedGroups.has(groupKey(product))
    const item = token(product, line.quantity, {
      movable: board.active && pack.status === 'planned', from: pack.id, extra: line.productId === pack.extraId,
      inPackage: true, disputed: fromDecision, confirmed: fromDecision,
    })
    if (fromDecision) confirmed.push(item)
    else other.push(item)
  }
  const tokens = [...pending, ...confirmed, ...other]
  return `<div class="packing-package-tokens packing-scroll" tabindex="0" role="region" aria-label="Товары пакета №${pack.number}">
    ${tokens.length ? tokenList(tokens) : `<p class="field-help">${query.trim() ? 'Товары по запросу не найдены.' : 'Пока пусто.'}</p>`}</div>`
}

function stockItems(board) {
  const reserved = new Set([...board.disputes.values()].flatMap(dispute => [...dispute.pool.keys()]))
  return [...board.free].filter(([id]) => !reserved.has(id))
}

const stockNameCollator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' })

export function stockList(board, { query = '', sort = 'name', hideEmpty = false }, items = stockItems(board)) {
  const matches = productNameMatcher(query)
  const visible = items.filter(([id, quantity]) => (!hideEmpty || quantity > 0) && matches(board.products.get(id)))
    .sort(([a, aQuantity], [b, bQuantity]) => {
      if (sort === 'quantity' && aQuantity !== bQuantity) return bQuantity - aQuantity
      return stockNameCollator.compare(productTitle(board.products.get(a)), productTitle(board.products.get(b)))
    })
  const editable = board.active && [...board.packages.values()].some(pack => pack.status === 'planned')
  if (!visible.length) {
    const message = query.trim() ? 'По запросу ничего не найдено.' : 'Свободных товаров нет.'
    return `<p class="field-help">${message}</p>`
  }
  return tokenList(visible.map(([id, quantity]) => token(board.products.get(id), quantity, {
    movable: editable && quantity > 0 && !isExpired(board.products.get(id)), stock: quantity > 0,
  })))
}

export function stockBoard(board, filters) {
  const { query = '', sort = 'name', hideEmpty = false } = filters
  const items = stockItems(board)
  const available = items.filter(([, quantity]) => quantity > 0).length
  const editable = board.active && [...board.packages.values()].some(pack => pack.status === 'planned')
  return `<section class="panel balance" data-packing-target="${stockTarget}" aria-labelledby="packing-stock-heading">
    <h3 id="packing-stock-heading">Остатки после фасовки · ${available}</h3>
    ${editable ? '<p class="field-help">Сюда можно вернуть товар из пакета.</p>' : ''}
    <div class="packing-stock-controls">
      <label class="field packing-stock-search"><span class="sr-only">Поиск в остатках после фасовки</span>
        <input type="search" data-packing-stock-filter="query" value="${escape(query)}" placeholder="Поиск по названию"></label>
      <label class="field"><span class="sr-only">Сортировка остатков после фасовки</span>
        <select data-packing-stock-filter="sort">
          <option value="name" ${sort === 'name' ? 'selected' : ''}>По названию</option>
          <option value="quantity" ${sort === 'quantity' ? 'selected' : ''}>По количеству</option>
        </select></label>
      <label class="packing-checkbox"><input type="checkbox" data-packing-stock-filter="hideEmpty" ${hideEmpty ? 'checked' : ''}>Скрыть нулевые</label>
    </div>
    <div class="packing-scroll packing-stock-list" data-packing-stock-list tabindex="0" role="region" aria-label="Товары в остатках">
      ${stockList(board, filters, items)}
    </div>
  </section>`
}

export function readToken(element) {
  return { productId: element.dataset.packingProduct, from: element.dataset.from ?? '', disputeId: element.dataset.dispute ?? '' }
}

export function moveOptions(board, move, activeTicketId) {
  const { productId, from, disputeId } = move
  const dispute = board.disputes.get(disputeId)
  if (disputeId && (disputeId !== activeTicketId || !dispute || dispute.resolved)) return []
  const product = board.products.get(productId)
  const key = groupKey(product)
  const expired = isExpired(product)
  const source = from ? (dispute
    ? board.staged.get(from)?.find(line => line.productId === productId && line.disputeId === disputeId)?.quantity
    : board.packages.get(from)?.lines.find(line => line.productId === productId)?.quantity)
    : (dispute ? dispute.pool.get(productId) : board.free.get(productId))
  if (!source) return []
  const options = []
  for (const pack of board.packages.values()) {
    if (expired || from === pack.id || pack.status !== 'planned') continue
    if (dispute && !dispute.packageIds.includes(pack.id)) continue
    if (!dispute && [...board.disputes.values()].some(item => !item.resolved && item.pool.has(productId))) continue
    const family = board.families.get(pack.familyId)
    if (familyExcludes(family, product)) continue
    if (!dispute) {
      const assigned = pack.lines.find(line => line.productId === productId)?.quantity ?? 0
      if (assigned < 100) options.push({ id: pack.id, name: family.name + ' · ' + priorityLabel(family), max: Math.min(source, 100 - assigned) })
      continue
    }
    const want = pack.needs?.find(need => need.group === key)?.quantity ?? 0
    const units = [...pack.lines, ...(board.staged.get(pack.id) ?? [])]
      .filter(line => groupKey(board.products.get(line.productId)) === key)
      .reduce((sum, line) => sum + line.quantity, 0)
    if (want > units) options.push({ id: pack.id, name: family.name + ' · ' + priorityLabel(family), max: Math.min(source, want - units) })
  }
  if (from) options.push({ id: dispute ? disputeTarget(dispute.id) : stockTarget, name: dispute ? 'Вернуть в распределение' : 'Вернуть в остатки', max: source })
  return options
}

export function moveMarkup(board, move, options, target) {
  return `<form data-form="move-product">
    <input type="hidden" name="productId" value="${escape(move.productId)}">
    <input type="hidden" name="from" value="${escape(move.from)}">
    <input type="hidden" name="disputeId" value="${escape(move.disputeId)}">
    <header class="dialog-head"><h2>${escape(productTitle(board.products.get(move.productId)))}</h2><button class="icon-button" aria-label="Закрыть" type="button" data-action="close-dialog">${icon('x')}</button></header>
    <div class="dialog-fields"><p class="form-error" role="alert" hidden></p>
      <label class="field"><span>Куда переместить</span><select name="to" required>
        ${options.map(option => `<option value="${escape(option.id)}" data-max="${option.max}" ${target === option.id ? 'selected' : ''}>${escape(option.name)}</option>`).join('')}
      </select></label>
      <label class="field"><span>Сколько переместить</span><input name="quantity" type="number" min="1" value="1" max="${options.find(option => option.id === target)?.max ?? options[0].max}" required></label>
    </div>
    <footer class="dialog-actions"><span></span><div>${button('Отмена', 'close-dialog', { style: 'subtle' })}
      <button class="button primary" type="submit">Переместить</button></div></footer>
  </form>`
}
