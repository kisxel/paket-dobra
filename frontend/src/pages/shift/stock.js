import { button, escape, icon, nutritionText, productPhoto, productTitle } from '../../app/ui.js'
import { compareExpiry, expiryLabels } from './expiry.js'

const collator = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' })
const visibleRows = 10
const sorts = [
  ['added', 'По добавлению'],
  ['name', 'По названию'],
  ['most', 'Остаток по убыванию'],
  ['least', 'Остаток по возрастанию'],
  ['expiry', 'Срок годности — ближайшие'],
]

const normalize = value => String(value ?? '').toLocaleLowerCase('ru').replaceAll('ё', 'е').trim().replace(/\s+/gu, ' ')
const packKey = value => normalize(value).replace(/\s/gu, '').replaceAll(',', '.')
const searchText = value => normalize(value).replace(/(\d)(?=\p{L})/gu, '$1 ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export function productNameMatcher(query) {
  const terms = searchText(query).split(' ').filter(Boolean)
  return product => {
    const text = searchText(product.name)
    return terms.every(term => text.includes(term))
  }
}

export function readStockProduct(form) {
  const { name, pack, unit, catalogId, expiresOn } = form.elements
  return { name: name.value.trim(), pack: pack.value.trim(), unit: unit.value.trim(), catalogId: catalogId.value, expiresOn: expiresOn.value }
}

export function findStockProduct(products, receipt, exactDate = true) {
  const sameDate = product => !exactDate || (product.expiresOn ?? '') === receipt.expiresOn
  if (receipt.catalogId) return products.find(product => product.catalogId === receipt.catalogId && sameDate(product))
  const name = normalize(receipt.name)
  if (!name || !receipt.unit) return undefined
  const pack = packKey(receipt.pack)
  const unit = normalize(receipt.unit)
  return products.find(product => !product.catalogId && normalize(product.name) === name &&
    packKey(product.pack) === pack && normalize(product.unit) === unit && sameDate(product))
}

export function updateReceipt(form, products) {
  const receipt = readStockProduct(form)
  const existing = findStockProduct(products, receipt)
  const sameProduct = existing ?? findStockProduct(products, receipt, false)
  const { base, stock } = form.elements
  for (const field of [base, form.elements.group]) {
    field.disabled = Boolean(sameProduct)
    field.closest('.field').hidden = Boolean(sameProduct)
  }
  form.querySelector('.stock-base-help').hidden = Boolean(sameProduct)
  const status = form.querySelector('.receipt-status')
  const added = Number(stock.value)
  stock.max = String(10000 - (existing?.stock ?? 0))
  status.textContent = existing
    ? `В этой партии: ${existing.stock}. После приёмки: ${existing.stock + added}.`
    : sameProduct ? 'Партия с другим сроком годности появится отдельной строкой.'
      : 'Для нового товара будет создана позиция в остатках.'
}

function stockRows(products, filters, editable) {
  const visible = products.filter(productNameMatcher(filters.query))
  const byName = (a, b) => collator.compare(productTitle(a), productTitle(b))
  const byStock = (a, b) => a.stock - b.stock
  if (filters.sort === 'name') visible.sort(byName)
  if (filters.sort === 'most') visible.sort((a, b) => byStock(b, a) || byName(a, b))
  if (filters.sort === 'least') visible.sort((a, b) => byStock(a, b) || byName(a, b))
  if (filters.sort === 'expiry') visible.sort((a, b) => compareExpiry(a, b) || byName(a, b))

  return {
    count: visible.length,
    html: visible.map(product => {
      const expiry = expiryLabels(product.expiresOn)
      return `
      <tr><td><div class="stock-product">
        ${productPhoto(product)}
        <div><strong>${escape(productTitle(product))}</strong>
          <small>${escape([product.category, product.unit].filter(Boolean).join(' · '))}</small>
          ${product.catalogId ? `<small>${product.nutrition ? escape(nutritionText(product.nutrition)) : 'БЖУ в карточке не указаны.'}</small>` : ''}
        </div></div></td>
        <td>${product.stock}</td><td>${product.base || 'Доп.'}</td>
        <td><span class="expiry-label${expiry.classes}">${expiry.date}</span></td>
        <td><span class="expiry-label${expiry.classes}">${expiry.remaining}</span></td>
        <td class="row-control">${button('Править', 'product', { id: product.id, style: 'subtle', disabled: !editable })}</td></tr>`
    }).join('') || '<tr><td colspan="6" class="stock-empty">По запросу ничего не найдено.</td></tr>',
  }
}

function sizeStockViewport(viewport) {
  const table = viewport.querySelector('table')
  const rows = table.tBodies[0].rows
  if (rows.length <= visibleRows) {
    viewport.style.removeProperty('--stock-rows-height')
    return
  }
  const last = rows[visibleRows - 1].getBoundingClientRect()
  const top = table.getBoundingClientRect().top
  const scrollbar = viewport.offsetHeight - viewport.clientHeight
  viewport.style.setProperty('--stock-rows-height', `${last.bottom - top + scrollbar}px`)
}

export function mountStockViewport(root) {
  const viewport = root.querySelector('[data-stock-viewport]')
  if (!viewport) return
  const measure = () => sizeStockViewport(viewport)
  const observer = new ResizeObserver(measure)
  observer.observe(viewport.querySelector('table'))
  measure()
  return () => observer.disconnect()
}

export function stockView(products, editable, filters) {
  const rows = stockRows(products, filters, editable)
  return `<section class="panel">
    <header class="panel-head"><div class="panel-title">${icon('box')}<div><h3>Остатки</h3></div></div>
      ${button('Добавить на склад', 'product', { glyph: 'plus', disabled: !editable })}</header>
    ${products.length ? `
      <div class="stock-filters">
        <label class="field"><span>Поиск по остаткам</span><input type="search" data-stock-query value="${escape(filters.query)}" placeholder="Название продукта"></label>
        <label class="field"><span>Сортировка</span><select data-stock-sort>
          ${sorts.map(([id, label]) => `<option value="${id}" ${id === filters.sort ? 'selected' : ''}>${label}</option>`).join('')}
        </select></label>
      </div>
      <p class="stock-count" data-stock-count role="status">Позиций: ${rows.count} из ${products.length}</p>
      <div class="table-wrap stock-viewport" data-stock-viewport tabindex="0" role="region" aria-label="Таблица остатков"><table>
        <thead><tr><th scope="col">Продукт</th><th scope="col">На складе</th><th scope="col">На семью</th><th scope="col">Годен до</th><th scope="col">Осталось</th><th scope="col"><span class="sr-only">Действия</span></th></tr></thead>
        <tbody data-stock-rows>${rows.html}</tbody>
      </table></div>` : '<div class="empty"><strong>Остатки пока пусты</strong><p>Добавьте продукты, которые доступны для фасовки.</p></div>'}
  </section>`
}

export function updateStockView(root, products, editable, filters) {
  const rows = stockRows(products, filters, editable)
  root.querySelector('[data-stock-rows]').innerHTML = rows.html
  root.querySelector('[data-stock-count]').textContent = `Позиций: ${rows.count} из ${products.length}`
  const viewport = root.querySelector('[data-stock-viewport]')
  viewport.scrollTop = 0
  sizeStockViewport(viewport)
}
