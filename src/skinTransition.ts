import type { CatSkinConfig } from './catSkins';

/**
 * 皮肤切换“换班”过渡动画（独立 overlay，不侵入 2D 引擎核心）。
 * 参考 Clack Clack 换班：新角色四足从左侧走入 → 旧角色起身 → 两猫四足站立低头对视
 * → 旧角色四足向右侧走掉 → 新角色走到键盘前坐下。平静、可爱、优雅，不弓背哈气。
 * 播放期间由主窗口隐藏底层真实宠物，避免叠加。每次切换都播，点击可跳过。
 */

interface CharVisual {
  kind: 'cat' | 'dog';
  fur: string;
  furDark: string;
  outline: string;
  ear: string;
  earInner: string;
  tan: string;
  cream: string;
  eyeTop: string;
  eyeBottom: string;
  pupil: string;
  nose: string;
  blush: string;
}

export interface TransitionStage {
  centerX: number;
  groundY: number;
  scale: number;
}

export interface PlayOptions {
  from: CatSkinConfig;
  to: CatSkinConfig;
  stage: TransitionStage;
  onSwitch: () => void;
  onDone: () => void;
}

// 时间轴（秒）
const TOTAL = 5.6;
const WALKIN_END = 1.5;
const STANDUP_END = 1.85;
const CONFRONT_END = 3.3;
const WALKOUT_END = 4.5;
const SWITCH_AT = 3.9;
const SITDOWN_END = 5.25;
const FADE_AT = 5.3;

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}
function smooth(x: number): number {
  return x * x * (3 - 2 * x);
}
function seg(lt: number, t0: number, t1: number): number {
  return clamp01((lt - t0) / (t1 - t0));
}
function fract(x: number): number {
  return x - Math.floor(x);
}
function phash(n: number): number {
  return fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);
}

// ---------- 颜色工具 ----------
function hexToRgb(hex: string): [number, number, number] {
  let h = (hex || '').trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h || '000000', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
function mixHex(a: string, b: string, t: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}
function shade(hex: string, amount: number): string {
  const [r, g, b] = hexToRgb(hex);
  if (amount >= 0) return rgbToHex(r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount);
  const k = 1 + amount;
  return rgbToHex(r * k, g * k, b * k);
}

function toVisual(s: CatSkinConfig): CharVisual {
  const isDog = s.id === 'lumodog';
  const fur = s.furColor;
  const outline = s.outlineColor || shade(fur, -0.45);
  return {
    kind: isDog ? 'dog' : 'cat',
    fur,
    furDark: s.furSecondaryColor || shade(fur, -0.18),
    outline,
    ear: s.earOuterColor || fur,
    earInner: s.earInnerColor || mixHex(fur, '#ffffff', 0.35),
    tan: s.armColor || fur,
    cream: s.bellyBibColor || '#f3e7d6',
    eyeTop: s.eyeColorTop || '#5aa04a',
    eyeBottom: s.eyeColorBottom || s.eyeColorTop || '#3c7d3a',
    pupil: s.pupilColor || '#141015',
    nose: s.noseColor || (isDog ? '#1c1712' : shade(fur, -0.5)),
    blush: s.blushColor || 'rgba(255,150,160,0.55)',
  };
}

interface StandState {
  walking: boolean;
  walkPhase: number;
  headDown: boolean;
}

export class SkinTransitionPlayer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private rafId = 0;
  private startMs = 0;
  private running = false;
  private switched = false;
  private opts: PlayOptions | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2d context unavailable');
    this.ctx = ctx;
    this.canvas.addEventListener('pointerdown', () => this.skip());
  }

  resize(): void {
    const dpr = Math.max(window.devicePixelRatio || 1, 1);
    // 用 canvas 自身的 CSS 尺寸（overlay 为 fixed inset:0），避免滚动条导致 innerHeight 偏小
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  play(opts: PlayOptions): void {
    this.opts = opts;
    this.running = true;
    this.switched = false;
    this.resize();
    this.startMs = performance.now();
    cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(this.tick);
  }

  setStatic(opts: PlayOptions): void {
    this.opts = opts;
    this.running = false;
    this.switched = false;
    this.resize();
  }

  renderFrameAt(lt: number): void {
    if (!this.opts) return;
    if (!this.switched && lt >= SWITCH_AT) {
      this.switched = true;
      this.opts.onSwitch();
    }
    this.render(lt);
  }

  skip(): void {
    if (!this.running) return;
    this.finish();
  }

  private finish(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
    if (this.opts && !this.switched) {
      this.switched = true;
      this.opts.onSwitch();
    }
    const done = this.opts?.onDone;
    this.opts = null;
    this.clear();
    done?.();
  }

  private clear(): void {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private tick = (now: number): void => {
    if (!this.running || !this.opts) return;
    const lt = (now - this.startMs) / 1000;
    if (lt >= TOTAL) {
      this.finish();
      return;
    }
    if (!this.switched && lt >= SWITCH_AT) {
      this.switched = true;
      this.opts.onSwitch();
    }
    this.render(lt);
    this.rafId = requestAnimationFrame(this.tick);
  };

  private render(lt: number): void {
    const ctx = this.ctx;
    const o = this.opts!;
    this.resize();
    this.clear();
    const dpr = Math.max(window.devicePixelRatio || 1, 1);
    ctx.save();
    ctx.scale(dpr, dpr);

    const size = 150 * o.stage.scale;
    const cx = o.stage.centerX;
    const gy = o.stage.groundY;

    const walkIn = smooth(seg(lt, 0, WALKIN_END));
    const standUp = smooth(seg(lt, STANDUP_END - 0.32, STANDUP_END));
    const confront = smooth(seg(lt, STANDUP_END, CONFRONT_END));
    const walkOut = smooth(seg(lt, CONFRONT_END, WALKOUT_END));
    const sitDown = smooth(seg(lt, WALKOUT_END, SITDOWN_END));
    const fade = lt > FADE_AT ? 1 - seg(lt, FADE_AT, TOTAL) : 1;

    // 新角色（从左走入，最终坐下）——位置基于自身尺寸，不依赖窗口宽度
    const newStartX = cx - size * 2.4;
    // 对峙：走到旧角色（中心cx）左侧，身体分开、伸长脖子让两个头鼻子刚好相切
    const newConfrontX = cx - size * 1.76;
    let newX = newStartX + (newConfrontX - newStartX) * walkIn;
    // 旧角色走后，新角色走到中心
    newX += (cx - newConfrontX) * sitDown;

    // 旧角色（先坐姿/起身，后向右走掉），对峙时停在中心 cx
    const oldOutX = cx + size * 2.4;
    const oldX = cx + (oldOutX - cx) * walkOut;

    // 新角色姿态：走入时四足行走 → 对峙站立 → 坐下
    const newWalking = lt < WALKIN_END;
    const newStand: StandState = {
      walking: newWalking,
      walkPhase: lt * 9,
      headDown: lt >= STANDUP_END && lt < WALKOUT_END,
    };
    const newSit = sitDown > 0.5;

    // 旧角色姿态：WALKIN 时坐姿 → 起身 → 对峙 → 走出
    const oldWalking = lt >= CONFRONT_END && lt < WALKOUT_END;
    const oldStand: StandState = {
      walking: oldWalking,
      walkPhase: (lt - CONFRONT_END) * 9,
      headDown: lt >= STANDUP_END && lt < CONFRONT_END,
    };
    const oldSit = lt < STANDUP_END - 0.32 * (1 - standUp);

    // ---- 画旧角色（对峙时面朝左，走掉时转身朝右）----
    const oldAlpha = (1 - walkOut) * fade;
    if (oldAlpha > 0.01) {
      ctx.globalAlpha = oldAlpha;
      if (oldSit) {
        // 起身弹跳
        const hop = Math.sin(standUp * Math.PI) * size * 0.06;
        this.drawSitting(toVisual(o.from), oldX, gy - hop, size, lt);
      } else {
        const oldFacing = walkOut > 0.02 ? 1 : -1;
        this.drawStanding(toVisual(o.from), oldX, gy, size, oldFacing, oldStand, lt);
      }
    }

    // ---- 画新角色（在左，面朝右）----
    ctx.globalAlpha = fade;
    if (newSit) {
      this.drawSitting(toVisual(o.to), newX, gy, size, lt);
    } else {
      this.drawStanding(toVisual(o.to), newX, gy, size, 1, newStand, lt);
    }

    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // ================= 四足站立（侧身） =================
  private drawStanding(
    v: CharVisual,
    cx: number,
    gy: number,
    size: number,
    facing: number,
    st: StandState,
    lt: number,
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, gy);
    ctx.scale(facing, 1); // 始终按“面朝右”绘制，facing=-1 翻转

    const lineW = Math.max(1.8, size * 0.02);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const legH = size * 0.38;
    const bodyThick = size * 0.3;
    const bellyY = -legH;
    const bodyCY = bellyY - bodyThick * 0.5;
    const bodyRx = size * 0.42;
    const bodyRy = bodyThick * 0.52;
    const crouch = st.headDown ? size * 0.035 : 0;

    // ---- 尾巴（后端上翘）----
    this.drawStandTail(v, size, bodyCY, bodyRx, lt);

    // ---- 身体（圆润豆形 + 渐变）----
    const g = ctx.createLinearGradient(0, bodyCY - bodyRy - crouch, 0, bodyCY + bodyRy);
    g.addColorStop(0, shade(v.fur, 0.16));
    g.addColorStop(0.62, v.fur);
    g.addColorStop(1, v.furDark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, bodyCY - crouch, bodyRx, bodyRy, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = lineW;
    ctx.strokeStyle = v.outline;
    ctx.stroke();

    // 背部轻微毛茬（对峙时，很短很柔和，只在背弧）
    if (st.headDown) {
      ctx.strokeStyle = v.furDark;
      ctx.lineWidth = Math.max(1.1, size * 0.01);
      for (let i = 0; i < 7; i++) {
        const t = i / 6;
        const px = -bodyRx * 0.7 + t * bodyRx * 1.4;
        const py = bodyCY - crouch - bodyRy * Math.sqrt(Math.max(0, 1 - (px / bodyRx) ** 2));
        const len = size * (0.03 + 0.02 * phash(i + Math.floor(lt * 6)));
        ctx.globalAlpha = 0.7;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + (phash(i) - 0.5) * size * 0.02, py - len);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // ---- 四条腿（行走摆动）----
    const legDefs = [
      { x: -size * 0.3, off: 0, front: false },
      { x: size * 0.18, off: Math.PI, front: true },
      { x: -size * 0.16, off: Math.PI, front: false },
      { x: size * 0.32, off: 0, front: true },
    ];
    for (const leg of legDefs) {
      const swing = st.walking ? Math.sin(st.walkPhase + leg.off) * size * 0.1 : 0;
      const footX = leg.x + swing;
      const legColor = v.kind === 'dog' && leg.front ? v.tan : v.fur;
      // 大腿根部（饱满衔接，减少棍子感）
      ctx.fillStyle = legColor;
      ctx.beginPath();
      ctx.ellipse(leg.x, bellyY + size * 0.03, size * 0.075, size * 0.06, 0, 0, Math.PI * 2);
      ctx.fill();
      // 腿（圆润线条，圆头）
      ctx.strokeStyle = legColor;
      ctx.lineWidth = size * 0.08;
      ctx.beginPath();
      ctx.moveTo(leg.x, bellyY + size * 0.04);
      ctx.lineTo(footX, -size * 0.02);
      ctx.stroke();
      // 圆润脚掌
      ctx.fillStyle = legColor;
      ctx.beginPath();
      ctx.ellipse(footX, -size * 0.012, size * 0.075, size * 0.05, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = Math.max(1.2, size * 0.012);
      ctx.strokeStyle = v.outline;
      ctx.stroke();
    }

    // ---- 头（绕颈部，低头对视）；颈部前伸，让头明显探出身体前端 ----
    const neckX = size * 0.46;
    const neckY = bodyCY - crouch;
    ctx.save();
    ctx.translate(neckX, neckY);
    ctx.rotate(st.headDown ? 0.42 : 0.12);
    const headR = size * 0.26;
    const hx = size * 0.16;
    const hy = -size * 0.1;

    // 耳朵（先画）
    this.drawStandEar(v, size, hx, hy, headR);

    // 头
    const hg = ctx.createRadialGradient(hx - headR * 0.3, hy - headR * 0.3, headR * 0.1, hx, hy, headR * 1.1);
    hg.addColorStop(0, shade(v.fur, 0.18));
    hg.addColorStop(0.65, v.fur);
    hg.addColorStop(1, v.furDark);
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(hx, hy, headR, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = lineW;
    ctx.strokeStyle = v.outline;
    ctx.stroke();

    // 狗：米白口鼻 + 棕眉
    if (v.kind === 'dog') {
      ctx.fillStyle = v.cream;
      ctx.beginPath();
      ctx.ellipse(hx + headR * 0.55, hy + headR * 0.4, headR * 0.32, headR * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = v.tan;
      ctx.beginPath();
      ctx.ellipse(hx - headR * 0.1, hy - headR * 0.5, headR * 0.16, headR * 0.1, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 侧面大眼（一只）
    const ex = hx + headR * 0.12;
    const ey = hy - headR * 0.05;
    const eyeR = headR * 0.3;
    ctx.fillStyle = '#fbfaf6';
    ctx.beginPath();
    ctx.arc(ex, ey, eyeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = Math.max(1.1, size * 0.01);
    ctx.strokeStyle = v.outline;
    ctx.stroke();
    const irisR = eyeR * 0.72;
    const ig = ctx.createRadialGradient(ex, ey, irisR * 0.1, ex, ey, irisR);
    ig.addColorStop(0, v.eyeTop);
    ig.addColorStop(1, v.eyeBottom);
    ctx.fillStyle = ig;
    ctx.beginPath();
    ctx.arc(ex, ey, irisR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = v.pupil;
    ctx.beginPath();
    ctx.arc(ex, ey, irisR * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath();
    ctx.arc(ex - irisR * 0.3, ey - irisR * 0.3, irisR * 0.24, 0, Math.PI * 2);
    ctx.fill();

    // 鼻子
    ctx.fillStyle = v.nose;
    const noseX = hx + headR * (v.kind === 'dog' ? 0.72 : 0.68);
    const noseY = hy + headR * 0.32;
    ctx.beginPath();
    ctx.ellipse(noseX, noseY, headR * 0.13, headR * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    ctx.restore();
  }

  private drawStandTail(
    v: CharVisual,
    size: number,
    bodyCY: number,
    bodyRx: number,
    lt: number,
  ): void {
    const ctx = this.ctx;
    const baseX = -bodyRx * 0.85;
    const baseY = bodyCY;
    if (v.kind === 'dog') {
      // 小毛球尾
      ctx.fillStyle = v.furDark;
      ctx.beginPath();
      ctx.arc(baseX - size * 0.12, baseY - size * 0.18, size * 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = Math.max(1.3, size * 0.014);
      ctx.strokeStyle = v.outline;
      ctx.stroke();
    } else {
      // 柔和弯尾（问号形）：先向后水平伸出，再向上，末端略回钩
      const sway = Math.sin(lt * 6) * size * 0.02;
      ctx.strokeStyle = v.furDark;
      ctx.lineWidth = size * 0.085;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(baseX, baseY);
      ctx.bezierCurveTo(
        baseX - size * 0.42, baseY - size * 0.02,
        baseX - size * 0.42, baseY - size * 0.5 + sway,
        baseX - size * 0.28, baseY - size * 0.64 + sway,
      );
      ctx.stroke();
    }
  }

  private drawStandEar(
    v: CharVisual,
    size: number,
    hx: number,
    hy: number,
    headR: number,
  ): void {
    const ctx = this.ctx;
    if (v.kind === 'dog') {
      // 垂耳：头侧下垂
      ctx.save();
      ctx.translate(hx - headR * 0.55, hy + headR * 0.1);
      ctx.rotate(-0.12);
      ctx.fillStyle = v.ear;
      ctx.beginPath();
      ctx.ellipse(0, headR * 0.5, headR * 0.28, headR * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = Math.max(1.4, size * 0.016);
      ctx.strokeStyle = v.outline;
      ctx.stroke();
      ctx.restore();
    } else {
      // 尖耳
      ctx.fillStyle = v.ear;
      ctx.beginPath();
      ctx.moveTo(hx - headR * 0.5, hy - headR * 0.1);
      ctx.lineTo(hx - headR * 0.35, hy - headR * 0.85);
      ctx.lineTo(hx - headR * 0.05, hy - headR * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = Math.max(1.4, size * 0.016);
      ctx.strokeStyle = v.outline;
      ctx.stroke();
      ctx.fillStyle = v.earInner;
      ctx.beginPath();
      ctx.moveTo(hx - headR * 0.4, hy - headR * 0.18);
      ctx.lineTo(hx - headR * 0.32, hy - headR * 0.62);
      ctx.lineTo(hx - headR * 0.14, hy - headR * 0.24);
      ctx.closePath();
      ctx.fill();
    }
  }

  // ================= 坐姿（正面） =================
  private drawSitting(v: CharVisual, cx: number, gy: number, size: number, lt: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, gy);

    const lineW = Math.max(2, size * 0.02);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 梨形身体
    const topY = -size * 0.5;
    const botY = -size * 0.02;
    const neckW = size * 0.17;
    const hipW = size * 0.3;

    const bodyGrad = ctx.createLinearGradient(0, topY, 0, botY);
    bodyGrad.addColorStop(0, shade(v.fur, 0.14));
    bodyGrad.addColorStop(0.6, v.fur);
    bodyGrad.addColorStop(1, v.furDark);
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(-neckW, topY);
    ctx.bezierCurveTo(
      -neckW - size * 0.13, topY + size * 0.12,
      -hipW, botY - size * 0.2,
      -hipW * 0.92, botY - size * 0.02,
    );
    ctx.quadraticCurveTo(0, botY + size * 0.04, hipW * 0.92, botY - size * 0.02);
    ctx.bezierCurveTo(
      hipW, botY - size * 0.2,
      neckW + size * 0.13, topY + size * 0.12,
      neckW, topY,
    );
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = lineW;
    ctx.strokeStyle = v.outline;
    ctx.stroke();

    // 胸口浅色
    ctx.fillStyle = v.kind === 'dog' ? v.cream : mixHex(v.fur, '#ffffff', 0.16);
    ctx.beginPath();
    ctx.ellipse(0, topY + size * 0.28, neckW * 0.9, size * 0.18, 0, 0, Math.PI * 2);
    ctx.fill();

    // 前爪
    const pawY = botY - size * 0.06;
    ctx.fillStyle = v.kind === 'dog' ? v.tan : v.fur;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(s * size * 0.12, pawY, size * 0.085, size * 0.07, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = Math.max(1.4, size * 0.014);
      ctx.strokeStyle = v.outline;
      ctx.stroke();
    }

    // 头
    const headR = size * 0.24;
    const headCy = -size * 0.66;
    this.drawSitEars(v, size, headCy, headR);
    const headGrad = ctx.createRadialGradient(
      -headR * 0.3, headCy - headR * 0.35, headR * 0.1,
      0, headCy, headR * 1.12,
    );
    headGrad.addColorStop(0, shade(v.fur, 0.18));
    headGrad.addColorStop(0.65, v.fur);
    headGrad.addColorStop(1, v.furDark);
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.arc(0, headCy, headR, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = lineW;
    ctx.strokeStyle = v.outline;
    ctx.stroke();

    if (v.kind === 'dog') {
      ctx.fillStyle = v.tan;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(s * headR * 0.52, headCy - headR * 0.28, headR * 0.16, headR * 0.12, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = v.cream;
      ctx.beginPath();
      ctx.ellipse(0, headCy + headR * 0.52, headR * 0.4, headR * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 腮红
    ctx.fillStyle = v.blush;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(s * headR * 0.66, headCy + headR * 0.24, headR * 0.13, headR * 0.085, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 大眼
    this.drawSitEyes(v, size, headCy, headR);

    // 鼻子
    ctx.fillStyle = v.nose;
    ctx.beginPath();
    if (v.kind === 'dog') {
      ctx.ellipse(0, headCy + headR * 0.36, headR * 0.14, headR * 0.11, 0, 0, Math.PI * 2);
    } else {
      const ny = headCy + headR * 0.38;
      ctx.moveTo(0, ny + headR * 0.09);
      ctx.lineTo(-headR * 0.11, ny - headR * 0.05);
      ctx.lineTo(headR * 0.11, ny - headR * 0.05);
      ctx.closePath();
    }
    ctx.fill();

    ctx.restore();
  }

  private drawSitEars(
    v: CharVisual,
    size: number,
    headCy: number,
    headR: number,
  ): void {
    const ctx = this.ctx;
    if (v.kind === 'dog') {
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.translate(s * headR * 0.86, headCy - headR * 0.04);
        ctx.rotate(s * 0.08);
        ctx.fillStyle = v.ear;
        ctx.beginPath();
        ctx.ellipse(0, headR * 0.66, headR * 0.33, headR * 0.8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = Math.max(1.5, size * 0.016);
        ctx.strokeStyle = v.outline;
        ctx.stroke();
        ctx.restore();
      }
    } else {
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.translate(s * headR * 0.6, headCy - headR * 0.6);
        ctx.rotate(s * 0.1);
        ctx.fillStyle = v.ear;
        ctx.beginPath();
        ctx.moveTo(-headR * 0.27, headR * 0.18);
        ctx.lineTo(0, -headR * 0.5);
        ctx.lineTo(headR * 0.27, headR * 0.18);
        ctx.closePath();
        ctx.fill();
        ctx.lineWidth = Math.max(1.5, size * 0.016);
        ctx.strokeStyle = v.outline;
        ctx.stroke();
        ctx.fillStyle = v.earInner;
        ctx.beginPath();
        ctx.moveTo(-headR * 0.14, headR * 0.1);
        ctx.lineTo(0, -headR * 0.28);
        ctx.lineTo(headR * 0.14, headR * 0.1);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private drawSitEyes(
    v: CharVisual,
    size: number,
    headCy: number,
    headR: number,
  ): void {
    const ctx = this.ctx;
    const eyeDx = headR * 0.42;
    const eyeY = headCy + headR * 0.02;
    const outerR = headR * 0.22;
    for (const s of [-1, 1]) {
      const x = s * eyeDx;
      ctx.fillStyle = '#fbfaf6';
      ctx.beginPath();
      ctx.ellipse(x, eyeY, outerR, outerR * 1.05, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = Math.max(1.2, size * 0.012);
      ctx.strokeStyle = v.outline;
      ctx.stroke();
      const irisR = outerR * 0.72;
      const g = ctx.createRadialGradient(x, eyeY, irisR * 0.1, x, eyeY, irisR);
      g.addColorStop(0, v.eyeTop);
      g.addColorStop(1, v.eyeBottom);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, eyeY, irisR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = v.pupil;
      ctx.beginPath();
      ctx.arc(x, eyeY, irisR * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.arc(x - irisR * 0.3, eyeY - irisR * 0.35, irisR * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x + irisR * 0.25, eyeY + irisR * 0.3, irisR * 0.12, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
