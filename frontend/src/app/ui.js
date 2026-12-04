const substitutions = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => substitutions[char])
export const productTitle = product => [product.name, product.pack].filter(Boolean).join(' · ')

export function productPhoto(product) {
  const src = product.image?.startsWith('/catalog/') ? import.meta.env.BASE_URL + product.image.slice(1) : product.image
  return product.image
    ? `<img class="product-photo" src="${escape(src)}" alt="" width="50" height="50" loading="lazy">`
    : ''
}

export function productSource(product) {
  return product.source
    ? `<a class="product-source" href="${escape(product.source)}" target="_blank" rel="noopener noreferrer">Карточка в «Пятёрочке»</a>`
    : ''
}

const nutrientNumber = new Intl.NumberFormat('ru', { maximumFractionDigits: 2 })
export function nutritionText(nutrition) {
  const { protein, fat, carbs, kcal } = nutrition
  const number = value => nutrientNumber.format(value)
  return `На 100 г: белки ${number(protein)} г · жиры ${number(fat)} г · углеводы ${number(carbs)} г · ${number(kcal)} ккал`
}

export const packageStatus = {
  planned: 'На проверке',
  approved: 'Утверждён к сборке',
  packed: 'Ожидает выдачи курьеру',
  handedOff: 'Передано курьеру',
}

export function badge(status) {
  return `<span class="badge ${status}">${packageStatus[status]}</span>`
}

const priorityNumber = new Intl.NumberFormat('ru', { maximumFractionDigits: 2 })

export function priorityLabel(family) {
  return `Приоритет ×${priorityNumber.format(family.priority || 1)}`
}

export function priorityBadge(family) {
  return `<span class="family-priority${family.priority > 1 ? ' family-priority-high' : ''}">${priorityLabel(family)}</span>`
}

export const isAssembled = pack => pack.status === 'packed' || pack.status === 'handedOff'

const paths = {
  box: 'M3 8l9-5 9 5v9l-9 5-9-5V8zm0 0l9 5 9-5m-9 5v9',
  'single-view': 'M3 5h18v14H3z',
  'split-view': 'M3 5h18v14H3zm9 0v14',
  home: 'm3 10 9-7 9 7v10H3V10zm6 10v-6h6v6',
  pin: 'M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0zM12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  route: 'M6 17a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm12-16a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM9 20h7a4 4 0 0 0 0-8H8a4 4 0 0 1 0-8h7',
  check: 'm4 12 5 5L20 6',
  plus: 'M12 5v14M5 12h14',
  edit: 'm4 16 12-12 4 4L8 20H4v-4zm10-10 4 4',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm5-2 5 5',
  users: 'M7 14a6 6 0 0 0-6 6m14 0a6 6 0 0 0-6-6h-2m10-1a5 5 0 0 1 6 5M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm2-3a4 4 0 0 1 0 8',
  tools: 'm8 5-6 7 6 7m8-14 6 7-6 7m-2-16-4 18',
  x: 'm5 5 14 14m0-14L5 19',
  print: 'M6 8V3h12v5M6 17H3V8h18v9h-3M6 13h12v8H6z',
}
export function icon(name, classes = '') {
  return `<svg class="icon ${classes}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
}

export function plural(count, forms) {
  const ten = count % 10
  const hundred = count % 100
  return forms[hundred >= 11 && hundred <= 14 ? 2 : ten === 1 ? 0 : ten >= 2 && ten <= 4 ? 1 : 2]
}

const unitForms = new Map([
  ['упаковка', ['упаковка', 'упаковки', 'упаковок']],
  ['пачка', ['пачка', 'пачки', 'пачек']],
  ['банка', ['банка', 'банки', 'банок']],
  ['бутылка', ['бутылка', 'бутылки', 'бутылок']],
  ['пакет', ['пакет', 'пакета', 'пакетов']],
  ['коробка', ['коробка', 'коробки', 'коробок']],
])

export function formatQuantity(count, unit) {
  const forms = unitForms.get(unit.toLocaleLowerCase('ru'))
  return `${count} ${forms ? plural(count, forms) : unit}`
}

export function formatDate(date) {
  return new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date))
}

export function button(text, action, options = {}) {
  const { id, style = '', glyph = '', disabled = false } = options
  return `<button type="button" class="button ${style}" data-action="${action}"
    ${id ? 'data-id="' + escape(id) + '"' : ''} ${disabled ? 'disabled' : ''}>
    ${glyph ? icon(glyph) : ''}${escape(text)}</button>`
}
