export const base = scope => '/api/v1/shifts/' + scope
export const pagesDemo = import.meta.env.VITE_PAGES_DEMO === '1'

export async function request(url, { method = 'GET', version, body, signal } = {}) {
  const headers = { Accept: 'application/json' }
  if (version !== undefined) headers['If-Match'] = '"' + version + '"'
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let response
  try {
    const options = { method, headers, body: JSON.stringify(body), cache: 'no-store', signal }
    if (pagesDemo) {
      const { demoFetch } = await import('./pages-demo.js')
      response = await demoFetch(url, options)
    } else {
      response = await fetch(url, options)
    }
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error(pagesDemo ? 'Не удалось запустить демоверсию. Обновите страницу.'
      : 'Сервер недоступен. Проверьте, запущено ли приложение.')
  }

  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    throw new Error(data?.message || 'Сервер не ответил на запрос. Обновите страницу.')
  }
  return data
}
