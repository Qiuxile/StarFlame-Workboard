/**
 * 液态玻璃的单上下文渲染器：整块看板只用 1 个 canvas。
 * 每卡一个 canvas 会撞浏览器上下文上限（约 16 个），超限后静默退回 SVG 的 CPU 光栅化，
 * 那才是滚动只有个位数帧率的根因。
 */
import { debugFlag } from './nav'
import { ref } from 'vue'
import { buildDisplacementCanvas } from './glassMap'
import { glassBackdrop, glassBackdropBlur, glassBackdropTint, liquidGlassConfig } from './liquidGlassSettings'

const VERTEX = `#version 300 es
in vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uBackdrop;
uniform sampler2D uMap;
uniform sampler2D uBlurTex;
uniform vec2 uCanvas;   // canvas 的 CSS 尺寸
uniform vec2 uRect;     // 卡片左上角（canvas CSS 坐标，y 向下）
uniform vec2 uSize;     // 卡片尺寸
uniform vec2 uOrigin;   // 卡片在背景图中的归一化位置
uniform vec2 uStep;     // 每 CSS 像素对应的归一化步长
uniform vec3 uScale;
uniform ivec2 uChannel;
uniform float uSpread;
uniform float uBlur;
uniform float uBlurMix;
uniform float uTint;
uniform float uRadius;
uniform float uDpr;
uniform float uSaturation;
out vec4 outColor;

/** 圆角矩形有向距离：外部 discard，保证折射只画在卡片圆角内。 */
float roundedBox(vec2 p, vec2 halfSize, float r) {
  vec2 q = abs(p) - halfSize + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec4 bend(vec2 p) {
  vec4 map = texture(uMap, clamp(p / uSize, 0.0, 1.0));
  vec2 shift = vec2(map[uChannel.x], map[uChannel.y]) - 0.5;
  vec2 base = uOrigin + p * uStep;
  // 关键：模糊用「低分辨率的同一张背景」来近似 —— 纹理放大 + 线性过滤本身就是平滑模糊，
  // 比在着色器里做多点赞样干净得多（后者会在高对比边缘复刻出块状鬼影）。
  vec2 oRed = base + shift * uScale.r * uStep;
  vec2 oGreen = base + shift * uScale.g * uStep;
  vec2 oBlue = base + shift * uScale.b * uStep;
  vec4 red = mix(texture(uBackdrop, oRed), texture(uBlurTex, oRed), uBlurMix);
  vec4 green = mix(texture(uBackdrop, oGreen), texture(uBlurTex, oGreen), uBlurMix);
  vec4 blue = mix(texture(uBackdrop, oBlue), texture(uBlurTex, oBlue), uBlurMix);
  return vec4(red.r, green.g, blue.b, 1.0);
}

void main() {
  // 统一到 CSS 像素：x 直接除 dpr，y 由底部原点翻成顶部原点
  vec2 css = vec2(gl_FragCoord.x / uDpr, uCanvas.y - gl_FragCoord.y / uDpr);
  vec2 p = css - uRect;
  // 圆角必须夹到短边的一半：胶囊按钮的 border-radius 是 999px， 超过半个高度时 SDF 会恒为正，整块被 discard —— 胶囊上就完全看不到玻璃了。
  float r = clamp(uRadius, 0.0, min(uSize.x, uSize.y) * 0.5);
  float d = roundedBox(p - uSize * 0.5, uSize * 0.5, r);
  if (d > 0.0) discard;

  vec4 color = vec4(0.0);
  // 每像素 3 次纹理采样已经够贵了；5x5 高斯（75 次采样）在手机 GPU 上会把
  // 绘制时间推到看门狗阈值，直接导致 WebGL 上下文被重置。
  // uBlur 用来对齐逐卡 SVG 版叠在折射结果上的 blur(refractBlur)。
  float radius = max(uSpread, uBlur);
  if (radius < 0.35) {
    color = bend(p);
  } else {
    float total = 0.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 offset = vec2(float(i), float(j)) * radius * 0.8;
        float weight = exp(-dot(offset, offset) / (2.0 * radius * radius));
        color += bend(p + offset) * weight;
        total += weight;
      }
    }
    color /= total;
  }
  vec3 rgb = color.rgb * (1.0 - uTint);
  // 折射饱和度（设置里的「折射饱和度」）
  float luma = dot(rgb, vec3(0.299, 0.587, 0.114));
  rgb = clamp(mix(vec3(luma), rgb, uSaturation), 0.0, 1.0);
  outColor = vec4(rgb, 1.0);
}`

interface Item {
  el: HTMLElement
  radius: number
}

/** 共享渲染器是否已挂载（GlassLayer 据此决定要不要自己画）。 */
export const sceneActive = ref(false)
/** 共享渲染器是否已失效（WebGL 上下文丢失且没能恢复）。 */
export const sceneFailed = ref(false)

/** 失败原因：只有 context-lost 可恢复，其余永久失败（原先布尔值会被重试无条件清除） */
export type SceneFailReason =
  | 'none'
  | 'context-lost'
  | 'no-webgl'
  | 'shader'
  | 'wallpaper-cors'
  | 'texture-tainted'
  | 'stalled'
export const sceneFailReason = ref<SceneFailReason>('none')

/** 统一的失败入口：同时记录原因，并让角标显示出来 */
export function failScene(reason: Exclude<SceneFailReason, 'none'>): void {
  sceneFailReason.value = reason
  sceneFailed.value = true
  sceneStatus.value = reason
}
/** 现场状态原因，调试角标用：ok / no-webgl / shader / lost / retry。 */
export const sceneStatus = ref('init')
/** 位移贴图加载状态，调试角标用：loaded 已就绪张数 / total 用到的总张数。 */
export const mapStats = ref({ loaded: 0, total: 0, error: false })
/** 绘制统计：frames 实际完成的绘制帧数、items 最近一帧画了几张卡、errors 抛错次数。 */
export const drawStats = ref({ frames: 0, items: 0, errors: 0 })

let canvas: HTMLCanvasElement | null = null
let gl: WebGL2RenderingContext | null = null
let program: WebGLProgram | null = null
const uniforms: Record<string, WebGLUniformLocation | null> = {}
let backdropTexture: WebGLTexture | null = null
let backdropBlurTexture: WebGLTexture | null = null
/** 当前模糊纹理对应的半径（参数变化时重建） */
let blurKey = ''
/** 拍平背景的版本号：换壁纸/尺寸后模糊纹理要跟着重建 */
let backdropVersion = 0
let backdropKey = ''
let items: Item[] = []
let frame = 0
let dirty = true
let dpr = 1

const maps = new Map<string, WebGLTexture | null>()
function compile(g: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const s = g.createShader(type)
  if (!s) return null
  g.shaderSource(s, source)
  g.compileShader(s)
  if (g.getShaderParameter(s, g.COMPILE_STATUS)) return s
  console.warn('[glass-scene] 着色器编译失败', g.getShaderInfoLog(s))
  return null
}

/** 位移贴图画成一个 canvas 后直接上传（同步）。 */
function ensureMapTexture(
  w: number,
  h: number,
  scale: number,
  borderWidth: number,
  blur: number,
  brightness: number,
  neutralOpacity: number,
  radius: number,
): WebGLTexture | null {
  if (!gl) return null
  const key =
    Math.round(w) + 'x' + Math.round(h) + '|' + scale + '|' + borderWidth + '|' + blur + '|' + brightness + '|' + neutralOpacity + '|' + Math.round(radius)
  const cached = maps.get(key)
  if (cached) return cached
  // 缓存上限：卡片尺寸/断点变化会不断产生新的键，不设上限会一直吃显存
  if (maps.size >= 48) {
    for (const texture of maps.values()) {
      if (texture) gl.deleteTexture(texture)
    }
    maps.clear()
  mapStats.value = { loaded: 0, total: 0, error: false }
  }
  const tex = gl.createTexture()
  maps.set(key, tex)
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  const mapScale = Math.min(2, Math.max(1, dpr))
  const canvasMap = buildDisplacementCanvas(
    w * mapScale,
    h * mapScale,
    scale,
    borderWidth,
    blur * mapScale,
    brightness,
    neutralOpacity,
    radius * mapScale,
  )
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvasMap)
  if (debugOn) mapStats.value = { loaded: mapStats.value.loaded + 1, total: maps.size, error: mapStats.value.error }
  return tex
}

/** CORS 安全的纹理图副本：直接上传页面里的 <img> 时，跨域图会被标记 tainted 并抛 SecurityError。 */
const textureImages = new Map<string, HTMLImageElement>()

function ensureTextureImage(url: string): HTMLImageElement | null {
  if (!url) return null
  const cached = textureImages.get(url)
  if (cached) return cached.complete && cached.naturalWidth ? cached : null
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.onload = () => {
    markDirty()
  }
  img.onerror = () => {
    // 坏图不能留在缓存里，否则下次检查直接返回 null，连失败事件都不会再触发
    textureImages.delete(url)
    failScene('wallpaper-cors')
    console.warn('[glass-scene] 背景图无法作为纹理（跨域或加载失败），回退逐卡折射')
  }
  img.src = url
  textureImages.set(url, img)
  return null
}

/** 视口尺寸的「拍平」背景纹理：按页面最终呈现（cover + 1.05 缩放）预先画好。 */
let flatCanvas: HTMLCanvasElement | null = null
let blurCanvas: HTMLCanvasElement | null = null

/** 调试角标是否开启（?debug=1）：关着的时候不更新统计状态，避免每帧触发响应式通知。 */
const debugOn = typeof window !== 'undefined' && debugFlag()

/** 当前背景纹理用的像素倍率（先 1 后升级到 dpr）。 */
let currentRatio = 0
let upgradeScheduled = false

/** 背景/视口/模糊/倍率对应的缓存键。 */
function backdropKeyFor(ratio: number): string {
  const node = glassBackdrop.value
  if (!node) return ''
  const url = node.currentSrc || node.src
  const cssW = Math.max(1, Math.round(window.innerWidth))
  const cssH = Math.max(1, Math.round(window.innerHeight))
  const blurPx = Math.min(40, Math.max(0, glassBackdropBlur.value))
  return url + '|' + cssW + 'x' + cssH + '@' + ratio + 'b' + blurPx
}

/** 真正把背景画成纹理并上传；ratio 为像素倍率。 */
function buildBackdrop(ratio: number): boolean {
  if (!gl) return false
  const node = glassBackdrop.value
  if (!node) return false
  if (!node.complete || !node.naturalWidth) {
    // 壁纸刚挂载时还没解码完：等它就绪后主动重绘一次，
    // 否则首屏会停在「画布已挂载但一张都没画」的状态，直到用户滚动才出图
    if (!node.dataset.glassWait) {
      node.dataset.glassWait = '1'
      node.addEventListener(
        'load',
        () => {
          delete node.dataset.glassWait
          markDirty()
        },
        { once: true },
      )
    }
    return false
  }
  const url = node.currentSrc || node.src
  const img = ensureTextureImage(url)
  if (!img) return false

  const cssW = Math.max(1, Math.round(window.innerWidth))
  const cssH = Math.max(1, Math.round(window.innerHeight))
  const blurPx = Math.min(40, Math.max(0, glassBackdropBlur.value))
  const pw = Math.max(1, Math.round(cssW * ratio))
  const ph = Math.max(1, Math.round(cssH * ratio))
  if (!flatCanvas) flatCanvas = document.createElement('canvas')
  flatCanvas.width = pw
  flatCanvas.height = ph
  const ctx = flatCanvas.getContext('2d')
  if (!ctx) return false
  ctx.clearRect(0, 0, pw, ph)
  ctx.filter = blurPx > 0 ? 'blur(' + (blurPx * ratio).toFixed(2) + 'px)' : 'none'
  const nw = img.naturalWidth
  const nh = img.naturalHeight
  const cover = Math.max(pw / nw, ph / nh) * 1.05
  const dw = nw * cover
  const dh = nh * cover
  ctx.drawImage(img, (pw - dw) / 2, (ph - dh) / 2, dw, dh)
  ctx.filter = 'none'

  if (!backdropTexture) backdropTexture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, backdropTexture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  try {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, flatCanvas)
  } catch (error) {
    failScene('texture-tainted')
    console.warn('[glass-scene] 背景纹理上传失败，回退逐卡折射', error)
    return false
  }
  currentRatio = ratio
  backdropVersion += 1
  backdropKey = backdropKeyFor(ratio)
  return true
}

/** 空闲时把纹理升级到设备像素（首帧不等它，模糊一点也先能看）。 */
function scheduleUpgrade(): void {
  if (upgradeScheduled || currentRatio >= dpr || dpr <= 1) return
  upgradeScheduled = true
  const run = (): void => {
    upgradeScheduled = false
    if (buildBackdrop(dpr)) markDirty()
  }
  const idle = (window as any).requestIdleCallback
  if (typeof idle === 'function') idle(run, { timeout: 1500 })
  else window.setTimeout(run, 240)
}

/** 背景纹理是否就绪。 */
function ensureBackdrop(): boolean {
  if (!gl) return false
  const node = glassBackdrop.value
  if (!node || !node.complete || !node.naturalWidth) return false
  if (backdropKey === backdropKeyFor(currentRatio)) return true
  // 直接按设备像素建：先建 1 倍再等空闲升级，升级一旦没跑，
  // 纹理就会被放大约 dpr 倍 —— 观感就是「模糊里有马赛克/方块」
  if (!buildBackdrop(Math.min(2, Math.max(1, dpr)))) return false
  scheduleUpgrade()
  return true
}

function draw(): void {
  try {
    drawInner()
  } catch (error) {
    drawStats.value = { ...drawStats.value, errors: drawStats.value.errors + 1 }
    const message = error instanceof Error ? error.name + ': ' + error.message : String(error)
    // 把异常原文塞进状态里，方便在 ?debug=1 角标上直接看到
    sceneStatus.value = 'err ' + message.slice(0, 48)
    console.warn('[glass-scene] 绘制异常', error)
  }
}

/** 画布上是否还有上一帧的内容（用于「没有背景图时只清一次」）。 */
let canvasHasContent = false

function clearCanvasOnce(): void {
  if (!gl || !canvas || !canvasHasContent) return
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.disable(gl.SCISSOR_TEST)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  canvasHasContent = false
}

/** 按真实高斯半径生成模糊背景纹理；半径变化时重建 */
function ensureBlurBackdrop(radiusCss: number): void {
  if (!gl || !flatCanvas) return
  const key = radiusCss.toFixed(2) + '|' + flatCanvas.width + 'x' + flatCanvas.height + '|' + backdropVersion
  if (key === blurKey && backdropBlurTexture) return
  blurKey = key
  const w = flatCanvas.width
  const h = flatCanvas.height
  if (!blurCanvas) blurCanvas = document.createElement('canvas')
  blurCanvas.width = w
  blurCanvas.height = h
  const bctx = blurCanvas.getContext('2d')
  if (!bctx) return
  bctx.clearRect(0, 0, w, h)
  bctx.filter = radiusCss > 0.05 ? 'blur(' + (radiusCss * dpr).toFixed(2) + 'px)' : 'none'
  // 画两遍让边缘也吃到大半径模糊（单遍 drawImage 靠边缘的模糊会变弱）
  bctx.drawImage(flatCanvas, 0, 0)
  bctx.drawImage(flatCanvas, 0, 0)
  bctx.filter = 'none'
  if (!backdropBlurTexture) backdropBlurTexture = gl.createTexture()
  gl.activeTexture(gl.TEXTURE2)
  gl.bindTexture(gl.TEXTURE_2D, backdropBlurTexture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, blurCanvas)
  gl.activeTexture(gl.TEXTURE0)
}

/** 看门狗：页面可见 + 图片已解码仍建不出纹理时计时（用时间，后台 RAF 暂停也不误判） */
let stallSince = 0
const STALL_MS = 3000

function noteStall(): void {
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
    stallSince = 0
    return
  }
  const now = performance.now()
  if (!stallSince) {
    stallSince = now
    return
  }
  if (now - stallSince > STALL_MS) {
    failScene('stalled')
  }
}

function noteDrawn(): void {
  stallSince = 0
}

function drawInner(): void {
  if (!gl || !canvas || !program) return
  // 先清屏再做其它判断：画布在 DOM 里排在壁纸之后（z-index 相同），
  // 只要某一帧没清，未初始化的绘制缓冲在真机上会合成成整块黑色，
  // 表现为「背景全没了」——哪怕这一帧根本没打算画任何卡片。
  const cssW = window.innerWidth
  const cssH = window.innerHeight
  const nextDpr = Math.min(2, window.devicePixelRatio || 1)
  if (dpr !== nextDpr || canvas.width !== Math.round(cssW * nextDpr) || canvas.height !== Math.round(cssH * nextDpr)) {
    dpr = nextDpr
    canvas.width = Math.max(1, Math.round(cssW * dpr))
    canvas.height = Math.max(1, Math.round(cssH * dpr))
  }
  gl.viewport(0, 0, canvas.width, canvas.height)
  gl.disable(gl.SCISSOR_TEST)
  gl.clearColor(0, 0, 0, 0)
  gl.clear(gl.COLOR_BUFFER_BIT)
  canvasHasContent = false

  // 没有任何玻璃卡片（普通/磨砂主题）时直接返回：不要为它拍平纹理、传 GPU
  if (!items.length) {
    noteDrawn()
    return
  }

  const img = glassBackdrop.value
  if (!img) {
    return
  }
  // WebGL 上下文只有一个，背景纹理也只需要上传一次；换壁纸/换设备尺寸时自动重传
  if (!ensureBackdrop()) {
    // 图已解码却建不出纹理，才是真的异常
    if (img.complete && img.naturalWidth) noteStall()
    return
  }
  const cfg = liquidGlassConfig.value
  gl.enable(gl.SCISSOR_TEST)
  gl.useProgram(program)
  gl.activeTexture(gl.TEXTURE0)
  gl.bindTexture(gl.TEXTURE_2D, backdropTexture)
  gl.uniform1i(uniforms.uBackdrop, 0)
  gl.activeTexture(gl.TEXTURE2)
  gl.bindTexture(gl.TEXTURE_2D, backdropBlurTexture)
  gl.uniform1i(uniforms.uBlurTex, 2)
  // 模糊在着色器里做：取一张 1/8 分辨率的背景纹理，线性放大即平滑模糊。
  // 放在 SDF 裁剪之内 —— 卡片边缘保持清晰，只有内部发雾（和逐卡 SVG 版一致）
  // 纹理没建成功时退回 0，否则会采样到空纹理（整块变黑）
  // 真正的高斯模糊：按 backdropBlur（CSS px × dpr）把拍平背景模糊一遍后上传。
  // 之前只是把图缩到 1/8，等于「重采样」而不是「按设置半径模糊」，
  // 所以拖动设置几乎看不出差别。
  const blurRadius = Number.isFinite(cfg.backdropBlur) ? Math.max(0, Math.min(12, cfg.backdropBlur)) : 0
  ensureBlurBackdrop(blurRadius)
  const blurMix = backdropBlurTexture && blurRadius > 0.05 ? 1 : 0
  if (debugOn) {
    ;(window as unknown as Record<string, unknown>).__glassBlur = {
      mix: blurMix,
      hasTexture: !!backdropBlurTexture,
      hasUniform: uniforms.uBlurMix !== null,
    }
  }
  gl.uniform1f(uniforms.uBlurMix, blurMix)
  gl.activeTexture(gl.TEXTURE0)
  gl.uniform1f(uniforms.uDpr, dpr)
  gl.uniform2f(uniforms.uCanvas, cssW, cssH)
  const tint = Number.isFinite(glassBackdropTint.value) ? glassBackdropTint.value : 0
  gl.uniform1f(uniforms.uTint, Math.min(1, Math.max(0, tint)))

  // 只画在滚动容器的可见区域里（朋友那版由 backdrop-filter 自动按卡片/容器裁剪）：
  // 不裁的话卡片滚出内容区后，玻璃还会画在顶栏和底部空白上
  const scroller = document.querySelector('.board-content') as HTMLElement | null
  const srect = scroller ? scroller.getBoundingClientRect() : null
  const clipLeft = Math.max(0, srect ? srect.left : 0)
  const clipTop = Math.max(0, srect ? srect.top : 0)
  const clipRight = Math.min(cssW, srect ? srect.right : cssW)
  const clipBottom = Math.min(cssH, srect ? srect.bottom : cssH)

  let drawn = 0
  for (const item of items) {
    const raw = item.el.getBoundingClientRect()
    // 胶囊内缩 1px：玻璃画得比按钮略小，边缘不会露出画布本身的一圈「描边」
    const pad = item.radius >= 100 ? 1 : 0
    const rect = {
      left: raw.left + pad,
      top: raw.top + pad,
      width: Math.max(1, raw.width - pad * 2),
      height: Math.max(1, raw.height - pad * 2),
      right: raw.right - pad,
      bottom: raw.bottom - pad,
    }
    if (!rect.width || !rect.height) continue
    if (rect.bottom <= 0 || rect.top >= cssH || rect.right <= 0 || rect.left >= cssW) continue
    // 先切到 1 号单元再建贴图：ensureMapTexture 内部会把新纹理绑到「当前激活单元」， 若此刻还停在 0 号，就会把背景纹理顶掉，第一帧采到灰度贴图（表现为灰卡片， 滚动一次重绘才恢复）。
    gl.activeTexture(gl.TEXTURE1)
    const mapTex = ensureMapTexture(
      rect.width,
      rect.height,
      cfg.distortionScale,
      cfg.borderWidth,
      cfg.refractBlur,
      cfg.brightness,
      cfg.neutralOpacity,
      item.radius,
    )
    if (!mapTex) continue
    // 背景纹理固定在 0 号，每张卡重绑一次，避免被其它绑定影响
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, backdropTexture)
    gl.uniform1i(uniforms.uBackdrop, 0)
    // 视口必须落在画布内：卡片部分滚出屏幕时 vy 会变负， 负的 viewport 是非法值，整块不会再画（也是「满了帧但没画面」的成因之一）。
    // 与滚动容器可见区域求交：滚出内容区的部分不再绘制
    const left = Math.max(rect.left, clipLeft)
    const top = Math.max(rect.top, clipTop)
    const right = Math.min(rect.left + rect.width, clipRight)
    const bottom = Math.min(rect.top + rect.height, clipBottom)
    if (right - left < 1 || bottom - top < 1) continue
    const vx = Math.max(0, Math.round(left * dpr))
    const vy = Math.max(0, Math.round((cssH - bottom) * dpr))
    const vw = Math.max(1, Math.round((right - left) * dpr))
    const vh = Math.max(1, Math.round((bottom - top) * dpr))
    // 只用 scissor 限定范围：viewport 每张卡切一次会做无谓的状态切换， 而 gl_FragCoord 与 viewport 无关，裁剪交给 scissor 就够。
    gl.scissor(vx, vy, vw, vh)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, mapTex)
    gl.uniform1i(uniforms.uMap, 1)
    gl.uniform2f(uniforms.uRect, rect.left, rect.top)
    gl.uniform2f(uniforms.uSize, rect.width, rect.height)
    // 纹理是「视口大小的拍平背景」，所以屏幕坐标直接除以视口尺寸即可
    gl.uniform2f(uniforms.uOrigin, rect.left / cssW, rect.top / cssH)
    gl.uniform2f(uniforms.uStep, 1 / cssW, 1 / cssH)
    gl.uniform3f(
      uniforms.uScale,
      cfg.distortionScale + cfg.redOffset,
      cfg.distortionScale + cfg.greenOffset,
      cfg.distortionScale + cfg.blueOffset,
    )
    // 不做额外的采样模糊：3x3 九个点会在高对比内容上复刻出块状鬼影。
    // 背景的柔化已经由 background.blur 在拍平纹理时做过，这里保持和页面一致即可。
    gl.uniform1f(uniforms.uBlur, 0)
    gl.uniform2i(
      uniforms.uChannel,
      // 新版贴图固定 R 随 x、G 随 y（与 SVG 版的渐变方向一致）
      0,
      1,
    )
    // NaN 进着色器在部分手机 GPU 上会渲染成整片白，所有数值先过一遍守卫
    const spread = Number.isFinite(cfg.displace) ? Math.max(0, cfg.displace) : 0
    const saturation = Number.isFinite(cfg.saturation) ? Math.max(0, cfg.saturation) : 1
    gl.uniform1f(uniforms.uSpread, spread)
    gl.uniform1f(uniforms.uSaturation, saturation)
    gl.uniform1f(uniforms.uRadius, Math.max(0, item.radius))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    drawn += 1
  }
  gl.disable(gl.SCISSOR_TEST)
  noteDrawn()
  canvasHasContent = drawn > 0
  if (debugOn) drawStats.value = { frames: drawStats.value.frames + 1, items: drawn, errors: drawStats.value.errors }
}

function loop(): void {
  frame = 0
  if (!dirty) return
  dirty = false
  draw()
  schedule()
}

function schedule(): void {
  if (frame) return
  frame = requestAnimationFrame(loop)
}

/** 组件在布局变化（尺寸/内容更新）后请求重绘 */
export function requestRedraw(): void {
  markDirty()
}

function markDirty(): void {
  dirty = true
  schedule()
}

function buildProgram(): boolean {
  if (!gl) return false
  const vs = compile(gl, gl.VERTEX_SHADER, VERTEX)
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
  if (!vs || !fs) {
    sceneStatus.value = 'shader'
    return false
  }
  const next = gl.createProgram()
  if (!next) return false
  gl.attachShader(next, vs)
  gl.attachShader(next, fs)
  gl.bindAttribLocation(next, 0, 'aPosition')
  gl.linkProgram(next)
  if (!gl.getProgramParameter(next, gl.LINK_STATUS)) {
    sceneStatus.value = 'program'
    return false
  }
  program = next
  ;['uBackdrop','uMap','uCanvas','uRect','uSize','uOrigin','uStep','uScale','uChannel','uSpread','uBlur','uBlurTex','uBlurMix','uTint','uRadius','uDpr','uSaturation']
    .forEach((name) => { uniforms[name] = gl!.getUniformLocation(next, name) })
  return true
}

/** 把共享 canvas 挂到宿主元素上（由 GlassSceneLayer 调用）。 */
export function mountScene(el: HTMLCanvasElement): () => void {
  // 全新一次挂载：允许重新尝试
  sceneFailReason.value = 'none'
  sceneFailed.value = false
  canvas = el
  gl = el.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false })
  if (!gl) {
    failScene('no-webgl')
    return () => {}
  }
  // 新上下文里没有任何纹理：必须清掉上一轮上下文的缓存键， 否则 ensureBackdrop/ensureMapTexture 会以为「已经传过」而跳过上传， 采样空纹理的结果就是整块卡片变黑。
  backdropTexture = null
  backdropBlurTexture = null
  backdropKey = ''
  blurKey = ''
  maps.clear()
  mapStats.value = { loaded: 0, total: 0, error: false }
  if (!buildProgram()) {
    failScene('shader')
    return () => {}
  }
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)

  // 上下文丢失（驱动重置、GPU 进程崩溃、上下文数量超限）时不要整块看板变空： 标记失效，卡片退回原来的 SVG 折射，至少画面是对的。
  el.addEventListener('webglcontextlost', (event) => {
    event.preventDefault()
    failScene('context-lost')
    console.warn('[glass-scene] WebGL 上下文丢失，液态玻璃已回退到 SVG 折射')
  })

  // 上下文被浏览器自动恢复（如切后台回来）时，上一轮的程序/纹理/缓冲全部失效。
  // 不清缓存键就会「以为已经上传过」而跳过重建，采样空纹理 → 卡片整块变黑。
  el.addEventListener('webglcontextrestored', () => {
    if (!gl || gl.isContextLost()) return
    program = null
    backdropTexture = null
    backdropBlurTexture = null
    backdropKey = ''
    blurKey = ''
    maps.clear()
    mapStats.value = { loaded: 0, total: 0, error: false }
    canvasHasContent = false
    if (!buildProgram()) {
      failScene('shader')
      return
    }
    // 缓冲对象同样失效，重建顶点缓冲
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    sceneStatus.value = 'ok'
    sceneFailed.value = false
    markDirty()
  })

  // 滚动时立即绘制：等到下一次 rAF 常常已经错过这一帧的合成，看起来就「跟不上」。
  // 滚动事件在合成之前派发：在这里同步绘制，画布和卡片才会落在同一帧。
  // 交给 rAF 会晚一帧，观感就是「卡片滚了、玻璃慢几帧」。
  // 同一帧内可能有多个 scroll 事件（触屏/高刷），用时间戳钳到每帧最多画一次。
  let lastDrawAt = 0
  const onScroll = () => {
    const now = performance.now()
    // 一帧最多画一次：同步画完后把已排队的 rAF 取消掉，
    // 否则 markDirty() 排的那个回调还会再画一遍（白费一次 GPU 提交）
    if (now - lastDrawAt >= 6) {
      lastDrawAt = now
      draw()
      if (frame) {
        cancelAnimationFrame(frame)
        frame = 0
      }
      dirty = false
    } else {
      // 被节流跳过的事件不能丢：滚动停在这里时，最后一次位置也要画出来
      markDirty()
    }
  }
  const onResize = () => markDirty()
  window.addEventListener('scroll', onScroll, { capture: true, passive: true })
  window.addEventListener('resize', onResize)

  // 切后台回来：上下文可能已被系统丢掉。若丢了，走「丢失→重建」这条路；
  // 否则至少重绘一帧，避免画布内容停留在后台前的状态（缓存键失效时会重新上传纹理）。
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return
    if (!gl) return
    if (gl.isContextLost()) {
      failScene('context-lost')
      return
    }
    markDirty()
  }
  document.addEventListener('visibilitychange', onVisible)
  sceneActive.value = true
  sceneStatus.value = 'ok'
  markDirty()

  return () => {
    window.removeEventListener('scroll', onScroll, { capture: true })
    window.removeEventListener('resize', onResize)
    document.removeEventListener('visibilitychange', onVisible)
    cancelAnimationFrame(frame)
    frame = 0
    // 注意：不要在这里清空 items。
    program = null
    gl = null
    canvas = null
    sceneActive.value = false
  }
}

/** 注册一张卡片：返回注销函数。 */
export function registerGlass(el: HTMLElement, radius: number): () => void {
  const item: Item = { el, radius }
  items.push(item)
  markDirty()
  return () => {
    items = items.filter((x) => x !== item)
    markDirty()
  }
}
