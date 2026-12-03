import { icon } from '../../app/ui.js'
import './packing-calculation.css'

function collectSources(container, viewportSelector, itemSelector, limit) {
  const viewport = container.querySelector(viewportSelector)
  if (!viewport) return []
  const bounds = viewport.getBoundingClientRect()
  const sources = [...viewport.querySelectorAll(itemSelector)]
  const firstInView = Math.max(0, sources.findIndex(source => source.getBoundingClientRect().bottom > bounds.top))
  return [...sources.slice(firstInView), ...sources.slice(0, firstInView)]
    .slice(0, limit)
    .map(source => ({ source, bounds }))
}

function startFlights(dialog, products, families, bagPositions) {
  const scene = dialog.querySelector('.packing-calculation-scene')
  const layer = dialog.querySelector('.packing-calculation-flights')
  const bounds = scene.getBoundingClientRect()
  const arrivals = []
  const originals = []
  const items = Array.from({ length: Math.max(products.length, families.length) }, (_, index) => [
    { entry: products[index], family: false, bag: (index + 1) % bagPositions.length },
    { entry: families[index], family: true, bag: index % bagPositions.length },
  ]).flat().filter(item => item.entry)
  const lastIndex = Math.max(0, items.length - 1)
  // Keep the whole sequence the same length and let consecutive flights overlap.
  const launchSpread = Math.min(900, lastIndex * 380)
  const flightDuration = 1510 - launchSpread

  for (const [index, { entry, family, bag }] of items.entries()) {
    const { source, bounds: listBounds } = entry
    const tile = document.createElement('span')
    tile.className = 'packing-calculation-flight'
    const photo = source.querySelector('img')
    if (photo) {
      const thumbnail = photo.cloneNode()
      thumbnail.loading = 'eager'
      tile.append(thumbnail)
    } else if (family) tile.innerHTML = icon('users')
    const name = document.createElement('span')
    name.textContent = family ? source.firstChild.textContent.trim() : source.querySelector('strong').textContent
    tile.append(name)
    layer.append(tile)

    const origin = (photo || source).getBoundingClientRect()
    const tileBounds = tile.getBoundingClientRect()
    const x = Math.max(12, Math.min(origin.left, window.innerWidth - tileBounds.width - 12))
    const listEdge = Math.max(listBounds.top, Math.min(origin.top, listBounds.bottom))
    const y = Math.max(12, Math.min(listEdge, window.innerHeight + 8))
    const targetX = bounds.left + bounds.width * bagPositions[bag] / 100 - tileBounds.width / 2
    const targetY = bounds.bottom - 71
    const delay = 145 + launchSpread * index / Math.max(1, lastIndex)
    const arc = 18 + (index % 4) * 7
    const position = (left, top, scale, angle = 0) => `translate(${left}px, ${top}px) rotate(${angle}deg) scale(${scale})`
    arrivals.push(tile.animate([
      { transform: position(x, y, 1), opacity: 0 },
      { transform: position(x, y, 1), opacity: 1, offset: .1 },
      { transform: position((x + targetX) / 2, Math.min(y, targetY) - arc, .75, bag === 0 ? -8 : 8), opacity: 1, offset: .56 },
      { transform: position(targetX, targetY - 5, .45), opacity: .9, offset: .85 },
      { transform: position(targetX, targetY + 13, .22), opacity: 0 },
    ], { delay, duration: flightDuration, easing: 'ease-in-out', fill: 'both' }).finished)

    originals.push(source.animate([{ opacity: 1 }, { opacity: .22 }], {
      delay, duration: 150, fill: 'forwards',
    }))
  }
  dialog.addEventListener('close', () => originals.forEach(animation => animation.cancel()), { once: true })
  return Promise.allSettled(arrivals)
}

export function showPackingCalculation(container, firstCalculation) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const playAnimation = firstCalculation && !motion.matches
  const products = playAnimation ? collectSources(container, '[data-stock-viewport]', '.stock-product', 10) : []
  const families = playAnimation ? collectSources(container, '[data-family-viewport]', '.family-row h4', 6) : []
  const bagPositions = families.length < 2 ? [50] : families.length === 2 ? [29, 71] : [18, 50, 82]
  const dialog = document.createElement('dialog')
  dialog.className = 'packing-calculation'
  if (playAnimation) dialog.classList.add('packing-calculation-animated')
  dialog.setAttribute('aria-label', 'Расчёт фасовки')
  dialog.innerHTML = `
    <h2 role="status">Рассчитываем фасовку</h2>
    <p>Распределяем продукты по семьям</p>
    ${playAnimation ? `
      <div class="packing-calculation-scene" aria-hidden="true">
        ${bagPositions.map((position, index) => `
          <div class="packing-calculation-back" style="--bag: ${position}%; --rise-delay: ${index * 65}ms"></div>
          <div class="packing-calculation-bag" style="--bag: ${position}%; --rise-delay: ${index * 65}ms">
            <span class="packing-calculation-stamp">${icon('box')}${icon('check')}</span>
          </div>`).join('')}
      </div>
      <div class="packing-calculation-flights" aria-hidden="true"></div>` : ''}`
  dialog.addEventListener('cancel', event => event.preventDefault())
  dialog.addEventListener('close', () => dialog.remove(), { once: true })
  container.append(dialog)
  dialog.showModal()

  const flights = playAnimation ? startFlights(dialog, products, families, bagPositions) : null
  return {
    dialog,
    async complete() {
      if (!flights) return
      await flights
      dialog.classList.add('packing-calculation-complete')
      dialog.querySelector('h2').textContent = 'Фасовка рассчитана'
      dialog.querySelector('p').textContent = 'Пакеты готовы к проверке'
      if (!motion.matches) await new Promise(resolve => setTimeout(resolve, 280))
    },
  }
}
