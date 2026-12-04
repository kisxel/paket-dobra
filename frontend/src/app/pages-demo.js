const stateKey = 'paket-dobra:pages-demo:v1'
let fallbackState = ''
let loading

async function loadDemo() {
  const moduleUrl = new URL('wasm_exec.js', document.baseURI)
  const wasmUrl = new URL('demo.wasm.gz', document.baseURI)
  for (const url of [moduleUrl, wasmUrl]) url.searchParams.set('v', import.meta.env.VITE_PAGES_VERSION)
  const [, response] = await Promise.all([import(/* @vite-ignore */ moduleUrl.href), fetch(wasmUrl)])
  const go = new globalThis.Go()
  if (!response.ok) throw new Error('Demo runtime unavailable')
  const wasm = new Response(response.body.pipeThrough(new DecompressionStream('gzip')), {
    headers: { 'Content-Type': 'application/wasm' },
  })
  const { instance } = await WebAssembly.instantiateStreaming(wasm, go.importObject)
  void go.run(instance)
  return globalThis.paketDobraDemoRequest
}

export async function demoFetch(url, { method, headers, body, signal }) {
  loading ??= loadDemo().catch(error => {
    loading = undefined
    throw error
  })
  const request = await loading

  function runRequest() {
    signal?.throwIfAborted()
    let saved = fallbackState
    try { saved = localStorage.getItem(stateKey) ?? saved } catch {}
    const result = request(method, url, headers['If-Match'] ?? '', body ?? '', saved)
    if (result.state) {
      fallbackState = result.state
      try { localStorage.setItem(stateKey, fallbackState) } catch {}
    }
    return new Response(result.body, { status: result.status, headers: { 'Content-Type': 'application/json' } })
  }

  return navigator.locks ? navigator.locks.request(stateKey, runRequest) : runRequest()
}
