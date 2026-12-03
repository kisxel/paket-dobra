import L from 'leaflet'
import 'leaflet/dist/leaflet.css'

export function mountRaster(element, scene, onTileStatus) {
  const map = L.map(element, {
    scrollWheelZoom: false,
    zoomControl: false,
  })
  const latLng = ([lng, lat]) => [lat, lng]
  let loaded = false

  L.control.zoom({ zoomInTitle: 'Приблизить', zoomOutTitle: 'Отдалить' }).addTo(map)
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map)
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).on('tileload', () => {
    loaded = true
    onTileStatus('ready')
  }).on('tileerror', () => {
    if (!loaded) onTileStatus('schematic')
  }).addTo(map)

  let pickMarker
  const setPoint = coordinates => {
    if (!pickMarker) {
      pickMarker = L.circleMarker(coordinates, { radius: 8, color: 'white', fillColor: '#34743b', fillOpacity: 1 })
        .addTo(map)
    } else {
      pickMarker.setLatLng(coordinates)
    }
  }
  if (scene.selected) setPoint(latLng(scene.selected))
  if (scene.onPick) map.on('click', event => {
    setPoint(event.latlng)
    scene.onPick({ lat: event.latlng.lat, lng: event.latlng.wrap().lng })
  })

  const points = scene.markers?.map(mark => {
    const point = latLng(mark.point)
    const icon = L.divIcon({ className: 'handoff-pin-wrapper', html: mark.element(), iconSize: [36, 36], iconAnchor: [18, 18] })
    L.marker(point, { icon, interactive: false }).addTo(map)
    return point
  }) ?? []
  if (points.length > 1) map.fitBounds(points, { padding: [42, 42], maxZoom: 15 })
  else map.setView(latLng(scene.center), 13)
  return { resize: () => map.invalidateSize(), dispose: () => map.remove() }
}
