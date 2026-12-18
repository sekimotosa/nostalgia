import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createWorkerStream } from '../src/world/worker-stream.js'
import { chunkTerrain } from '../src/world/chunk-terrain.js'

function harness() {
  const workers = [], requests = []
  const stream = createWorkerStream({ step: 8, buildsPerTick: 10, retryTicks: 1, loadRadius: 64 }, () => {
    const worker = {
      postMessage(data) { requests.push(data) },
      terminate() { this.stopped = true }
    }
    workers.push(worker)
    return worker
  })
  return { workers, requests, stream }
}

test('a jump discards stale terrain and sends the new location next', async () => {
  const { stream, workers, requests } = harness()
  stream.update(0, 0)
  assert.equal(workers.length, 0)
  stream.update(672, 672)
  stream.update(-672, -672)
  assert.equal(requests.length, 1)
  const finish = async () => {
    const { cx, cz, options } = requests.at(-1)
    workers[0].onmessage({ data: { terrain: chunkTerrain(cx, cz, options) } })
    await Promise.resolve()
  }
  await finish()
  assert.equal(stream.stats.discarded, 1)
  stream.update(-672, -672)
  assert.equal(requests.length, 2)
  assert.equal(requests[1].cx, -11)
  assert.equal(requests[1].cz, -11)
  await finish()
  stream.update(-672, -672)
  assert.equal(stream.coverage(-672, -672), 'shown')
  assert.equal(stream.stats.pending, 1)
  stream.dispose()
  await Promise.resolve()
  assert.ok(workers[0].stopped)
  assert.equal(stream.stats.pending, 0)
  assert.equal(stream.audit().alive, 0)
  assert.equal(stream.stats.failures, 0)
})

test('a failed worker is replaced on retry', async () => {
  const { stream, workers } = harness()
  stream.update(672, 672)
  workers[0].onerror({ message: 'failed' })
  await Promise.resolve()
  assert.equal(stream.stats.failures, 1)
  assert.ok(workers[0].stopped)
  stream.update(672, 672)
  assert.equal(workers.length, 2)
  workers[1].onmessage({ data: { error: 'invalid step' } })
  await Promise.resolve()
  assert.equal(stream.stats.failures, 2)
  stream.dispose()
})

// A worker that answers on a later task, like a real one, so updates keep
// running while a job is in flight.
function asyncHarness(options = {}) {
  const workers = [], disposed = new Set()
  let doubleDispose = 0, late = 0
  const stream = createWorkerStream({
    step: 8, loadRadius: 64, retryTicks: 1, ...options,
    onDispose: p => { if (disposed.has(p)) doubleDispose++; disposed.add(p) }
  }, () => {
    const worker = {
      postMessage({ cx, cz, options }) {
        setTimeout(() => {
          if (this.stopped) { late++; return }
          this.onmessage({ data: { terrain: chunkTerrain(cx, cz, options) } })
        }, 0)
      },
      terminate() { this.stopped = true }
    }
    workers.push(worker)
    return worker
  })
  const tick = () => new Promise(r => setTimeout(r, 0))
  return { stream, workers, tick, counts: () => ({ doubleDispose, late }) }
}

test('a continuous walk keeps ground underfoot and frees everything at home', async () => {
  const { stream, workers, tick, counts } = asyncHarness()
  let holes = 0, longest = 0, run = 0
  for (let z = 260; z <= 760; z += 4) {
    stream.update(0, z, { dirZ: 1 })
    await tick()
    if (stream.coverage(0, z) !== 'shown') { holes++; longest = Math.max(longest, ++run) } else run = 0
    assert.ok(stream.audit().ok, stream.audit().problems.join('; '))
  }
  assert.ok(longest <= 1, `ground missing for ${longest} frames in a row`)
  stream.update(0, 30)
  assert.equal(stream.size, 0)
  assert.equal(stream.liveBytes, 0)
  assert.equal(stream.mask.count + stream.mask.outside, 0)
  stream.dispose()
  await tick()
  assert.equal(stream.audit().alive, 0)
  assert.equal(workers.length, 1)
  assert.ok(workers[0].stopped)
  assert.deepEqual(counts(), { doubleDispose: 0, late: 0 })
})

test('jumping every frame settles on the last spot without leaks', async () => {
  const { stream, tick, counts } = asyncHarness()
  const spots = [[0, 720], [-640, 420], [700, 980], [-300, -700]]
  for (let i = 0; i < 40; i++) {
    stream.update(...spots[i % spots.length])
    if (i % 3 === 0) await tick()
  }
  const [x, z] = spots[39 % spots.length]
  for (let i = 0; i < 4 && stream.coverage(x, z) !== 'shown'; i++) { stream.update(x, z); await tick() }
  assert.equal(stream.coverage(x, z), 'shown')
  assert.ok(Number.isFinite(stream.heightAt(x, z)))
  assert.ok(stream.stats.discarded > 0)
  assert.ok(stream.audit().ok, stream.audit().problems.join('; '))
  stream.update(1200, -1200)
  assert.equal(stream.stats.pending, 1)
  stream.dispose()
  await tick()
  assert.equal(stream.stats.pending, 0)
  assert.equal(stream.audit().alive, 0)
  assert.equal(stream.cacheBytes, 0)
  assert.equal(counts().doubleDispose, 0)
  assert.throws(() => stream.update(0, 0))
})

test('the ground underfoot takes priority over the next chunk in view', async () => {
  const { stream, requests } = harness()
  stream.update(703, 672, { dirX: 1 })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].cx, 10)
  stream.dispose()
  await Promise.resolve()
})
