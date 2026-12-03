import { button, escape, formatDate, icon, isAssembled } from '../../app/ui.js'
import { packageTiming } from '../../app/package-timing.js'

function yandexButton(origin, destination) {
  const waypoints = [origin, destination].map(place => place.point
    ? [place.point.lat, place.point.lng].join(',')
    : place.address).filter(Boolean)
  if (waypoints.length < 2) return ''
  const link = 'https://yandex.ru/maps/?' + new URLSearchParams({ rtext: waypoints.join('~'), rtt: 'auto' })
  return `<a class="button" href="${escape(link)}" target="_blank" rel="noopener noreferrer">Открыть в Яндекс Картах</a>`
}

export function handoffPoints({ draft, packages }) {
  const familiesByID = new Map(draft.families.map(family => [family.id, family]))
  const points = draft.warehouse.point
    ? [{ point: draft.warehouse.point, label: 'НКО', title: 'Пункт фасовки' }]
    : []
  for (const pack of packages) {
    if (!isAssembled(pack)) continue
    const family = familiesByID.get(pack.familyId)
    if (family?.place.point) points.push({
      point: family.place.point,
      label: String(pack.number),
      title: `Пакет №${pack.number} · ${family.name}`,
    })
  }
  return points
}

function mapPanel(points) {
  return `<section class="panel handoff-map">
    <header class="panel-head"><div class="panel-title">${icon('pin')}<h3>Карта адресов</h3></div></header>
    ${points.length ? '<div class="handoff-map-area" id="handoff-map" aria-label="Карта адресов пакетов"></div>'
      : '<div class="empty"><p>Отметьте точки в карточках адресов.</p></div>'}
  </section>`
}

export function deliveryView(state, scope, points) {
  const waiting = state.packages.filter(pack => pack.status === 'packed')
    .sort((a, b) => (Date.parse(a.packedAt) || 0) - (Date.parse(b.packedAt) || 0) || a.number - b.number)
  const allHandedOff = state.packages.length > 0 && state.packages.every(pack => pack.status === 'handedOff')
  const familiesByID = new Map(state.draft.families.map(family => [family.id, family]))
  const packagesByID = new Map(state.packages.map(pack => [pack.id, pack]))
  const handoffs = [...state.routes].reverse()
  const candidates = waiting.map(pack => {
    const family = familiesByID.get(pack.familyId)
    return { ...family, pack,
      selectable: Boolean(family.place.address || family.place.point) }
  })
  const selectable = candidates.filter(candidate => candidate.selectable)

  const compose = waiting.length || !handoffs.length ? `<section class="panel handoff-compose">
    <header class="panel-head"><div class="panel-title">${icon('box')}<div><h3>Ожидают выдачи курьеру</h3><span>Готовых пакетов: ${waiting.length}</span></div></div></header>
    ${waiting.length ? `
      <form data-form="handoff" class="handoff-form">
        <label class="field"><span>Имя курьера</span><input name="volunteer" maxlength="100" required placeholder="Например, Анна"></label>
        <fieldset class="picks"><legend>Выберите пакет</legend>
          ${candidates.map(stop => `<label class="assign-row"><input type="radio" name="package" value="${escape(stop.pack.id)}" required
             ${selectable.length === 1 && stop.selectable ? 'checked' : ''} ${!stop.selectable ? 'disabled' : ''}>
            <span>№${stop.pack.number} · ${escape(stop.name)}
              <small>${escape(stop.place.address || (stop.place.point ? 'Точка на карте' : 'Укажите адрес семьи'))}</small>
              ${packageTiming(stop.pack)}
            </span></label>`).join('')}
        </fieldset>
        <p class="form-error" role="alert" hidden></p>
        <button type="submit" class="button primary" ${selectable.length ? '' : 'disabled'}>Передать курьеру</button>
      </form>`
      : `<div class="empty"><strong>Ожидаем готовые пакеты</strong>
        <p>Отметьте собранные пакеты на этапе фасовки.</p><a class="button" href="#packing">К фасовке</a></div>`}
  </section>` : ''

  return `
    <div class="section-heading">
      <div><h2>Выдача курьерам</h2><p>Выберите готовый пакет и укажите, кому его передали.</p></div>
      ${scope === 'work' && allHandedOff ? button('Завершить смену', 'next', { style: 'primary', glyph: 'check' }) : ''}
    </div>
    <div class="handoff-grid">
      ${mapPanel(points)}
      <div class="handoff-list">
      ${compose}
      ${handoffs.length ? `<section class="panel">
        <header class="panel-head"><div class="panel-title">${icon('check')}<h3>Передано курьеру</h3></div></header>
        <ul class="handoff-records">${handoffs.flatMap(handoff => handoff.stops.map(({ packageId }) => {
          const pack = packagesByID.get(packageId)
          if (!pack) return ''
          const family = familiesByID.get(pack.familyId)
          return `<li data-handoff-package="${escape(packageId)}"><div><strong>Пакет №${pack.number} · ${escape(handoff.volunteer)}</strong>
            <small>Передан <time datetime="${escape(handoff.createdAt)}">${formatDate(handoff.createdAt)}</time></small></div>
            ${yandexButton(state.draft.warehouse, family.place)}</li>`
        })).join('')}</ul>
      </section>` : ''}
      </div>
    </div>`
}

export function courierLinkView(sheet) {
  const links = sheet.stops.flatMap(stop => {
    const link = yandexButton(sheet.origin, stop.place)
    return link ? [`<div class="actions"><strong>Пакет №${stop.number}</strong> ${link}</div>`] : []
  })
  return `<main class="workspace"><header class="workspace-header"><h1>${escape(sheet.volunteer)}</h1></header>
    ${links.length ? `<div class="actions">${links.join('')}</div>` : '<p>Адреса для Яндекс Карт недоступны.</p>'}
  </main>`
}
