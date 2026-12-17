import urls from './initial-urls.js'

// These optional binary assets contain gzip data (no Content-Encoding is
// required of the host). A failed download must not prevent scene startup.
export async function unpackState(url, expectedBytes) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 12000)
  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) throw new Error('HTTP ' + response.status)
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
    const data = await new Response(stream).arrayBuffer()
    if (data.byteLength !== expectedBytes) throw new Error('Invalid initial-state length')
    return data
  } finally {
    clearTimeout(timer)
  }
}

export async function initialState(name, expectedBytes) {
  if (!urls[name] || typeof DecompressionStream === 'undefined' ||
      new URLSearchParams(location.search).get('bake') === '0') return null
  try {
    return await unpackState(urls[name], expectedBytes)
  } catch {
    console.warn('Rebuilding initial state locally:', name)
    return null
  }
}
