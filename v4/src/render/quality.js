/* 画质四档。像素比 scale 是上限，运行中按帧时间在 [min, scale] 内动态调。 */
export const QUALITY = {
  low:   { name: '低',   scale: .85, min: .5, msaa: 0, smaa: true, grid: 16, micro: 512, aniso: 2, tsun: 768, shadow: 1024, cascades: 2, terrainShadow: false, ao: 0, bloom: 3, mblur: 0, treeFar: 1100, treeLod: [14, 45, 110], deform: 512, flakes: 5000, spray: 900 },
  mid:   { name: '中',   scale: 1,   min: .6, msaa: 0, smaa: true, grid: 24, micro: 1024, aniso: 4, tsun: 1024, shadow: 1536, cascades: 3, terrainShadow: true, ao: 8, bloom: 4, mblur: 0, treeFar: 1800, treeLod: [20, 70, 170], deform: 1024, flakes: 12000, spray: 1600 },
  high:  { name: '高',   scale: 1.25, min: .67, msaa: 4, smaa: true, grid: 24, micro: 1024, aniso: 8, tsun: 1280, shadow: 2048, cascades: 3, terrainShadow: true, ao: 12, bloom: 5, mblur: 8, treeFar: 2600, treeLod: [20, 84, 240], deform: 1024, flakes: 22000, spray: 2600 },
  ultra: { name: '极高', scale: 1.5, min: .75, msaa: 4, smaa: true, grid: 40, micro: 1024, aniso: 16, tsun: 2048, shadow: 3072, cascades: 3, terrainShadow: true, ao: 16, bloom: 6, mblur: 12, treeFar: 3400, treeLod: [40, 130, 320], deform: 2048, flakes: 34000, spray: 4000 },
};
export function guessQuality(renderer) {
  const gl = renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'), n = String(e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)), touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  if (/swiftshader|llvmpipe|software|basic render/i.test(n) || touch || /mali|adreno|powervr/i.test(n)) return 'low'; if (/rtx|radeon rx [6-9]\d|arc a7|m[1-9] (max|ultra|pro)/i.test(n)) return 'high'; if (/geforce|radeon rx|radeon pro|apple m|apple gpu|arc/i.test(n)) return 'high'; return 'mid';
}
