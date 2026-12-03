const defaultCenter = [37.6204, 55.7518]
const styleUrl = import.meta.env.VITE_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/positron'
const lngLat = point => [point.lng, Math.max(-85, Math.min(85, point.lat))]

let vectorModules
function loadVector() {
  vectorModules ??= Promise.all([
    import('maplibre-gl'),
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
    import('maplibre-gl/dist/maplibre-gl.css'),
  ]).then(([sdk, worker]) => {
    sdk.setWorkerUrl(worker.default)
    return sdk
  }).catch(error => {
    vectorModules = undefined
    throw error
  })
  return vectorModules
}

function mountVector(sdk, element, scene, onReady, onFailed) {
  const map = new sdk.Map({
    container: element,
    style: styleUrl,
    center: scene.center,
    zoom: 13,
    maxZoom: 19,
    cooperativeGestures: true,
    dragRotate: false,
    touchPitch: false,
    pitchWithRotate: false,
    renderWorldCopies: false,
    attributionControl: { compact: true },
    locale: {
      'NavigationControl.ZoomIn': 'Приблизить',
      'NavigationControl.ZoomOut': 'Отдалить',
      'CooperativeGesturesHandler.WindowsHelpText': 'Масштаб меняется с Ctrl',
      'CooperativeGesturesHandler.MacHelpText': 'Масштаб меняется с ⌘',
      'CooperativeGesturesHandler.MobileHelpText': 'Перемещайте карту двумя пальцами',
    },
  })
  map.touchZoomRotate.disableRotation()
  map.addControl(new sdk.NavigationControl({ showCompass: false }), 'top-right')

  let loaded = false
  map.on('error', () => { if (!loaded) onFailed() })
  map.on('webglcontextlost', onFailed)
  map.once('load', () => {
    loaded = true
    if (scene.markers?.length) {
      const bounds = new sdk.LngLatBounds()
      for (const mark of scene.markers) {
        new sdk.Marker({ element: mark.element() }).setLngLat(mark.point).addTo(map)
        bounds.extend(mark.point)
      }
      if (scene.markers.length > 1) map.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 0 })
    }
    onReady()
  })

  if (scene.onPick) {
    const selection = new sdk.Marker({ color: '#34743b' })
    if (scene.selected) selection.setLngLat(scene.selected).addTo(map)
    map.on('click', event => {
      const position = event.lngLat.wrap()
      selection.setLngLat(position).addTo(map)
      scene.selected = [position.lng, position.lat]
      scene.center = scene.selected
      scene.onPick(position)
    })
  }

  return { resize: () => map.resize(), dispose: () => map.remove() }
}

function mount(element, scene) {
  let engine
  let disposed = false
  let fallbackStarted = false
  function setStatus(status) {
    element.dataset.mapStatus = status
  }

  const timer = window.setTimeout(fallback, 8500)
  async function fallback() {
    if (disposed || fallbackStarted) return
    fallbackStarted = true
    window.clearTimeout(timer)
    await Promise.resolve()
    if (disposed) return
    engine?.dispose()
    engine = null
    try {
      const { mountRaster } = await import('./map-raster.js')
      if (disposed) return
      engine = mountRaster(element, scene, setStatus)
      element.dataset.mapEngine = 'raster'
      setStatus('schematic')
    } catch {
      if (!disposed) setStatus('unavailable')
    }
  }

  setStatus('loading')
  loadVector().then(sdk => {
    if (disposed || fallbackStarted) return
    engine = mountVector(sdk, element, scene, () => {
      if (disposed || fallbackStarted) return
      element.dataset.mapEngine = 'vector'
      window.clearTimeout(timer)
      setStatus('ready')
    }, fallback)
  }).catch(fallback)

  return {
    resize: () => engine?.resize(),
    dispose() {
      disposed = true
      window.clearTimeout(timer)
      engine?.dispose()
    },
  }
}

export function mountPicker(element, point, select) {
  const selected = point ? lngLat(point) : null
  return mount(element, {
    center: selected ?? defaultCenter,
    selected,
    onPick: select,
  })
}

export function mountPointMap(element, points) {
  const markers = points.map(({ point, label, title }) => ({
    point: lngLat(point),
    element() {
      const pin = document.createElement('span')
      pin.className = 'handoff-pin'
      pin.title = title
      pin.textContent = label
      return pin
    },
  }))
  return mount(element, { center: markers[0].point, markers }).dispose
}
