const motion = matchMedia('(prefers-reduced-motion: reduce)')

export function animatePackingLanes(packages, direction) {
  if (motion.matches) return
  for (const [index, lane] of [...packages.querySelectorAll('.packing-lane')].entries()) {
    lane.animate([
      { opacity: .35, translate: direction ? `${Math.sign(direction) * 13}px 0` : '0 8px' },
      { opacity: 1, translate: '0 0' },
    ], { delay: index * 45, duration: 250, easing: 'cubic-bezier(.2, .7, .3, 1)', fill: 'backwards' })
  }
}

export function highlightPackingProduct(container, packageId, productId) {
  const id = CSS.escape(packageId)
  const product = `[data-package-product="${CSS.escape(productId)}"]`
  const card = container.querySelector(`[data-pack-id="${id}"]`)
  const row = card?.querySelector(product)
  const list = row?.closest('.packing-package-tokens')
  if (list) {
    const bounds = list.getBoundingClientRect()
    const position = row.getBoundingClientRect()
    if (position.top < bounds.top || position.bottom > bounds.bottom) {
      list.scrollTop += position.top - bounds.top - 5
    }
  }

  const ticketRow = container.querySelector(`[data-ticket-package="${id}"] ${product}`)
  for (const element of [row ?? card, ticketRow].filter(Boolean)) {
    const color = getComputedStyle(element).backgroundColor
    const frames = motion.matches
      ? [{ backgroundColor: '#cde9bd' }, { backgroundColor: '#cde9bd' }]
      : [{ backgroundColor: '#cde9bd', boxShadow: 'inset 0 0 0 2px #6aa45b' },
         { backgroundColor: color, boxShadow: 'inset 0 0 0 0 #6aa45000' }]
    element.animate(frames, { duration: 650, easing: 'ease-out' })
  }
}
