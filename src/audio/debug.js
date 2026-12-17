// Offline renderer for checks (not imported by the app). Renders the same
// graph as the page into an OfflineAudioContext, driving update() every 0.1 s
// of render time through suspend/resume.
import { RATE } from './dsp.js'
import { realize } from './bank.js'
import { createScape, masterChain, MASTER } from './scape.js'

// poseAt(t) -> {x,y,z,fx,fy,fz,ux,uy,uz}; steps: [[time, surface], ...]
// weather(t) -> { rain, overcast, wind } (0..1), or null for fair weather.
export async function renderOffline(bank, world, { seconds = 8, layers, poseAt, steps = [], seed = 7, master = true, sun = () => 1, sunHeight = () => 1, weather = () => null } = {}) {
  const ac = new OfflineAudioContext(2, Math.round(seconds * RATE), RATE)
  let input
  if (master) {
    const chain = masterChain(ac)
    chain.input.gain.value = MASTER
    input = chain.input
  } else {
    input = new GainNode(ac)
    input.connect(ac.destination)
  }
  const scape = createScape(ac, realize(bank, ac), world, input, { layers, seed })
  for (const [time, kind] of steps) scape.footstep(kind, time)
  scape.update(0, poseAt(0), sun(0), sunHeight(0), weather(0))
  const dt = .1
  for (let k = 1; k * dt < seconds - dt; k++) {
    const t = k * dt
    ac.suspend(t).then(() => {
      scape.update(ac.currentTime, poseAt(t), sun(t), sunHeight(t), weather(t))
      ac.resume()
    })
  }
  return ac.startRendering()
}
