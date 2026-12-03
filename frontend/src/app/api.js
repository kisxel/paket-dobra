export const base = scope => '/api/v1/shifts/' + scope

export async function request(url, { method = 'GET', version, body } = {}) {
  const headers = { Accept: 'application/json' }
  if (version !== undefined) headers['If-Match'] = '"' + version + '"'
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let response
  try {
    response = await fetch(url, { method, headers, body: JSON.stringify(body), cache: 'no-store' })
  } catch {
    throw new Error('Сервер недоступен. Проверьте, запущено ли приложение.')
  }

  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    throw new Error(data?.message || 'Сервер не ответил на запрос. Обновите страницу.')
  }
  return data
}
