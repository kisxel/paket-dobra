export function mountToast(root) {
  const toast = document.createElement('div')
  toast.id = 'toast'
  toast.setAttribute('role', 'status')
  toast.hidden = true
  root.after(toast)

  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  let timer
  let animation

  function dismiss() {
    clearTimeout(timer)
    if (toast.hidden) return
    const opacity = getComputedStyle(toast).opacity
    const translate = getComputedStyle(toast).translate
    animation?.cancel()
    if (motion.matches) {
      toast.hidden = true
      return
    }
    const exit = toast.animate([
      { opacity, translate },
      { opacity: 0, translate: '0 7px' },
    ], { duration: 160, easing: 'ease-in', fill: 'forwards' })
    animation = exit
    exit.onfinish = () => {
      if (animation !== exit) return
      toast.hidden = true
      exit.cancel()
      animation = undefined
    }
  }

  return (text, kind) => {
    if (!text) {
      dismiss()
      return
    }
    clearTimeout(timer)
    animation?.cancel()
    toast.dataset.kind = kind
    toast.hidden = false
    toast.textContent = text
    if (!motion.matches) {
      animation = toast.animate([
        { opacity: 0, translate: '0 8px' },
        { opacity: 1, translate: '0 0' },
      ], { duration: 200, easing: 'cubic-bezier(.2, .7, .3, 1)' })
    }
    timer = setTimeout(dismiss, 2000)
  }
}
