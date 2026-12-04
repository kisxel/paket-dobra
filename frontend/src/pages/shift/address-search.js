import { pagesDemo, request } from '../../app/api.js'

export function mountAddressSearch(dialog, nearby, onPoint) {
  const input = dialog.querySelector('[name=address]')
  const suggestions = dialog.querySelector('.address-suggestions')
  const status = dialog.querySelector('.address-status')
  let timer
  let pending

  function clear() {
    window.clearTimeout(timer)
    pending?.abort()
    suggestions.hidden = true
    suggestions.replaceChildren()
    status.hidden = true
  }

  function message(text) {
    status.textContent = text
    status.hidden = false
  }

  async function search(query) {
    const controller = new AbortController()
    pending = controller
    message('Ищем адрес…')
    const params = new URLSearchParams({ q: query })
    if (nearby) {
      params.set('lat', nearby.lat)
      params.set('lng', nearby.lng)
    }
    try {
      const places = await request('/api/v1/address-suggestions?' + params, { signal: controller.signal })
      if (controller.signal.aborted) return
      for (const place of places) {
        const option = document.createElement('button')
        option.type = 'button'
        option.textContent = place.label
        option.addEventListener('click', () => {
          clear()
          input.value = place.address
          onPoint(place.point ?? null)
          message(place.point ? 'Дом отмечен на карте.' : 'Уточните номер дома или выберите точку на карте.')
          input.focus()
        })
        suggestions.append(option)
      }
      suggestions.hidden = places.length === 0
      if (pagesDemo) {
        message(places.length ? 'Адреса учебной смены.' : 'Среди учебных адресов совпадений нет. Введите адрес или отметьте точку вручную.')
      } else {
        message(places.length ? 'Данные адресов: OpenStreetMap · Photon' : 'Адрес не найден. Уточните улицу или номер дома.')
      }
    } catch {
      if (!controller.signal.aborted) message('Поиск недоступен. Адрес и точку можно указать вручную.')
    }
  }

  input.addEventListener('input', () => {
    clear()
    onPoint(null)
    const query = input.value.trim()
    if ([...query].length >= 3) timer = window.setTimeout(() => search(query), 350)
  })
  input.addEventListener('keydown', event => {
    const first = suggestions.querySelector('button')
    if (!first) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      first.focus()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      clear()
    }
  })
  return clear
}
