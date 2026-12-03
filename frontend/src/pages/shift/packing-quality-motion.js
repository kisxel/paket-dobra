function gaugeFrame(gauge) {
  const style = getComputedStyle(gauge)
  return {
    '--quality-fill': style.getPropertyValue('--quality-fill'),
    '--gauge-color': style.getPropertyValue('--gauge-color'),
    backgroundColor: style.backgroundColor,
    color: style.color,
  }
}

export function readPackingQuality(container) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return new Map()
  return new Map([...container.querySelectorAll('.packing-quality-gauge')].map(gauge => [
    gauge.getAttribute('aria-label'),
    { frame: gaugeFrame(gauge), percent: Number(gauge.querySelector('.packing-quality-digits').dataset.shown ??
      gauge.querySelector('.packing-quality-digits').textContent) },
  ]))
}

export function animatePackingQuality(container, previous) {
  if (!previous.size) return
  for (const [index, gauge] of [...container.querySelectorAll('.packing-quality-gauge')].entries()) {
    const prior = previous.get(gauge.getAttribute('aria-label'))
    if (!prior) continue
    const digits = gauge.querySelector('.packing-quality-digits')
    const percent = Number(digits.textContent)
    const final = gaugeFrame(gauge)
    if (prior.frame['--quality-fill'] === final['--quality-fill'] && prior.percent === percent) continue

    const delay = index * 45
    const finalEdge = gauge.dataset.edge
    gauge.dataset.edge = 'false'
    const fill = gauge.animate([prior.frame, final], {
      delay, duration: 460, easing: 'cubic-bezier(.36, 0, .18, 1)', fill: 'backwards',
    })
    fill.onfinish = () => { gauge.dataset.edge = finalEdge }

    if (prior.percent === percent) continue
    const direction = percent > prior.percent ? 1 : -1
    const oldValue = String(prior.percent)
    const newValue = String(percent)
    const length = Math.max(oldValue.length, newValue.length)
    const before = oldValue.padStart(length, '\u00a0')
    const after = newValue.padStart(length, '\u00a0')
    digits.replaceChildren()
    digits.dataset.shown = String(prior.percent)

    let roll
    for (let digit = length - 1; digit >= 0; digit--) {
      const slot = document.createElement('span')
      slot.className = 'packing-quality-digit'
      digits.prepend(slot)
      if (before[digit] === after[digit]) {
        slot.textContent = after[digit]
        continue
      }

      const outgoing = document.createElement('span')
      const incoming = document.createElement('span')
      outgoing.textContent = before[digit]
      incoming.textContent = after[digit]
      slot.append(outgoing, incoming)
      const options = { delay: delay + 35 + (length - 1 - digit) * 32, duration: 290,
        easing: 'cubic-bezier(.36, 0, .18, 1)', fill: 'both' }
      outgoing.animate([{ translate: '0 0' }, { translate: `0 ${-direction * 110}%` }], options)
      roll = incoming.animate([{ translate: `0 ${direction * 110}%` }, { translate: '0 0' }], options)
    }
    roll.onfinish = () => {
      digits.textContent = percent
      delete digits.dataset.shown
    }
  }
}
