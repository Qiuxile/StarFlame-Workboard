import { app, BrowserWindow, ipcMain, screen } from 'electron'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { readJson, writeJson } from './store'
import { showMainWindow } from './tray'
import { getMainWindow } from './window'
import { openToolWindow, type ToolKind } from './toolWindow'

/**
 * 桌面端常驻悬浮球：一个无边框透明小窗，贴在屏幕边缘，
 * 点一下向内展开扇形菜单（作业看板 / 布置作业 / 随机点名 / 计时器 / 秒表）。
 * 默认关闭，由设置页开关控制；配置与位置落盘在 userData/floating.json。
 */

export const FLOATING_ITEMS = ['board', 'homework', 'random', 'timer', 'stopwatch'] as const
export type FloatingKind = (typeof FLOATING_ITEMS)[number]

export interface FloatingSubject {
  id: string
  name: string
}

interface StoredFloating {
  enabled: boolean
  items: string[]
  x?: number
  y?: number
  /** 悬浮球大小百分比（80–150），缺省 90 */
  scale?: number
}

type Corner = 'lt' | 'rt' | 'lb' | 'rb'

const ORB_BASE = 56
const SCALE_MIN = 80
const SCALE_MAX = 150
const SCALE_DEFAULT = 90
const EXPANDED = 380
const EDGE = 8
const SNAP = 56
const CONFIG_FILE = 'floating.json'

let win: BrowserWindow | null = null
let expanded = false
let subjects: FloatingSubject[] = []
/** 拖动起点：鼠标用主进程光标坐标；触屏用渲染进程送来的触点屏幕坐标（lastX/lastY 为最新触点） */
let dragStart: {
  winX: number
  winY: number
  x: number
  y: number
  touch: boolean
  lastX: number
  lastY: number
} | null = null
/** 拖动中上一次已应用的窗口坐标，光标没动时不重复 setPosition */
let dragPosition: { x: number; y: number } | null = null
/** 拖动时主进程按 60fps 轮询光标移动窗口；按下球即启动，松开结束 */
let dragTimer: ReturnType<typeof setInterval> | null = null
/** 位移不超过该值按「点击」处理，避免按下时手抖把球挪走 */
const DRAG_THRESHOLD = 3
/** 触屏手指抖动比鼠标大，阈值放宽，否则轻点会变成挪动 */
const TOUCH_THRESHOLD = 10
let stored: StoredFloating = { enabled: false, items: [...FLOATING_ITEMS] }
/** 小球圆心（屏幕坐标）：展开/收起都围绕它换窗口，避免收起时跳到展开窗口的几何中心 */
let anchor: { x: number; y: number } | null = null
/** 极端情况下窗口一直不可见时，重建一次窗口（每次运行只尝试一次） */
let recreateTried = false
/** Windows 首帧用可聚焦窗口 show() 落屏，500ms 后再收回可聚焦（每次建窗一次） */
let focusableReleased = false
/** 悬浮球大小百分比（80–150）。默认 90%，比最初的 56px 略小 */
let orbScale = SCALE_DEFAULT

function sanitizeScale(value: unknown): number {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return SCALE_DEFAULT
  return Math.min(SCALE_MAX, Math.max(SCALE_MIN, n))
}

function orbSize(): number {
  return Math.round((ORB_BASE * orbScale) / 100)
}

/** 收起态窗口尺寸：球径 + 两侧各 4px 镂空，避免透明窗口裁掉球体描边 */
function collapsedSize(): number {
  return orbSize() + EDGE
}

function halfCollapsed(): number {
  return collapsedSize() / 2
}

const iconSvg = `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="sfg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFA53A"/><stop offset="1" stop-color="#F4511E"/></linearGradient></defs><rect width="64" height="64" rx="15" fill="#1A1310"/><path fill="url(#sfg)" d="M18 14c.8 5.8 2.8 7.8 8.6 8.6-5.8.8-7.8 2.8-8.6 8.6-.8-5.8-2.8-7.8-8.6-8.6 5.8-.8 7.8-2.8 8.6-8.6z"/><rect x="29" y="20" width="25" height="6" rx="3" fill="url(#sfg)"/><rect x="17" y="34" width="37" height="6" rx="3" fill="#F7E9DC" opacity=".58"/><rect x="17" y="44" width="21" height="6" rx="3" fill="#F7E9DC" opacity=".3"/></svg>`

const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" />
<style>
html,body{margin:0;width:100%;height:100%;background:transparent;overflow:hidden;user-select:none;
  font-family:system-ui,"Microsoft YaHei",sans-serif}
#orb{position:absolute;width:56px;height:56px;box-sizing:border-box;border-radius:50%;background:radial-gradient(circle at 32% 28%,#3a2a20,#140e0b 72%);
  border:1px solid rgba(255,165,58,.45);
  display:grid;place-items:center;cursor:pointer;touch-action:none;-webkit-touch-callout:none;-webkit-user-drag:none;
  transition:opacity .12s ease,transform .14s ease;opacity:0}
#orb:active{transform:scale(.94)}
#orb svg{width:38px;height:38px;pointer-events:none;filter:drop-shadow(0 2px 6px rgba(244,81,30,.35))}
.arc-btn{position:absolute;width:64px;min-height:56px;padding:6px 3px;border-radius:15px;border:1px solid rgba(255,165,58,.34);
  background:rgba(26,19,16,.95);color:#F7E9DC;font-size:12px;display:flex;flex-direction:column;align-items:center;
  justify-content:center;gap:2px;cursor:pointer;box-shadow:0 10px 30px rgba(0,0,0,.4);opacity:0;transform:scale(.72);
  transition:opacity .16s ease,transform .16s ease;pointer-events:none}
body.open .arc-btn{opacity:1;transform:scale(1);pointer-events:auto}
body.closing .arc-btn{opacity:0;transform:scale(.9)}
.glyph{font-size:15px;line-height:1;color:#FFB264}
#subjects{position:absolute;width:238px;padding:10px;border-radius:20px;background:rgba(20,15,12,.97);
  border:1px solid rgba(255,165,58,.3);display:none;grid-template-columns:1fr 1fr;gap:8px;max-height:252px;
  overflow:auto;box-shadow:0 14px 40px rgba(0,0,0,.5)}
#subjects.show{display:grid}
#subjects button{padding:9px 6px;border-radius:12px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.06);
  color:#F7E9DC;font-size:12px;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#empty{position:absolute;color:#f7e9dc;font-size:12px;opacity:.6;display:none}
</style></head><body>
<div id="orb" title="星焰作业板">${iconSvg}</div>
<div id="subjects"></div>
<div id="empty">还没有科目</div>
<script>
let ORB=56,SIZE=380,scale=90,EDGE=8
const GAP=4
const LEGEND={board:['▦','作业看板'],homework:['✎','布置作业'],random:['⟳','随机点名'],timer:['⏱','计时器'],stopwatch:['⏲','秒表']}
const ARC={lt:0,rt:90,rb:180,lb:270}
const api=window.sfFloating
const orb=document.getElementById('orb')
const subjectsEl=document.getElementById('subjects')
const emptyEl=document.getElementById('empty')
let corner='lt',items=[],subjects=[],expanded=false,subjectsOpen=false
let pressed=false,pointerId=0,settled=false,touchPointer=false
let startX=0,startY=0,lastX=0,lastY=0,moved=false
let touchRaf=0,pendingTouch=null
let toggling=false,arcKey=''

// 触屏每帧只送最新一个触点，避免 pointermove 高频把 IPC 打满
function queueTouch(x,y){
  pendingTouch={x,y}
  if(touchRaf) return
  touchRaf=requestAnimationFrame(()=>{
    touchRaf=0
    const p=pendingTouch
    pendingTouch=null
    if(p) api.dragTo(p.x,p.y)
  })
}

// 收起态窗口 = 球径 + EDGE(8)，展开态 = 380×380：小球统一距外角 GAP(4)。
// 用 CSS 左右/上下吸附到对应屏幕角，窗口缩放期间由浏览器自动贴住，不依赖 JS 重算 innerWidth，避免先跳位再归位。
// 悬浮球大小可在设置里调 80%–150%：主进程会随之收缩/放大窗口，这里同步球的直径与图标
function applyScale(pct){
  const n=Math.round(Number(pct))
  scale=Number.isFinite(n)?Math.max(80,Math.min(150,n)):90
  ORB=Math.round(56*scale/100)
  orb.style.width=ORB+'px';orb.style.height=ORB+'px'
  const icon=orb.firstElementChild
  if(icon){const s=Math.round(38*scale/100);icon.style.width=s+'px';icon.style.height=s+'px'}
}
function place(){
  const left=corner.indexOf('l')===0
  const top=corner.indexOf('t')===1
  // 收起态窗口 = 球径 + EDGE(8)，展开态 = 380×380：小球统一距外角 GAP(4)。
  // 用 CSS 左右/上下吸附到对应屏幕角，窗口缩放期间由浏览器自动贴住，不依赖 JS 重算 innerWidth，避免先跳位再归位。
  orb.style.left=left?GAP+'px':''
  orb.style.right=left?'':GAP+'px'
  orb.style.top=top?GAP+'px':''
  orb.style.bottom=top?'':GAP+'px'
  placeSubjects()
}

function placeSubjects(){
  const left=corner.indexOf('l')===0
  const top=corner.indexOf('t')===1
  subjectsEl.style.left=left?'96px':''
  subjectsEl.style.right=left?'':'96px'
  subjectsEl.style.top=top?'96px':''
  subjectsEl.style.bottom=top?'':'96px'
  emptyEl.style.left=left?'110px':''
  emptyEl.style.right=left?'':'160px'
  emptyEl.style.top=top?'110px':''
  emptyEl.style.bottom=top?'':'150px'
}

function clearArc(){
  document.querySelectorAll('.arc-btn').forEach(el=>el.remove())
  arcKey=''
}

function arcLayout(list){
  const n=list.length
  const step=n>1?90/(n-1):0
  const atLeft=corner.indexOf('l')===0, atTop=corner.indexOf('t')===1
  // 以展开窗口固定尺寸 SIZE 和球体锚点计算，不等 resize 事件，缩放途中也不会用错窗口尺寸
  const cx=atLeft?GAP+ORB/2:SIZE-GAP-ORB/2
  const cy=atTop?GAP+ORB/2:SIZE-GAP-ORB/2
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))
  const BW=64,BH=56
  // 最少半径由相邻按钮弦长决定：按钮宽 72 + 间隙 8，留 4px 余量
  let r=n>1?Math.ceil((BW/2+4)/Math.sin((step/2)*Math.PI/180))+4:0
  const orbBox={left:cx-ORB/2-2,top:cy-ORB/2-2,right:cx+ORB/2+2,bottom:cy+ORB/2+2}
  const collide=(a,b)=>a.left<b.right+6&&b.left<a.right+6&&a.top<b.bottom+6&&b.top<a.bottom+6
  const layout=(radius)=>list.map((kind,i)=>{
    const a=(ARC[corner]+step*i)*Math.PI/180
    const left=clamp(cx+Math.cos(a)*radius-BW/2,2,SIZE-BW-2)
    const top=clamp(cy+Math.sin(a)*radius-BH/2,2,SIZE-BH-2)
    return {left,top,right:left+BW,bottom:top+BH}
  })
  for(;r<=280;r+=4){
    const rects=layout(r)
    const clear=rects.every((rc,i)=>!collide(rc,orbBox)&&rects.every((o,j)=>j<=i||!collide(rc,o)))
    if(clear) return {radius:r,rects}
  }
  return {radius:280,rects:layout(280)}
}
function renderArc(force){
  if(!expanded||subjectsOpen){clearArc();return}
  const key=corner+'|'+scale+'|'+items.join(',')
  if(!force&&key===arcKey&&document.querySelector('.arc-btn')) return
  clearArc()
  arcKey=key
  const list=items.filter(k=>LEGEND[k])
  const {rects}=arcLayout(list)
  list.forEach((kind,i)=>{
    const el=document.createElement('button')
    el.className='arc-btn'
    el.innerHTML='<span class="glyph">'+LEGEND[kind][0]+'</span><span>'+LEGEND[kind][1]+'</span>'
    el.style.left=rects[i].left+'px'
    el.style.top=rects[i].top+'px'
    el.addEventListener('click',ev=>{ev.stopPropagation();choose(kind)})
    document.body.appendChild(el)
  })
}

function renderSubjects(){
  subjectsEl.innerHTML=''
  subjects.forEach(sub=>{
    const b=document.createElement('button')
    b.textContent=sub.name
    b.title=sub.name
    b.addEventListener('click',ev=>{ev.stopPropagation();act('homework',sub.id)})
    subjectsEl.appendChild(b)
  })
  emptyEl.style.display=subjects.length?'none':'block'
}

function openSubjects(){
  subjectsOpen=true
  document.body.classList.remove('open')
  clearArc()
  renderSubjects()
  subjectsEl.classList.add('show')
}

function closeAll(){
  subjectsOpen=false
  expanded=false
  document.body.classList.remove('open')
  subjectsEl.classList.remove('show')
  emptyEl.style.display='none'
  clearArc()
}


function sleep(ms){return new Promise(r=>setTimeout(r,ms))}
function waitForResized(big){
  return new Promise(resolve=>{
    const ok=()=>big?window.innerWidth>=SIZE-1:window.innerWidth<=ORB+EDGE+2
    if(ok()){resolve();return}
    let done=false
    const finish=()=>{
      if(done)return
      done=true
      window.removeEventListener('resize',onResize)
      clearTimeout(timer)
      resolve()
    }
    const onResize=()=>{if(ok())finish()}
    const timer=setTimeout(finish,200)
    window.addEventListener('resize',onResize)
  })
}
async function setExpandedState(next){
  if(next){
    await api.setExpanded(true)
    await waitForResized(true)
    expanded=true
    place()
    renderArc(true)
    // 等窗口尺寸到位后再打开类名，扇形走透明度/缩放过渡，而不是随窗口一起硬弹出来
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
    if(expanded&&!subjectsOpen) document.body.classList.add('open')
  }else{
    document.body.classList.remove('open')
    document.body.classList.add('closing')
    await sleep(170)
    await api.setExpanded(false)
    await waitForResized(false)
    expanded=false
    document.body.classList.remove('closing')
    clearArc()
    place()
  }
}
async function toggle(){
  if(toggling) return
  toggling=true
  try{
    if(subjectsOpen){
      closeAll()
      await api.setExpanded(false)
      await waitForResized(false)
      place()
    }else if(expanded){
      await setExpandedState(false)
    }else{
      await setExpandedState(true)
    }
  }finally{
    toggling=false
  }
}

function act(kind,subjectId){
  closeAll()
  api.action(kind,subjectId)
}

function choose(kind){
  if(kind==='homework'){openSubjects();return}
  act(kind)
}

function applyConfig(cfg){
  corner=cfg.corner||corner
  items=Array.isArray(cfg.items)?cfg.items:[]
  subjects=Array.isArray(cfg.subjects)?cfg.subjects:[]
  applyScale(cfg.scale)
  // 展开/收起动画进行中时忽略主进程推来的旧 expanded，避免刚收起又被加回 open 闪一下
  if(!toggling&&typeof cfg.expanded==='boolean'){
    if(cfg.expanded&&!expanded){
      expanded=true
      if(!subjectsOpen) document.body.classList.add('open')
    }else if(!cfg.expanded&&expanded){
      closeAll()
    }
  }
  place()
  renderArc()
  orb.style.opacity='1'
}

// 鼠标拖动完全交给主进程：按住球时主进程按 60fps 读真实光标位置移动窗口，
// 不依赖渲染进程的 pointermove（透明/不可聚焦窗口在部分 Windows 环境收不到移动事件，
// 之前"拖动毫无反应"就是卡在这里）。渲染进程只负责按下开始、松开结束。
// 触屏相反：Windows 触屏不会移动系统光标，必须由渲染进程把触点屏幕坐标送过来。
orb.addEventListener('pointerdown',e=>{
  if(toggling)return
  if(e.pointerType==='mouse'&&e.button!==0)return
  pressed=true;pointerId=e.pointerId;settled=false;moved=false
  touchPointer=e.pointerType==='touch'
  startX=e.screenX;startY=e.screenY;lastX=startX;lastY=startY
  try{orb.setPointerCapture(e.pointerId)}catch{}
  // 展开态/科目面板下按住球是"点击收起"，不进入拖动
  if(expanded||subjectsOpen) return
  if(touchPointer) api.beginDrag(startX,startY); else api.beginDrag()
})
orb.addEventListener('pointermove',e=>{
  if(!pressed||!touchPointer||e.pointerId!==pointerId)return
  if(Math.abs(e.screenX-startX)+Math.abs(e.screenY-startY)>10) moved=true
  if(!moved)return
  lastX=e.screenX;lastY=e.screenY
  if(expanded||subjectsOpen)return
  queueTouch(lastX,lastY)
})
// 触屏长按不要弹系统右键菜单/选字
orb.addEventListener('contextmenu',e=>e.preventDefault())

function finishPointer(e,cancel){
  if(!pressed||e.pointerId!==pointerId||settled)return
  settled=true
  pressed=false;pointerId=0
  if(cancel){
    if(touchRaf){cancelAnimationFrame(touchRaf);touchRaf=0;pendingTouch=null}
    api.cancelDrag();return
  }
  // 触屏松手前把最后一帧触点补发出去，别丢最后一段位移
  if(touchPointer){
    if(touchRaf){cancelAnimationFrame(touchRaf);touchRaf=0;pendingTouch=null}
    api.dragTo(lastX,lastY)
  }
  api.endDrag().then(r=>{
    if(r.clicked){toggle();return}
    corner=r.corner;place();renderArc()
  })
}
orb.addEventListener('pointerup',e=>finishPointer(e,false))
orb.addEventListener('pointercancel',e=>finishPointer(e,true))
orb.addEventListener('lostpointercapture',e=>{
  if(pressed&&e.pointerId===pointerId) finishPointer(e,false)
})
api.onConfig(applyConfig)
api.init().then(applyConfig)
</script></body></html>`

function sanitizeItems(items: unknown): string[] {
  if (!Array.isArray(items)) return [...FLOATING_ITEMS]
  const picked = FLOATING_ITEMS.filter((kind) => items.includes(kind))
  return picked.length ? picked : [...FLOATING_ITEMS]
}

function sanitizeSubjects(list: unknown): FloatingSubject[] {
  if (!Array.isArray(list)) return []
  return list
    .filter((item): item is FloatingSubject => {
      return typeof item === 'object' && item !== null && typeof (item as FloatingSubject).id === 'string' && typeof (item as FloatingSubject).name === 'string'
    })
    .slice(0, 40)
    .map((item) => ({ id: item.id, name: item.name.slice(0, 24) }))
}

function centerOf(winBounds: Electron.Rectangle): { x: number; y: number } {
  return { x: Math.round(winBounds.x + winBounds.width / 2), y: Math.round(winBounds.y + winBounds.height / 2) }
}

function computeCorner(x: number, y: number): Corner {
  const display = screen.getDisplayNearestPoint({ x, y })
  const wa = display.workArea
  const left = x < wa.x + wa.width / 2
  const top = y < wa.y + wa.height / 2
  return ((left ? 'l' : 'r') + (top ? 't' : 'b')) as Corner
}

function clampCenter(center: { x: number; y: number }): { x: number; y: number } {
  const display = screen.getDisplayNearestPoint(center)
  const wa = display.workArea
  const margin = halfCollapsed() + EDGE
  return {
    x: Math.round(Math.min(Math.max(center.x, wa.x + margin), wa.x + wa.width - margin)),
    y: Math.round(Math.min(Math.max(center.y, wa.y + margin), wa.y + wa.height - margin)),
  }
}

/**
 * 默认位置：屏幕右下角、圆心距整屏最下方 1/8 屏高（落在整屏高度的 87.5% 处）。
 * 首次开启或点「重置位置」时回到这里。
 */
function defaultAnchor(): { x: number; y: number } {
  const display = screen.getPrimaryDisplay()
  const wa = display.workArea
  const bounds = display.bounds
  return clampCenter({
    x: wa.x + wa.width - (halfCollapsed() + EDGE),
    y: Math.round(bounds.y + bounds.height - bounds.height / 8),
  })
}

function currentCenter(): { x: number; y: number } {
  if (anchor) return clampCenter(anchor)
  if (win && !win.isDestroyed() && !expanded) return clampCenter(centerOf(win.getBounds()))
  if (typeof stored.x === 'number' && typeof stored.y === 'number') return clampCenter({ x: stored.x, y: stored.y })
  return defaultAnchor()
}

function boundsFor(expandedNow: boolean): Electron.Rectangle {
  const { x, y } = currentCenter()
  const corner = computeCorner(x, y)
  if (!expandedNow) {
    const size = collapsedSize()
    const half = halfCollapsed()
    return { x: Math.round(x - half), y: Math.round(y - half), width: size, height: size }
  }
  // 展开时让小球仍停在外侧角：窗口以小球圆心为锚向屏幕内侧生长
  const half = halfCollapsed()
  const x0 = corner.startsWith('l') ? x - half : x + half - EXPANDED
  const y0 = corner.endsWith('t') ? y - half : y + half - EXPANDED
  return { x: Math.round(x0), y: Math.round(y0), width: EXPANDED, height: EXPANDED }
}

function pushConfig(): void {
  if (!win || win.isDestroyed()) return
  win.webContents.send('floating:config', {
    corner: computeCorner(currentCenter().x, currentCenter().y),
    items: stored.items,
    subjects,
    expanded,
    scale: orbScale,
  })
}

function applyExpanded(next: boolean): boolean {
  if (next && !expanded && win && !win.isDestroyed()) {
    // 从收起态展开时记录小球圆心，之后收起仍回到同一位置
    anchor = clampCenter(centerOf(win.getBounds()))
  }
  expanded = next
  if (win && !win.isDestroyed()) {
    const wasVisible = win.isVisible()
    win.setBounds(boundsFor(next), false)
    // 已上屏的窗口只改尺寸：再走 reveal 会做 1px 尺寸抖动和 moveTop，表现为每次展开闪一下。
    if (next && !wasVisible) revealFloating(4)
  }
  return expanded
}

function logFloating(message: string): void {
  try {
    appendFileSync(join(app.getPath('userData'), 'floating.log'), `[${new Date().toISOString()}] ${message}\n`)
  } catch {
    /* 诊断日志写不进去不影响功能 */
  }
}

/**
 * 透明无边框窗口在部分 Windows 显卡/驱动上会「show 了但整窗不上屏」或首帧不重绘。
 * 首帧策略（Windows）：建窗时先保持可聚焦，用 show()（而不是 showInactive）确保真正落到桌面，
 * 立刻 blur() 把焦点还给看板，500ms 后 setFocusable(false) 收回「不抢焦点」；
 * 再轻推一次尺寸触发重绘，最后挪到最上层。非 Windows 仍用 showInactive。
 */
function revealFloating(attempt: number): void {
  const target = win
  if (!target || target.isDestroyed()) return
  try {
    const wasVisible = target.isVisible()
    if (!wasVisible) {
      if (process.platform === 'win32') {
        target.show()
        target.blur()
      } else {
        target.showInactive()
        if (!target.isVisible()) target.show()
      }
    }
    // 1px 尺寸轻推只用于首帧唤醒；窗口已可见时再推会闪屏
    if (process.platform === 'win32' && !wasVisible) {
      const b = target.getBounds()
      target.setBounds({ x: b.x, y: b.y, width: b.width + 1, height: b.height }, false)
      target.setBounds(b, false)
      target.moveTop()
    }
    if (target.isVisible()) releaseFocusable(target)
  } catch (error) {
    logFloating(`reveal#${attempt} 失败：${String(error)}`)
  }
  logFloating(
    `reveal#${attempt} visible=${target.isVisible()} bounds=${JSON.stringify(target.getBounds())} platform=${process.platform}`,
  )
  if (!target.isVisible() && attempt >= 3 && !recreateTried) {
    recreateTried = true
    logFloating('多次 show 后仍不可见，销毁并重建悬浮窗')
    target.destroy()
    win = null
    setTimeout(() => {
      if (stored.enabled) createWindow()
    }, 500)
  }
}

/** Windows：首帧落屏后收回可聚焦，之后点击悬浮球不会抢走看板/其它窗口的焦点 */
function releaseFocusable(target: BrowserWindow): void {
  if (process.platform !== 'win32' || focusableReleased) return
  focusableReleased = true
  setTimeout(() => {
    if (target.isDestroyed()) return
    try {
      target.setFocusable(false)
      // 改窗口 style 后个别驱动会丢首帧，再轻推一次尺寸触发重绘并重新置顶
      const b = target.getBounds()
      target.setBounds({ x: b.x, y: b.y, width: b.width + 1, height: b.height }, false)
      target.setBounds(b, false)
      target.moveTop()
      logFloating(`首帧落屏后已收回可聚焦 visible=${target.isVisible()}`)
    } catch (error) {
      logFloating(`setFocusable(false) 失败：${String(error)}`)
    }
  }, 500)
}

function createWindow(): void {
  if (win && !win.isDestroyed()) return
  const bounds = boundsFor(false)
  focusableReleased = false
  win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: collapsedSize(),
    height: collapsedSize(),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // Windows 上 focusable:false 的窗口对 showInactive() 的落屏表现不稳定（部分显卡驱动整窗不上屏），
    // 这里先可聚焦，首帧落屏后再 setFocusable(false) 收回。
    focusable: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/floating.js'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true)
  logFloating(
    `createWindow anchor=${JSON.stringify(anchor)} bounds=${JSON.stringify(win.getBounds())} platform=${process.platform}`,
  )
  // ready-to-show 在个别显卡驱动上可能不触发（主窗口踩过同一个坑），
  // 没有兜底时悬浮球窗口会一直保持 show:false，用户只看到「开了开关但没有球」。
  const self = win
  // 透明无边框窗口在部分 Windows 显卡/驱动上会出现「show 了但整窗不上屏」，
  // 或者首帧不重绘；这里多次兜底，并在 Windows 上轻推一次尺寸强制重绘。
  self.once('ready-to-show', () => revealFloating(1))
  const revealTimer2 = setTimeout(() => revealFloating(2), 1200)
  const revealTimer3 = setTimeout(() => revealFloating(3), 4000)
  self.webContents.on('render-process-gone', (_event, details) => {
    logFloating(`渲染进程退出：${details.reason} exitCode=${details.exitCode}`)
  })
  self.on('closed', () => {
    clearTimeout(revealTimer2)
    clearTimeout(revealTimer3)
    win = null
  })
  void self.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
}

function destroyWindow(): void {
  expanded = false
  anchor = null
  dragStart = null
  dragPosition = null
  stopDragLoop()
  if (win && !win.isDestroyed()) win.destroy()
  win = null
}

const TOOL_KINDS: readonly ToolKind[] = ['random', 'homework', 'timer', 'stopwatch']

function forwardAction(kind: string, subjectId?: string): void {
  applyExpanded(false)
  if (kind === 'board') {
    showMainWindow()
    return
  }
  if ((TOOL_KINDS as readonly string[]).includes(kind)) {
    // 工具弹窗直接以独立小窗在屏幕正中打开，不再拉起整个看板
    openToolWindow(kind as ToolKind, subjectId)
    return
  }
  // 其它动作仍交给主窗口的看板处理
  showMainWindow()
  const main = getMainWindow()
  if (main && !main.isDestroyed()) {
    if (!main.isVisible()) main.show()
    main.focus()
    main.webContents.send('sf:floating:action', { kind, subjectId })
  }
}

function snapCenter(): { x: number; y: number } {
  const center = currentCenter()
  const display = screen.getDisplayNearestPoint(center)
  const wa = display.workArea
  let { x, y } = center
  const margin = halfCollapsed() + EDGE
  if (Math.abs(x - wa.x) < SNAP) x = wa.x + margin
  if (Math.abs(wa.x + wa.width - x) < SNAP) x = wa.x + wa.width - margin
  if (Math.abs(y - wa.y) < SNAP) y = wa.y + margin
  if (Math.abs(wa.y + wa.height - y) < SNAP) y = wa.y + wa.height - margin
  x = Math.min(Math.max(x, wa.x + margin), wa.x + wa.width - margin)
  y = Math.min(Math.max(y, wa.y + margin), wa.y + wa.height - margin)
  return { x: Math.round(x), y: Math.round(y) }
}

function stopDragLoop(): void {
  if (!dragTimer) return
  clearInterval(dragTimer)
  dragTimer = null
}

/** 把拖动窗口落到「指针相对起点位移」上；delta 来自光标或触摸点 */
function applyDragTo(px: number, py: number): void {
  if (!win || win.isDestroyed() || !dragStart) return
  const dx = px - dragStart.x
  const dy = py - dragStart.y
  const limit = dragStart.touch ? TOUCH_THRESHOLD : DRAG_THRESHOLD
  if (Math.abs(dx) + Math.abs(dy) <= limit) return
  const nx = Math.round(dragStart.winX + dx)
  const ny = Math.round(dragStart.winY + dy)
  if (dragPosition && dragPosition.x === nx && dragPosition.y === ny) return
  dragPosition = { x: nx, y: ny }
  win.setPosition(nx, ny, false)
}

/** 鼠标拖动：读真实光标并移动窗口（主进程自己驱动，不依赖渲染进程 pointermove） */
function applyDragStep(): void {
  if (!dragStart || dragStart.touch) return
  const cursor = screen.getCursorScreenPoint()
  applyDragTo(cursor.x, cursor.y)
}

function persist(): void {
  const center = currentCenter()
  anchor = center
  stored = { ...stored, x: center.x, y: center.y }
  writeJson(CONFIG_FILE, stored)
}

function registerIpc(): void {
  ipcMain.handle('floating:init', () => ({
    corner: computeCorner(currentCenter().x, currentCenter().y),
    items: stored.items,
    subjects,
    expanded,
    scale: orbScale,
  }))
  ipcMain.handle('floating:set-expanded', (_e, want: boolean) => applyExpanded(Boolean(want)))
  // 触摸拖动由渲染进程送触点屏幕坐标（Windows 上触屏不会移动系统光标，
  // screen.getCursorScreenPoint() 拿不到手指位置），鼠标拖动仍由主进程轮询光标。
  ipcMain.on('floating:drag-begin', (_e, payload?: { x?: number; y?: number }) => {
    if (!win || win.isDestroyed()) return
    stopDragLoop()
    const b = win.getBounds()
    dragPosition = { x: b.x, y: b.y }
    const tx = Number(payload?.x)
    const ty = Number(payload?.y)
    if (Number.isFinite(tx) && Number.isFinite(ty)) {
      dragStart = { winX: b.x, winY: b.y, x: tx, y: ty, touch: true, lastX: tx, lastY: ty }
      logFloating(`drag-begin 输入=触屏 触点=${tx},${ty} 窗口=${b.x},${b.y}`)
      return
    }
    // 用主进程读到的真实光标位置作为拖动起点，并自己轮询光标移动窗口。
    // 不再依赖渲染进程的 pointermove：透明/不可聚焦窗口在某些 Windows 环境下
    // 收不到按住鼠标时的移动事件，早先的「拖动完全没反应」就是卡在这里。
    const cursor = screen.getCursorScreenPoint()
    dragStart = { winX: b.x, winY: b.y, x: cursor.x, y: cursor.y, touch: false, lastX: cursor.x, lastY: cursor.y }
    dragTimer = setInterval(applyDragStep, 16)
    logFloating(`drag-begin 输入=鼠标 光标=${cursor.x},${cursor.y} 窗口=${b.x},${b.y}`)
  })
  // 触摸拖动中的触点位置（渲染进程 rAF 节流后送最新一帧）
  ipcMain.on('floating:drag-move', (_e, payload?: { x?: number; y?: number }) => {
    if (!dragStart || !dragStart.touch) return
    const x = Number(payload?.x)
    const y = Number(payload?.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    dragStart.lastX = x
    dragStart.lastY = y
    applyDragTo(x, y)
  })
  // 取消拖动（pointercancel / 丢失指针捕获）：停在当前位置，不吸附也不跳回起点
  ipcMain.on('floating:drag-cancel', () => {
    stopDragLoop()
    dragStart = null
    dragPosition = null
  })
  ipcMain.handle('floating:drag-end', () => {
    stopDragLoop()
    if (!win || win.isDestroyed()) {
      dragStart = null
      dragPosition = null
      return { corner: 'lt' as Corner, clicked: true }
    }
    // 没有拖动记录 = 渲染进程在展开态/科目面板点到球，按点击处理
    if (!dragStart) {
      const at = centerOf(win.getBounds())
      return { corner: computeCorner(at.x, at.y), clicked: true }
    }
    // 位移没过阈值视为点击：窗口放回原位，交给渲染进程 toggle
    const pointer = dragStart.touch
      ? { x: dragStart.lastX, y: dragStart.lastY }
      : screen.getCursorScreenPoint()
    const dx = pointer.x - dragStart.x
    const dy = pointer.y - dragStart.y
    const limit = dragStart.touch ? TOUCH_THRESHOLD : DRAG_THRESHOLD
    let clicked = false
    if (Math.abs(dx) + Math.abs(dy) <= limit) {
      clicked = true
      win.setPosition(dragStart.winX, dragStart.winY, false)
    } else {
      const nx = Math.round(dragStart.winX + dx)
      const ny = Math.round(dragStart.winY + dy)
      if (!dragPosition || dragPosition.x !== nx || dragPosition.y !== ny) {
        win.setPosition(nx, ny, false)
      }
    }
    dragStart = null
    dragPosition = null
    if (clicked) {
      const at = centerOf(win.getBounds())
      logFloating(`drag-end 视为点击 位移未超阈值 center=${at.x},${at.y}`)
      return { corner: computeCorner(at.x, at.y), clicked: true }
    }
    anchor = clampCenter(centerOf(win.getBounds()))
    const center = snapCenter()
    anchor = center
    const size = collapsedSize()
    const half = halfCollapsed()
    win.setBounds({ x: Math.round(center.x - half), y: Math.round(center.y - half), width: size, height: size }, false)
    persist()
    logFloating(`drag-end 吸附完成后 center=${center.x},${center.y}`)
    return { corner: computeCorner(center.x, center.y), clicked: false }
  })
  ipcMain.handle('floating:action', (_e, payload: { kind?: string; subjectId?: string }) => {
    const kind = String(payload?.kind ?? '')
    if (!FLOATING_ITEMS.includes(kind as FloatingKind)) return false
    forwardAction(kind, payload?.subjectId)
    return true
  })

  ipcMain.handle('sf:floating:configure', (_e, config: { enabled?: boolean; items?: unknown; scale?: unknown }) => {
    applyConfig(config)
    return true
  })
  // 设置页「重置悬浮球位置」：回到默认的右下角、距整屏最下方 1/8 屏高
  ipcMain.handle('sf:floating:reset-position', () => {
    anchor = defaultAnchor()
    expanded = false
    if (win && !win.isDestroyed()) win.setBounds(boundsFor(false), false)
    persist()
    pushConfig()
    return { corner: computeCorner(anchor.x, anchor.y), x: anchor.x, y: anchor.y }
  })
  ipcMain.handle('sf:floating:subjects', (_e, list: unknown) => {
    subjects = sanitizeSubjects(list)
    pushConfig()
    return true
  })
}

function applyConfig(config: { enabled?: boolean; items?: unknown; scale?: unknown }): void {
  const nextScale = sanitizeScale(config.scale ?? orbScale)
  logFloating(
    `configure 收到 enabled=${String(config.enabled)} items=${
      Array.isArray(config.items) ? config.items.length : 'n/a'
    } scale=${nextScale}（落盘前 ${stored.enabled ? '开' : '关'} scale=${orbScale}）`,
  )
  const scaleChanged = nextScale !== orbScale
  orbScale = nextScale
  stored = {
    ...stored,
    enabled: typeof config.enabled === 'boolean' ? config.enabled : stored.enabled,
    items: sanitizeItems(config.items ?? stored.items),
    scale: nextScale,
  }
  writeJson(CONFIG_FILE, stored)
  if (stored.enabled) {
    const existed = Boolean(win && !win.isDestroyed())
    createWindow()
    if (!existed) revealFloating(0)
    pushConfig()
    // 收起态下改大小：窗口跟着球径重排（圆心不变），页面收到新 scale 后同步球体
    if (scaleChanged && win && !win.isDestroyed() && !expanded) {
      // 收起态下改大小：窗口跟着球径重排（圆心不变），页面收到新 scale 后同步球体
      win.setBounds(boundsFor(false), false)
      pushConfig()
      logFloating(`scale=${orbScale} 窗口已重排 bounds=${JSON.stringify(win.getBounds())}`)
    }
  } else {
    logFloating('configure 解析为关闭 → 不建窗')
    destroyWindow()
  }
}

export function initFloating(): void {
  stored = readJson<StoredFloating>(CONFIG_FILE, { enabled: false, items: [...FLOATING_ITEMS] })
  stored.items = sanitizeItems(stored.items)
  orbScale = sanitizeScale(stored.scale)
  logFloating(
    `initFloating 启动读取 enabled=${stored.enabled ? '开' : '关'} items=${stored.items.length} scale=${orbScale}`,
  )
  registerIpc()
  const reposition = (): void => {
    if (!win || win.isDestroyed()) return
    win.setBounds(boundsFor(expanded), false)
    revealFloating(5)
  }
  screen.on('display-metrics-changed', reposition)
  screen.on('display-added', reposition)
  screen.on('display-removed', reposition)
  if (stored.enabled) {
    createWindow()
    pushConfig()
  }
}

export function destroyFloating(): void {
  destroyWindow()
}
