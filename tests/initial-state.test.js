import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { initialState, unpackState } from '../src/initial-state.js'
import { bakeChannel, warmChannel, createChannel, tick, riverBytes } from '../src/water/channel.js'
import { bakeVolumes, restoreVolumes, volumeBytes } from '../src/render/cloud-volumes.js'
import { CELL, SHAPES, SEED, makeShape, makeNoise } from '../src/render/cloud-shapes.js'
import { riverX } from '../src/land.js'

test('the gzip asset loader checks the payload and accepts builds without a preset', async () => {
  const raw = Uint8Array.of(0, 1, 255, 12)
  const url = 'data:application/octet-stream;base64,' + gzipSync(raw).toString('base64')
  assert.deepEqual(new Uint8Array(await unpackState(url, 4)), raw)
  await assert.rejects(unpackState(url, 5), /length/)
  await assert.rejects(unpackState('data:text/plain,invalid', 7))
  assert.equal(await initialState('river', riverBytes), null)
})

test('restored river matches the full warm-up through later wading and foam updates', () => {
  const old = createChannel()
  for (let i=0; i<92; i++) old.step()
  for (let i=0; i<260; i++) { old.step(); old.surface(tick) }
  const data = bakeChannel()
  assert.equal(data.byteLength, riverBytes)
  const restored = warmChannel(data.buffer)
  for (let frame=0; frame<6; frame++) {
    assert.equal(restored.time, old.time)
    for (const key of ['populations', 'foam', 'ux', 'uz', 'head']) {
      assert.ok(Buffer.from(old[key].buffer).equals(Buffer.from(restored[key].buffer)), key)
    }
    assert.deepEqual(restored.encode(), old.encode())
    assert.deepEqual(restored.encodeSurface(), old.encodeSurface())
    for (const flow of [old, restored]) {
      flow.wade(frame < 3 ? [{x:riverX(7), z:7, u:.2, v:.45, r:.1}] : [])
      flow.step()
      flow.surface(tick)
    }
  }
})

test('the delta-coded cloud atlas and noise restore the exact worker bytes', () => {
  const data = bakeVolumes()
  assert.equal(data.byteLength, volumeBytes)
  const [atlas, noise] = restoreVolumes(data.buffer)
  const size = CELL ** 3
  for (let i=0; i<SHAPES; i++) {
    assert.ok(Buffer.from(atlas.buffer,i*size,size).equals(makeShape(i,SEED)))
  }
  assert.ok(Buffer.from(noise.buffer,noise.byteOffset,noise.length).equals(makeNoise()))
})
