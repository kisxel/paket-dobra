import { button, escape, formatQuantity, icon, priorityBadge, priorityLabel, productPhoto, productTitle } from '../../app/ui.js'
import { isExpired } from './expiry.js'

export const lotKey = product => product.lotOf || product.id
export const familyExcludes = (family, product) => family.excluded?.includes(lotKey(product)) || family.excluded?.includes(product.id)
export const groupKey = product => product.group?.trim()
  ? 'group:' + product.group.trim().replace(/\s+/gu, ' ').toLowerCase()
  : 'product:' + lotKey(product)

export function productGroups(products) {
  const groups = new Map()
  for (const product of products) {
    const key = groupKey(product)
    if (!groups.has(key)) groups.set(key, { name: product.group || productTitle(product), base: 0, products: [] })
    const group = groups.get(key)
    group.base = Math.max(group.base, product.base)
    group.products.push(product)
  }
  return groups
}

export function usesGroups(draft) {
  return draft.products.some(product => product.group || product.expiresOn || product.lotOf) ||
    draft.families.some(family => family.needs?.length || family.excluded?.length) ||
    !draft.families.some(family => family.picks?.length)
}

function plannedUse(state, exclude) {
  const remaining = new Map(state.draft.products.map(product => [product.id, product.stock]))
  for (const pack of state.packages) {
    for (const line of pack.lines) {
      if (!exclude(pack, line)) remaining.set(line.productId, remaining.get(line.productId) - line.quantity)
    }
  }
  return remaining
}

const ticketLabels = {
  allocation: 'Распределение дефицита',
  shortage: 'Товара не хватает',
  restriction: 'Ограничение семьи',
  expiry: 'Истёк срок годности',
}

export const ticketAllocates = ticket => !ticket.kind || ticket.kind === 'allocation'
export const ticketLabel = ticket => ticketLabels[ticket.kind || 'allocation']

export function pendingGroups(state, packageId, allocationOnly = false) {
  return new Set((state.disputes ?? [])
    .filter(ticket => !ticket.resolved && (!allocationOnly || ticketAllocates(ticket)) && ticket.packageIds.includes(packageId))
    .map(ticket => ticket.group))
}

export function missingNeeds(pack, products, pending) {
  const filled = new Map()
  for (const line of pack.lines) {
    const product = products.get(line.productId)
    if (isExpired(product)) continue
    const key = groupKey(product)
    filled.set(key, (filled.get(key) ?? 0) + line.quantity)
  }
  return (pack.needs ?? []).filter(need => !pending?.has(need.group) && need.quantity > (filled.get(need.group) ?? 0))
    .map(need => ({ ...need, quantity: need.quantity - (filled.get(need.group) ?? 0) }))
}

function editor(kind, id, heading, content, submit) {
  return `<form data-form="${kind}" data-id="${escape(id)}">
    <header class="dialog-head"><h2 id="allocation-editor-title">${escape(heading)}</h2><button class="icon-button" aria-label="Закрыть" type="button" data-action="close-dialog">${icon('x')}</button></header>
    <div class="dialog-fields"><p class="form-error" role="alert" hidden></p>${content}</div>
    <footer class="dialog-actions"><span></span><div>${button('Отмена', 'close-dialog', { style: 'subtle' })}
      <button class="button primary" type="submit">${submit}</button></div></footer>
  </form>`
}

function quantityField(product, quantity, max, packageId = '', familyName = '') {
  return `<label class="allocation-product"><span>${escape(productTitle(product))}<small>Доступно: ${escape(formatQuantity(max, product.unit))}</small></span>
    <input type="number" min="0" max="${max}" step="1" value="${quantity}" required
      data-product="${escape(product.id)}" data-package="${escape(packageId)}"
      aria-label="${escape([familyName, product.name, product.pack].filter(Boolean).join(' · '))}"></label>`
}

export function allocationMarkup(state, kind, id) {
  const groups = productGroups(state.draft.products)
  const families = new Map(state.draft.families.map(family => [family.id, family]))
  const pack = state.packages.find(item => item.id === id)
  const family = families.get(pack.familyId)
  const pending = pendingGroups(state, pack.id, true)
  const remaining = plannedUse(state, other => other.id === pack.id)
  const used = new Map(pack.lines.map(line => [line.productId, line.quantity]))
  const needs = new Map((pack.needs ?? []).map(need => [need.group, need.quantity]))
  for (const product of state.draft.products) {
    if (used.has(product.id) && !needs.has(groupKey(product))) needs.set(groupKey(product), 0)
  }
  const content = `<p class="field-help">Чтобы вернуть товар на склад, укажите 0. Для замены задайте количество у другого товара из той же группы.</p>
    ${family.notes ? `<p class="allocation-note">${escape(family.notes)}</p>` : ''}
    ${[...needs].filter(([key]) => !pending.has(key)).map(([key, needed]) => {
      const group = groups.get(key)
      const options = group.products.filter(product => !familyExcludes(family, product) &&
        remaining.get(product.id) > 0 && (!isExpired(product) || used.has(product.id)))
      return `<fieldset class="allocation-family"><legend>${escape(group.name)} · нужно ${needed}</legend>
        ${options.length ? options.map(product => {
          const count = used.get(product.id) ?? 0
          return quantityField(product, count, isExpired(product) ? count : Math.min(100, remaining.get(product.id)))
        }).join('')
          : '<p class="field-help">Подходящих товаров в свободном остатке нет.</p>'}
      </fieldset>`
    }).join('')}`
  return editor(kind, id, `Пакет №${pack.number} · ${family.name} · ${priorityLabel(family)}`, content, 'Сохранить состав')
}

export function ticketMarkup(state, id, draft) {
  const groups = productGroups(state.draft.products)
  const families = new Map(state.draft.families.map(family => [family.id, family]))
  const ticket = state.disputes.find(item => item.id === id)
  const group = groups.get(ticket.group)
  const allocates = ticketAllocates(ticket)
  const packages = state.packages.filter(pack => ticket.packageIds.includes(pack.id))
    .sort((a, b) => {
      const first = families.get(a.familyId)
      const second = families.get(b.familyId)
      return (second.priority || 1) - (first.priority || 1) || second.size - first.size
    })
  const usable = group.products.filter(product => !isExpired(product))
  const productIds = new Set(usable.map(product => product.id))
  const remaining = plannedUse(state, (pack, line) => ticket.packageIds.includes(pack.id) && productIds.has(line.productId))
  const recipients = packages.map(pack => ({
    pack,
    family: families.get(pack.familyId),
    need: pack.needs.find(item => item.group === ticket.group).quantity,
  }))
  const stock = usable.filter(product => remaining.get(product.id) > 0 &&
    recipients.some(({ family }) => !familyExcludes(family, product)))
  const available = stock.reduce((sum, product) => sum + remaining.get(product.id), 0)
  const needed = recipients.reduce((sum, item) => sum + item.need, 0)
  const picked = new Map((draft?.allocations ?? (ticket.resolved
    ? packages.flatMap(pack => pack.lines.map(line => ({ ...line, packageId: pack.id })))
    : ticket.pending ?? [])).map(line => [line.packageId + '/' + line.productId, line.quantity]))

  const controls = allocates ? `<div class="ticket-stats">
      <div><span>Есть для выдачи</span><strong>${available}</strong></div>
      <div><span>Запросили семьи</span><strong>${needed}</strong></div>
      <div><span>Разложено</span><strong data-dispute-total aria-live="polite"></strong></div>
    </div>
    <div class="ticket-section-heading"><h3>Выберите получателей</h3>
      ${button('Распределить по приоритету', 'suggest-dispute', { id })}</div>
    <ul class="ticket-products">${stock.map((product, index) => {
      const title = productTitle(product)
      const choices = recipients.filter(({ family }) => !familyExcludes(family, product))
      return `<li class="ticket-product" data-ticket-product="${escape(product.id)}" data-title="${escape(title)}" data-unit="${escape(product.unit)}" data-available="${remaining.get(product.id)}">
        <div class="ticket-product-title">${productPhoto(product) || icon('box')}<div><strong>${escape(title)}</strong>
          <div class="ticket-product-stock" data-dispute-stock></div></div></div>
        <div class="ticket-product-controls">
          <label class="sr-only" for="ticket-recipient-${index}">Получатель для ${escape(title)}</label>
          <select id="ticket-recipient-${index}" data-ticket-recipient>
            <option value="">Выбрать семью</option>
            ${choices.map(({ pack, family }) => `<option value="${escape(pack.id)}">${escape(family.name)} · ${priorityLabel(family)}</option>`).join('')}
          </select>
          <input type="number" min="1" step="1" value="1" aria-label="Количество для ${escape(title)}" data-ticket-quantity hidden>
          <button type="button" class="button" data-ticket-add>Положить</button>
        </div>
        <div class="ticket-assigned">
          ${choices.map(({ pack, family }) => `<span class="ticket-recipient" data-ticket-chip hidden>
            <input type="hidden" data-product="${escape(product.id)}" data-package="${escape(pack.id)}"
              value="${picked.get(pack.id + '/' + product.id) ?? 0}">
            ${escape(family.name)} <span data-ticket-count></span>
            <button type="button" data-ticket-remove aria-label="Вернуть одну упаковку в тикет — ${escape(title)}, ${escape(family.name)}">${icon('x')}</button>
          </span>`).join('')}
        </div>
      </li>`
    }).join('')}</ul>`
    : ''

  const content = `
    <div class="ticket-section-heading"><h3>Что получат семьи</h3></div>
    <p class="ticket-drop-help field-help">Перетащите товар на строку семьи.</p>
    <ul class="ticket-families">
      ${recipients.map(({ pack, family, need }) => {
        const assigned = allocates ? 0 : pack.lines.filter(line => productIds.has(line.productId))
          .reduce((sum, line) => sum + line.quantity, 0)
        const replacements = pack.lines.filter(line => {
          return draft?.baseline?.has(pack.id) && line.quantity > (draft.baseline.get(pack.id).get(line.productId) ?? 0)
        }).map(line => {
          const product = state.draft.products.find(item => item.id === line.productId)
          const added = line.quantity - (draft.baseline.get(pack.id).get(line.productId) ?? 0)
          return `<span data-package-product="${escape(line.productId)}">${escape(productTitle(product))} × ${added}</span>`
        })
        return `<li class="ticket-family" tabindex="-1" data-packing-target="${escape(pack.id)}" data-ticket-package="${escape(pack.id)}" data-needed="${need}" data-assigned="${assigned}">
          <div class="ticket-family-title"><strong>${escape(family.name)}</strong><small>${family.size} чел. · нужно ${need}</small>${priorityBadge(family)}</div>
          <strong class="ticket-shortfall" data-ticket-shortfall></strong>
          <p class="ticket-replacements" data-ticket-received hidden></p>
          ${family.priorityReason ? `<p class="ticket-family-note"><strong>Причина приоритета:</strong> ${escape(family.priorityReason)}</p>` : ''}
          ${family.notes ? `<p class="ticket-family-note">${escape(family.notes)}</p>` : ''}
          ${replacements.length ? `<p class="ticket-replacements">Добавлено в пакет ${replacements.join(', ')}</p>` : ''}
          <details class="ticket-answer" ${draft?.openAnswers?.has(pack.id) ? 'open' : ''}>
            <summary>Ответ по пакету <span data-ticket-answer-state></span></summary>
            <label class="field"><span class="sr-only">Ответ по пакету · ${escape(family.name)}</span>
              <textarea data-ticket-answer="${escape(pack.id)}" rows="2" maxlength="500" placeholder="Например, заменили макароны на рис">${escape(draft?.packageComments?.[pack.id] ?? ticket.packageComments?.[pack.id] ?? '')}</textarea>
            </label>
          </details>
        </li>`
      }).join('')}
    </ul>
    <div data-ticket-move hidden></div>
    <div class="ticket-confirm" ${ticket.comment ? '' : 'hidden'}>
      <label class="packing-checkbox" data-shortage-confirm hidden>
        <input type="checkbox" name="acceptShortage" ${draft?.accepted ? 'checked' : ''}>Подтверждаю решение по тикету
      </label>
      ${ticket.comment ? `<p class="field-help">Прежний комментарий к тикету: ${escape(ticket.comment)}</p>` : ''}
    </div>
    ${controls}`
  const heading = allocates ? 'Кому достанется товар' : ticketLabel(ticket)
  return `<section class="panel ticket-editor" aria-labelledby="ticket-editor-title">
    <form data-form="resolve-dispute" data-id="${escape(id)}">
      <header class="dialog-head"><h3 id="ticket-editor-title" tabindex="-1">${escape(heading)} · ${escape(group.name)}</h3>
        <button class="icon-button" aria-label="Свернуть решение" type="button" data-action="collapse-ticket">${icon('x')}</button></header>
      <div class="dialog-fields"><p class="form-error" role="alert" hidden></p>${content}</div>
      <footer class="dialog-actions"><button class="button primary" type="submit">Сохранить и закрыть тикет</button></footer>
    </form>
  </section>`
}

export function readAllocations(form) {
  return Array.from(form.querySelectorAll('[data-product]'), input => ({
    packageId: input.dataset.package, productId: input.dataset.product, quantity: Number(input.value),
  })).filter(item => item.quantity > 0)
}

export function readTicketComments(form) {
  return Object.fromEntries([...form.querySelectorAll('[data-ticket-answer]')]
    .map(answer => [answer.dataset.ticketAnswer, answer.value]))
}

function updateAnswerState(answer) {
  const status = answer.closest('.ticket-answer').querySelector('[data-ticket-answer-state]')
  const filled = answer.value.trim() !== ''
  status.textContent = filled ? 'Заполнен' : answer.required ? 'Нужен ответ' : ''
  status.dataset.missing = String(!filled && answer.required)
  answer.setCustomValidity(!filled && answer.required ? 'Укажите причину недостачи или замену.' : '')
}

export function updateDisputeTotal(form) {
  const byPackage = new Map()
  const labels = new Map([...form.querySelectorAll('[data-ticket-product]')].map(row => [row.dataset.ticketProduct, row.dataset.title]))
  const items = new Map()
  for (const { packageId, productId, quantity } of readAllocations(form)) {
    byPackage.set(packageId, (byPackage.get(packageId) ?? 0) + quantity)
    if (!items.has(packageId)) items.set(packageId, [])
    items.get(packageId).push({ productId, title: labels.get(productId), quantity })
  }
  const packages = new Map()
  let missing = 0
  for (const family of form.querySelectorAll('[data-ticket-package]')) {
    const { ticketPackage, assigned, needed } = family.dataset
    const received = Number(assigned) + (byPackage.get(ticketPackage) ?? 0)
    const shortfall = Number(needed) - received
    const output = family.querySelector('[data-ticket-shortfall]')
    output.textContent = shortfall > 0 ? `Получит ${received} из ${needed} · не хватает ${shortfall}` : `Получит ${needed} из ${needed} ✓`
    const assignedItems = family.querySelector('[data-ticket-received]')
    assignedItems.hidden = !items.has(ticketPackage)
    assignedItems.innerHTML = (items.get(ticketPackage) ?? []).map(({ productId, title, quantity }) => `
      <span class="ticket-recipient" data-package-product="${escape(productId)}">${escape(title)} × ${quantity}
        <button type="button" data-ticket-remove="${escape(productId)}" aria-label="Вернуть одну упаковку в тикет — ${escape(title)}">${icon('x')}</button>
      </span>`).join('')
    family.dataset.covered = String(shortfall <= 0)
    const answer = family.querySelector('[data-ticket-answer]')
    answer.required = shortfall > 0
    updateAnswerState(answer)
    packages.set(ticketPackage, Number(needed))
    missing += Math.max(0, shortfall)
  }
  for (const row of form.querySelectorAll('[data-ticket-product]')) {
    const fields = [...row.querySelectorAll('[data-product]')]
    const free = Number(row.dataset.available) - fields.reduce((sum, field) => sum + Number(field.value), 0)
    const capacity = new Map(fields.map(({ dataset: { package: id } }) =>
      [id, Math.max(0, Math.min(free, packages.get(id) - (byPackage.get(id) ?? 0)))]))
    const select = row.querySelector('[data-ticket-recipient]')
    const amount = row.querySelector('[data-ticket-quantity]')
    const add = row.querySelector('[data-ticket-add]')
    const stockLabel = row.querySelector('[data-dispute-stock]')
    select.disabled = ![...capacity.values()].some(quantity => quantity > 0)
    select.closest('.ticket-product-controls').hidden = select.disabled
    const stockText = select.disabled ? 'Останется на складе' : 'Можно разложить'
    stockLabel.textContent = free > 0 ? stockText + ' · ' + formatQuantity(free, row.dataset.unit) : 'Всё разложено'
    for (const option of [...select.options].slice(1)) option.disabled = capacity.get(option.value) === 0
    if (select.selectedOptions[0]?.disabled) select.value = ''
    const max = capacity.get(select.value) ?? 0
    amount.hidden = max <= 1
    amount.disabled = amount.hidden
    amount.max = Math.max(1, max)
    amount.value = String(Math.max(1, Math.min(Math.floor(Number(amount.value)) || 1, max)))
    add.disabled = max === 0
    for (const field of fields) {
      const chip = field.closest('[data-ticket-chip]')
      chip.hidden = Number(field.value) === 0
      chip.querySelector('[data-ticket-count]').textContent = '× ' + field.value
    }
  }
  const totalOutput = form.querySelector('[data-dispute-total]')
  if (totalOutput) totalOutput.textContent = [...byPackage.values()].reduce((sum, quantity) => sum + quantity, 0)
  const confirmation = form.querySelector('[data-shortage-confirm]')
  confirmation.hidden = missing === 0
  confirmation.parentElement.hidden = missing === 0 && !confirmation.parentElement.querySelector('.field-help')
  form.elements.acceptShortage.disabled = missing === 0
  form.elements.acceptShortage.required = missing > 0
  if (!missing) form.elements.acceptShortage.checked = false

}

export function mountTicketEditor(form) {
  form.addEventListener('input', event => {
    if (event.target.matches('[data-ticket-answer]')) updateAnswerState(event.target)
  })
  form.addEventListener('invalid', event => {
    if (event.target.matches('[data-ticket-answer]')) event.target.closest('.ticket-answer').open = true
  }, true)
  form.addEventListener('change', event => {
    if (event.target.matches('[data-ticket-recipient], [data-ticket-quantity]')) updateDisputeTotal(form)
  })
  form.addEventListener('click', event => {
    const button = event.target.closest('[data-ticket-add], [data-ticket-remove]')
    if (!button) return
    const family = button.closest('[data-ticket-package]')
    if (family) {
      const field = [...form.querySelectorAll('[data-product]')].find(input =>
        input.dataset.package === family.dataset.ticketPackage && input.dataset.product === button.dataset.ticketRemove)
      field.value = String(Number(field.value) - 1)
      form.elements.acceptShortage.checked = false
      updateDisputeTotal(form)
      const remaining = [...family.querySelectorAll('[data-ticket-remove]')].find(item => item.dataset.ticketRemove === button.dataset.ticketRemove)
      ;(remaining ?? family).focus({ preventScroll: true })
      form.dispatchEvent(new Event('ticket-allocation-change', { bubbles: true }))
      return
    }
    const row = button.closest('[data-ticket-product]')
    const recipient = row.querySelector('[data-ticket-recipient]')
    const amount = row.querySelector('[data-ticket-quantity]')
    const chip = button.closest('[data-ticket-chip]')
    const field = chip?.querySelector('[data-product]') ??
      [...row.querySelectorAll('[data-product]')].find(input => input.dataset.package === recipient.value)
    field.value = chip ? String(Number(field.value) - 1) : String(Number(field.value) + Math.max(1, Math.min(Math.floor(Number(amount.value)) || 1, Number(amount.max))))
    form.elements.acceptShortage.checked = false
    updateDisputeTotal(form)
    if (chip && chip.hidden) recipient.focus()
    else if (button.disabled) field.closest('[data-ticket-chip]').querySelector('button').focus()
    const detail = chip ? undefined : { packageId: field.dataset.package, productId: field.dataset.product }
    form.dispatchEvent(new CustomEvent('ticket-allocation-change', { bubbles: true, detail }))
  })
  updateDisputeTotal(form)
}
