import { button, escape, icon, nutritionText, productPhoto, productSource, productTitle } from '../../app/ui.js'
import { familyExcludes, lotKey, productGroups } from './distribution.js'

function input(name, label, value, props = '') {
  return `<label class="field"><span>${label}</span>
    <input name="${name}" value="${escape(value)}" ${props}></label>`
}

function unitSelect(unit = '', fromCatalog = false) {
  const units = ['шт.', 'упаковка', 'пачка', 'банка', 'бутылка', 'пакет', 'коробка', 'кг', 'л']
  if (unit && !units.includes(unit)) units.push(unit)
  return `<label class="field unit-field"><span>Единица учёта</span>
    <select name="unit" required ${fromCatalog ? 'disabled' : ''}>
      <option value="" disabled ${unit ? '' : 'selected'}>Выберите единицу</option>
      ${units.map(option => `<option value="${escape(option)}" ${option === unit ? 'selected' : ''}>${escape(option)}</option>`).join('')}
    </select></label>`
}

function location(value = {}, label = 'Адрес семьи') {
  const point = value.point ?? {}
  return `
    ${input('address', label, value.address, 'maxlength="200" placeholder="Улица, дом" autocomplete="off" aria-describedby="address-status"')}
    <div class="address-suggestions" hidden></div>
    <p class="address-status field-help" id="address-status" role="status" hidden></p>
    <details class="coordinates" ${value.point ? 'open' : ''}>
      <summary>Точка на карте</summary>
      <p>Нажмите на карту или введите координаты. Адрес без координат останется в листе маршрута.</p>
      <div class="point-picker" aria-label="Выбор точки доставки"></div>
      <div class="form-grid">
        ${input('lat', 'Широта', point.lat, 'type="number" step="any" min="-90" max="90" placeholder="55.7518"')}
        ${input('lng', 'Долгота', point.lng, 'type="number" step="any" min="-180" max="180" placeholder="37.6204"')}
      </div>
    </details>`
}

function footer(id, kind) {
  return `<footer class="dialog-actions">
    ${id ? button('Удалить', 'delete-' + kind, { id, style: 'danger-button' }) : '<span></span>'}
    <div>${button('Отмена', 'close-dialog', { style: 'subtle' })}<button class="button primary" type="submit">${kind === 'product' && !id ? 'Добавить на склад' : 'Сохранить'}</button></div>
  </footer>`
}

function wrap(kind, title, id, fields) {
  return `<form data-form="${kind}" data-id="${escape(id)}">
    <header class="dialog-head"><h2>${title}</h2><button class="icon-button" aria-label="Закрыть" type="button" data-action="close-dialog">${icon('x')}</button></header>
    <div class="dialog-fields"><p class="form-error" role="alert" hidden></p>${fields}</div>
    ${footer(id, kind)}
  </form>`
}

export function formMarkup(kind, draft, id) {
  if (kind === 'settings') {
    return wrap(kind, 'Параметры смены', '', `
      ${input('name', 'Название смены', draft.name, 'required maxlength="80"')}
      ${location(draft.warehouse, 'Адрес пункта фасовки')}`)
  }
  if (kind === 'product') {
    const p = draft.products.find(item => item.id === id) ?? {}
    return wrap(kind, p.id ? 'Изменить продукт' : 'Добавить продукт', p.id, `
      <div class="catalog-search">
        <label class="field"><span>Поиск в каталоге «Пятёрочки»</span>
          <input type="search" role="combobox" aria-autocomplete="list" aria-expanded="false"
            aria-controls="catalog-results" aria-describedby="catalog-status" maxlength="100"
            placeholder="Например, гречка Увелка 450 г" autocomplete="off"></label>
        <div class="catalog-results" id="catalog-results" role="listbox" aria-label="Товары из каталога" hidden></div>
        <p class="catalog-status field-help" id="catalog-status" role="status">${p.catalogId ? 'Позиция выбрана из каталога.' : 'Выберите подсказку или заполните поля вручную.'}</p>
      </div>
      <input type="hidden" name="catalogId" value="${escape(p.catalogId)}">
      <div class="catalog-selection" ${p.catalogId ? '' : 'hidden'}>
        <div class="catalog-image">${productPhoto(p)}</div>
        <div class="catalog-details">
          <p class="catalog-nutrition field-help">${p.nutrition ? escape(nutritionText(p.nutrition)) : 'БЖУ в карточке не указаны.'}</p>
          <span class="catalog-source">${productSource(p)}</span>
        </div>
        <button type="button" class="button subtle catalog-manual">Редактировать вручную</button>
      </div>
      ${input('name', 'Название', p.name, 'required maxlength="100" placeholder="Например, рис"' + (p.catalogId ? ' readonly' : ''))}
      <div class="form-grid">
        ${unitSelect(p.unit, Boolean(p.catalogId))}
        ${input('pack', 'Фасовка', p.pack, 'maxlength="30" placeholder="Например, 450 г"' + (p.catalogId ? ' readonly' : ''))}
      </div>
      ${input('expiresOn', 'Годен до (дата с упаковки)', p.expiresOn, 'type="date" aria-describedby="expiry-form-help"')}
      <p class="field-help" id="expiry-form-help">В указанную дату выдача партии уже блокируется.</p>
      ${input('group', 'Группа для фасовки', p.group, 'maxlength="60" list="packing-groups" placeholder="Например, Макароны"')}
      <datalist id="packing-groups">${[...new Set(draft.products.map(product => product.group).filter(Boolean))].map(group => `<option value="${escape(group)}"></option>`).join('')}</datalist>
      <div class="form-grid">
        ${input('stock', p.id ? 'Есть на складе' : 'Добавить на склад', p.stock ?? 1,
          p.id ? 'type="number" required min="0" max="10000"' : 'type="number" required min="1" max="10000" aria-describedby="receipt-status"')}
        ${input('base', 'В базовый набор на семью', p.base ?? 0, 'type="number" required min="0" max="100"')}
      </div>
      ${p.id ? '' : '<p class="field-help receipt-status" id="receipt-status" role="status"></p>'}
      <p class="field-help stock-base-help">Товары одной группы закрывают общую потребность. Для базового набора берётся наибольшее число из указанных для группы.</p>`)
  }

  const f = draft.families.find(item => item.id === id) ?? { size: 1, place: {}, picks: [] }
  const groups = productGroups(draft.products)
  const overrides = new Map((f.needs ?? []).map(need => [need.group, need.quantity]))
  const legacyPicks = new Set(f.picks ?? [])
  const exclusions = new Map(draft.products.map(product => [lotKey(product), product]))
  return wrap(kind, f.id ? 'Изменить карточку семьи' : 'Добавить семью', f.id, `
    <div class="form-grid family-fields">
      ${input('name', 'Имя или код семьи', f.name, 'required maxlength="100" placeholder="Например, Семья №12"')}
      ${input('size', 'Человек', f.size, 'type="number" required min="1" max="30"')}
    </div>
    <div class="form-grid family-fields">
      <label class="field"><span>Коэффициент приоритета</span>
        <select name="priority">
          ${[1, 1.25, 1.5, 2].map(value => `<option value="${value}" ${(f.priority || 1) === value ? 'selected' : ''}>×${String(value).replace('.', ',')}</option>`).join('')}
        </select>
      </label>
      ${input('priorityReason', 'Причина приоритета', f.priorityReason, 'maxlength="240" placeholder="Например, пропустили прошлую выдачу"')}
    </div>
    <p class="field-help">При дефиците семьи с более высоким коэффициентом будут первыми в подсказке.</p>
    ${location(f.place)}
    ${input('window', 'Удобное время вручения', f.window, 'maxlength="80" placeholder="Например, 16:00–19:00"')}
    <label class="field"><span>Комментарий семьи</span><textarea name="notes" rows="3" maxlength="500" placeholder="Например, аллергия на рыбу или дома нет холодильника">${escape(f.notes)}</textarea></label>
    ${groups.size ? `<details class="family-settings" ${overrides.size ? 'open' : ''}>
      <summary>Потребности семьи</summary>
      <p class="field-help">Запишите, какие продукты нужны семье и в каком количестве. Если товара не хватит, он появится в разделе «Нужно решение». Ноль исключает группу из плана.</p>
      ${[...groups].map(([key, group]) => {
        const inherited = group.products.some(product => legacyPicks.has(product.id)) ? Math.max(1, group.base) : group.base
        return `<label class="allocation-product"><span>${escape(group.name)}</span>
          <input type="number" min="0" max="100" step="1" value="${overrides.get(key) ?? inherited}" required
            data-need="${escape(key)}" data-default="${inherited}"></label>`
      }).join('')}
    </details>
    <details class="family-settings">
      <summary>Исключить товары${f.excluded?.length ? ` (${f.excluded.length})` : ''}</summary>
      <p class="field-help">Отметьте конкретные позиции, которые проверили и решили исключить для этой семьи.</p>
      <div class="picks family-exclusions">${[...exclusions].map(([key, product]) => `<label>
        <input type="checkbox" name="excluded" value="${escape(key)}" ${draft.products.some(lot => lotKey(lot) === key && familyExcludes(f, lot)) ? 'checked' : ''}>
        <span>${escape(productTitle(product))}${productSource(product)}</span></label>`).join('')}</div>
    </details>` : '<p class="field-help">Добавьте продукты, чтобы указать потребности и исключения.</p>'}
    ${draft.products.filter(product => legacyPicks.has(product.id)).map(product => `<input type="hidden" name="picks" value="${escape(product.id)}">`).join('')}`)
}

export function readLocation(form) {
  const lat = form.get('lat').trim()
  const lng = form.get('lng').trim()
  if ((lat === '') !== (lng === '')) throw new Error('Для точки заполните широту и долготу.')
  const address = form.get('address').trim()
  return lat === '' ? { address } : { address, point: { lat: Number(lat), lng: Number(lng) } }
}
