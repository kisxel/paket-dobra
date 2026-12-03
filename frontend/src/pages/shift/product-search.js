import { escape, nutritionText, productPhoto, productSource } from '../../app/ui.js'

export function mountProductSearch(dialog) {
  const search = dialog.querySelector('.catalog-search')
  const input = search.querySelector('input')
  const list = search.querySelector('[role=listbox]')
  const status = search.querySelector('[role=status]')
  const selection = dialog.querySelector('.catalog-selection')
  const nutrition = selection.querySelector('.catalog-nutrition')
  const image = selection.querySelector('.catalog-image')
  const source = selection.querySelector('.catalog-source')
  const fields = dialog.querySelector('form').elements
  const manual = selection.querySelector('.catalog-manual')
  const hint = 'Выберите подсказку или заполните поля вручную.'
  let items = []
  let active = -1
  let timer
  let pending

  function highlight(index) {
    active = index
    for (const [i, option] of Array.from(list.children).entries()) {
      option.setAttribute('aria-selected', String(i === index))
    }
    if (index < 0) {
      input.removeAttribute('aria-activedescendant')
      return
    }
    const option = list.children[index]
    input.setAttribute('aria-activedescendant', option.id)
    option.scrollIntoView({ block: 'nearest' })
  }

  function hide() {
    clearTimeout(timer)
    pending?.abort()
    items = []
    highlight(-1)
    list.hidden = true
    list.replaceChildren()
    input.setAttribute('aria-expanded', 'false')
    status.textContent = fields.catalogId.value ? 'Позиция выбрана из каталога.' : hint
  }

  function choose(index) {
    const item = items[index]
    fields.catalogId.value = item.id
    for (const key of ['name', 'pack']) {
      fields[key].value = item[key]
      fields[key].readOnly = true
    }
    if (!Array.from(fields.unit.options).some(option => option.value === item.unit)) {
      fields.unit.add(new Option(item.unit, item.unit))
    }
    fields.unit.value = item.unit
    fields.unit.disabled = true
    if (!fields.group.value && item.category === 'Макароны') fields.group.value = item.category
    nutrition.textContent = item.nutrition ? nutritionText(item.nutrition) : 'БЖУ в карточке не указаны.'
    image.innerHTML = productPhoto(item)
    source.innerHTML = productSource(item)
    selection.hidden = false
    input.value = ''
    fields.catalogId.dispatchEvent(new Event('change', { bubbles: true }))
    hide()
    fields.stock.focus()
  }

  async function find(query) {
    const controller = new AbortController()
    pending = controller
    try {
      const url = '/api/v1/product-suggestions?' + new URLSearchParams({ q: query })
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } })
      if (!response.ok) throw new Error()
      const result = await response.json()
      if (controller.signal.aborted) return
      items = result.items
      list.innerHTML = items.map((item, index) => `
        <div class="catalog-option" id="catalog-item-${index}" role="option" aria-selected="false" data-index="${index}">
          <span class="catalog-image">${productPhoto(item)}</span>
          <span><strong>${escape(item.name)}</strong><small>${escape(item.category)}</small></span>
          <span class="catalog-pack">${escape(item.pack)}</span>
        </div>`).join('')
      list.hidden = !items.length
      input.setAttribute('aria-expanded', String(Boolean(items.length)))
      status.textContent = !items.length ? 'Совпадений нет. Уточните запрос или добавьте продукт вручную.'
        : !query ? 'Популярные позиции. Начните вводить название или фасовку.'
          : result.total > items.length ? `Первые ${items.length} из ${result.total} совпадений. Уточните запрос.`
            : `Найдено позиций: ${result.total}`
    } catch {
      if (!controller.signal.aborted) status.textContent = 'Каталог недоступен. Поля можно заполнить вручную.'
    }
  }

  function schedule() {
    hide()
    const query = input.value.trim()
    timer = setTimeout(() => find(query), query ? 160 : 0)
  }

  input.addEventListener('focus', schedule)
  input.addEventListener('input', schedule)
  input.addEventListener('blur', hide)
  input.addEventListener('keydown', event => {
    if (event.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (items.length && !event.repeat) choose(active < 0 ? 0 : active)
    } else if (event.key === 'Escape' && !list.hidden) {
      event.preventDefault()
      hide()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (items.length) {
        const index = event.key === 'ArrowDown' ? active + 1 : (active < 0 ? items.length - 1 : active - 1)
        highlight((index + items.length) % items.length)
      } else schedule()
    }
  })
  list.addEventListener('mousedown', event => event.preventDefault())
  list.addEventListener('click', event => {
    const option = event.target.closest('[data-index]')
    if (option) choose(Number(option.dataset.index))
  })
  manual.addEventListener('click', () => {
    fields.catalogId.value = ''
    for (const key of ['name', 'pack']) fields[key].readOnly = false
    fields.unit.disabled = false
    selection.hidden = true
    status.textContent = hint
    fields.catalogId.dispatchEvent(new Event('change', { bubbles: true }))
    fields.name.focus()
  })
  return hide
}
