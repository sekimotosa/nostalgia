import { createChunkStream } from './stream.js'

// Keep the queue in the stream so a jump never waits behind a whole
// valley of obsolete requests. Only the active job crosses the boundary.
export function createWorkerStream(options = {}, spawn = () =>
  new Worker(new URL('./terrain-worker.js', import.meta.url), { type: 'module' })) {
  let worker, job
  function stop(error) {
    worker?.terminate()
    worker = null
    job?.reject(error)
    job = null
  }

  function build(cx, cz, options) {
    return new Promise((resolve, reject) => {
      if (!worker) {
        worker = spawn()
        worker.onmessage = ({ data }) => {
          if (data.error != null) job.reject(new Error(data.error))
          else job.resolve(data.terrain)
          job = null
        }
        worker.onerror = event => stop(new Error(event.message || 'Terrain worker failed'))
        worker.onmessageerror = () => stop(new Error('Unreadable terrain result'))
      }
      job = { resolve, reject }
      try { worker.postMessage({ cx, cz, options }) }
      catch (error) { stop(error) }
    })
  }

  const stream = createChunkStream({ ...options, build, maxPending: 1 })
  const dispose = stream.dispose
  stream.dispose = () => {
    dispose()
    stop(new Error('Terrain stream disposed'))
  }
  return stream
}
