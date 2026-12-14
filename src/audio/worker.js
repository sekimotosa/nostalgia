// Bakes the sound bank off the main thread and transfers the sample arrays.
import { bakeBank } from './bank.js'

bakeBank().then(bank => {
  const transfer = []
  for (const list of Object.values(bank)) for (const s of list) for (const data of s.channels) transfer.push(data.buffer)
  postMessage(bank, transfer)
})
