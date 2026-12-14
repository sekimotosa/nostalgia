import { makeShape, makeNoise } from './cloud-shapes.js'

onmessage = ({ data }) => {
  const out = data.noise ? makeNoise() : makeShape(data.shape, data.seed)
  postMessage(out, [out.buffer])
}
