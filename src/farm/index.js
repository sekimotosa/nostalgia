import { bakeShelter } from './shelter.js'
import { addEngawa } from './engawa.js'
import { addYard, morningGlory } from './yard.js'
import { addStore } from './store.js'
import { washingLine, windbell } from './fabric.js'
import { addHamlet } from './hamlet.js'
import { FarmBuilder, materials } from './mesh.js'
import { addHouse, addShed } from './home.js'
import { addWalls } from './walls.js'
import tatami from './tatami-assets.js'

export function buildFarm(ctx) {
  const mats = materials(ctx, tatami)
  const main = new FarmBuilder(ctx,mats,752)
  const detail = new FarmBuilder(ctx,mats,753)
  addWalls(main,detail)
  addHouse(main,detail)
  addShed(main,detail)
  washingLine(main,detail)
  windbell(main,detail)
  addYard(main,detail)
  addEngawa(detail)
  main.flush('川瀬家')
  detail.flush('川瀬家・軒下',false)
  const village = new FarmBuilder(ctx,mats,754)
  addHamlet(village,ctx.hamlet)
  village.flush('水ノ瀬の集落')
  const store = new FarmBuilder(ctx,mats,755)
  const goods = new FarmBuilder(ctx,mats,756)
  addStore(store,goods)
  morningGlory(goods,17.718,-7.274,0.932,0x524789)
  morningGlory(goods,27.27,-7.48,1.028,0xaa4572)
  store.flush('森田商店')
  goods.flush('森田商店・店先')
  bakeShelter(ctx,mats)
}
