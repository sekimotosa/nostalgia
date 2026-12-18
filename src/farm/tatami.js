import { Color, NoColorSpace, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector2 } from 'three'

// The veranda boards (home.js platform) can use PBR maps made offline with
// Comfy Tatami and converted by scripts/tatami-import.mjs (notes/TATAMI_IMPORT.md).
// The game only loads finished WebP files; it never generates or fetches
// anything else. Without imported maps `assets` is null and the boards stay
// on the shared sugi material exactly as before.

export const BOARD_TINT = 0xba9571
export const SUGI_METRES = [1.4, 2.8]

// assets: { metres:[across, along], grainAlongV, albedoGain, normalScale,
//           high:{map,normal,orm}, low:{map,normal,orm} } (URLs)
// make(name, params): the farm's MeshStandardMaterial factory (vertex tints).
// sugi: the loaded sugi material, used if any of these maps fails to load.
export function engawaMaterial(ctx, assets, make, sugi, loader = new TextureLoader()) {
  if (!assets) return null
  const files = ctx.low || ctx.mobile ? assets.low : assets.high
  const scale = assets.normalScale ?? 1
  const material = make('engawa (Tatami)', { normalScale: new Vector2(scale, scale), roughness: 1, metalness: 0 })
  material.userData.metres = assets.metres
  material.userData.grainAlongV = assets.grainAlongV !== false
  // The boards keep their per-plank tint from home.js. Divide out the mean tint
  // so the map carries the colour, scaled to the approved brightness.
  const tint = new Color(BOARD_TINT), gain = assets.albedoGain ?? 1
  material.color.setRGB(gain / tint.r, gain / tint.g, gain / tint.b)
  const pending = []
  const load = (url, colorSpace) => {
    let texture
    pending.push(new Promise((resolve, reject) => { texture = loader.load(url, resolve, undefined, reject) }))
    texture.colorSpace = colorSpace
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.anisotropy = 4
    texture.name = 'tatami/' + url.split('/').pop()
    return texture
  }
  material.map = load(files.map, SRGBColorSpace)
  material.normalMap = load(files.normal, NoColorSpace)
  // One texture: ambient occlusion in red, roughness in green (three's ORM layout).
  material.roughnessMap = material.aoMap = load(files.orm, NoColorSpace)
  // A missing or broken file must not stop the game: fall back to sugi.
  ctx.ready.push(Promise.all(pending).then(() => 'tatami', () => {
    fallBackToSugi(material, sugi)
    return 'sugi'
  }))
  return material
}

// Same look as the sugi boards: sugi maps, the plain board tint, no AO. The
// boards' UVs are in Tatami tile units, so the sugi copies are rescaled.
export function fallBackToSugi(material, sugi) {
  const [across, along] = material.userData.metres ?? SUGI_METRES
  for (const t of new Set([material.map, material.normalMap, material.roughnessMap])) t?.dispose()
  const copy = texture => {
    if (!texture) return null
    const c = texture.clone()
    c.repeat.set(across / SUGI_METRES[0], along / SUGI_METRES[1])
    return c
  }
  material.map = copy(sugi.map)
  material.normalMap = copy(sugi.normalMap)
  material.roughnessMap = copy(sugi.roughnessMap)
  material.aoMap = null
  material.normalScale.copy(sugi.normalScale)
  material.color.set(0xffffff)
  material.userData.fallback = true
  material.needsUpdate = true
  return material
}
