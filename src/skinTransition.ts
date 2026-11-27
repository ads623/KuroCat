import type { CatSkinConfig } from './catSkins';

/**
 * 皮肤切换对峙过渡动画（独立 overlay，不侵入 2D/3D 引擎核心）。
 * 猫→猫：两猫弓背炸毛互哈，旧猫被驱逐；猫→布丁：布丁低头汪汪吓走猫；
 * 布丁→猫：目标猫（老吴）发威吓跑布丁。每次切换都播，点击可跳过。
 */

interface CharVisual {
  kind: 'cat' | 'dog';
  fur: string;
  dark: string;
  ear: string;
  tan: string;
  cream: string;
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
const TOTAL = 2.85;
const ENTER_END = 0.55;
const CONFRONT_END = 1.28;
const FLEE_END = 2.02;
const SWITCH_AT = 1.92;
const FADE_AT = 2.6;

function toVisual(s: CatSkinConfig): CharVisual {
  const isDog = s.id === 'lumodog';
  return {
    kind: isDog ? 'dog' : 'cat',
    fur: s.furColor,
    dark: s.furSecondaryColor || s.outlineColor || s.furColor,
    ear: s.earOuterColor || s.furColor,
    tan: s.armColor || s.furColor,
    cream: s.bellyBibColor || '#f0e2cf',
  };
}

function clamp01(x: number): number {
  return Math.max(0, Math.min(1, x));
}
function smooth(x: number): number {
  return x * x * (3 - 2 * x);
}
function seg(lt: number, t0: number, t1: number): number {
  return clamp01((lt - t0) / (t1 - t0));
}
// 确定性伪随机（避免逐帧闪烁）
function phash(n: number): number {
  return fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);
}
function fract(x: number): number {
  return x - Math.floor(x);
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
    const w = Math.max(1, Math.round(window.innerWidth * dpr));
    const h = Math.max(1, Math.round(window.innerHeight * dpr));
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

  /** 仅准备数据不启动循环（配合 renderFrameAt 渲染静态帧，测试用）。 */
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

    const size = 132 * o.stage.scale;

    // 缓动进度
    const enter = smooth(seg(lt, 0, ENTER_END));
    const confront = smooth(seg(lt, ENTER_END, CONFRONT_END));
    const flee = smooth(seg(lt, CONFRONT_END, FLEE_END));
    const settle = smooth(seg(lt, FLEE_END, FLEE_END + 0.5));

    // 新角色 x：从右侧滑入 → 中心偏右对峙（与旧角色留缝）→ 入座中心
    const newX =
      o.stage.centerX +
      (1 - enter) * (window.innerWidth * 0.55 - size * 0.5) +
      size * 0.5 -
      settle * size * 0.5;

    // 旧角色 x：对峙偏左分开 → 向左逃跑出屏
    const oldX =
      o.stage.centerX -
      confront * size * 0.55 -
      flee * (window.innerWidth * 0.75 - size * 0.55);

    // 末段整体淡出
    const globalFade = lt > FADE_AT ? 1 - seg(lt, FADE_AT, TOTAL) : 1;

    // 新角色姿态：猫→狗时狗吠叫，其余弓背；settle 过半后坐下
    const newIsDog = toVisual(o.to).kind === 'dog';
    const newPose: Pose = settle > 0.5 ? 'sit' : newIsDog ? 'bark' : 'arch';
    // 旧角色：入场接近后炸毛，逃跑保持炸毛
    const oldPose: Pose = enter > 0.4 ? 'arch' : 'sit';

    // 先画旧角色（逃跑），再画新角色
    const oldAlpha = (1 - flee) * globalFade;
    if (oldAlpha > 0.01) {
      ctx.globalAlpha = oldAlpha;
      this.drawChar(toVisual(o.from), oldX, o.stage.groundY, size, oldPose, lt, flee < 0.05 && toVisual(o.from).kind === 'cat');
    }
    ctx.globalAlpha = globalFade;
    this.drawChar(toVisual(o.to), newX, o.stage.groundY, size, newPose, lt, true);
    ctx.globalAlpha = 1;
    ctx.restore();
  };

  private drawChar(
    v: CharVisual,
    cx: number,
    gy: number,
    size: number,
    pose: Pose,
    lt: number,
    showBubble: boolean,
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, gy);

    // 对峙时的快速抖动
    let shakeX = 0;
    let shakeY = 0;
    if (pose === 'arch' || pose === 'bark') {
      shakeX = (phash(Math.floor(lt * 16)) - 0.5) * size * 0.03;
      shakeY = (phash(Math.floor(lt * 16) + 9) - 0.5) * size * 0.03;
    }
    ctx.translate(shakeX, shakeY);

    const bodyRx = size * 0.42;
    const bodyRy = pose === 'arch' ? size * 0.5 : size * 0.46;
    const bodyCy = size * 0.06;
    const headR = size * 0.38;
    const headCy = -size * 0.3;

    // 炸毛尖线（弓背/吠叫）：背部更长、略带弯曲，柔和不生硬
    if (pose === 'arch' || pose === 'bark') {
      ctx.strokeStyle = v.dark;
      ctx.lineWidth = Math.max(1.2, size * 0.016);
      ctx.lineCap = 'round';
      const count = 16;
      const rr = size * 0.5;
      const cy = bodyCy * 0.4;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 - Math.PI / 2;
        const backness = clamp01(-Math.sin(a));
        const len = 1.12 + 0.28 * phash(i + Math.floor(lt * 8)) + 0.18 * backness;
        const sx = Math.cos(a) * rr;
        const sy = Math.sin(a) * rr + cy;
        const ex = Math.cos(a) * rr * len;
        const ey = Math.sin(a) * rr * len + cy;
        const bend = (phash(i) - 0.5) * size * 0.06;
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo((sx + ex) / 2 + bend, (sy + ey) / 2, ex, ey);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // 尾巴
    this.drawTail(v, size, pose, lt);

    // 身体
    ctx.fillStyle = v.fur;
    ctx.beginPath();
    ctx.ellipse(0, bodyCy, bodyRx, bodyRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // 狗胸口米白
    if (v.kind === 'dog') {
      ctx.fillStyle = v.cream;
      ctx.beginPath();
      ctx.ellipse(0, bodyCy + size * 0.12, bodyRx * 0.5, bodyRy * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 头部（吠叫时低头前伸）
    ctx.save();
    if (pose === 'bark') {
      ctx.translate(headR * 0.35, headCy + headR * 0.5);
      ctx.rotate(0.5);
      ctx.translate(-headR * 0.35, -(headCy + headR * 0.5));
    }
    ctx.fillStyle = v.fur;
    ctx.beginPath();
    ctx.arc(0, headCy, headR, 0, Math.PI * 2);
    ctx.fill();

    // 耳朵
    this.drawEars(v, headR, headCy, pose, lt);

    // 狗棕眉 + 棕脸
    if (v.kind === 'dog') {
      ctx.fillStyle = v.tan;
      ctx.beginPath();
      ctx.ellipse(-headR * 0.55, headCy - headR * 0.28, headR * 0.16, headR * 0.13, 0, 0, Math.PI * 2);
      ctx.ellipse(headR * 0.55, headCy - headR * 0.28, headR * 0.16, headR * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
      // 米白口鼻
      ctx.fillStyle = v.cream;
      ctx.beginPath();
      ctx.ellipse(0, headCy + headR * 0.52, headR * 0.42, headR * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 眼睛
    const eyeR = headR * 0.16;
    const eyeY = headCy - headR * 0.08;
    const eyeDx = headR * 0.42;
    ctx.fillStyle = '#100c08';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(s * eyeDx, eyeY, eyeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(s * eyeDx + eyeR * 0.3, eyeY - eyeR * 0.35, eyeR * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#100c08';
    }

    // 鼻子
    ctx.fillStyle = v.kind === 'dog' ? '#1a1410' : v.dark;
    ctx.beginPath();
    if (v.kind === 'dog') {
      ctx.ellipse(0, headCy + headR * 0.36, headR * 0.16, headR * 0.13, 0, 0, Math.PI * 2);
    } else {
      ctx.moveTo(0, headCy + headR * 0.42);
      ctx.lineTo(-headR * 0.12, headCy + headR * 0.28);
      ctx.lineTo(headR * 0.12, headCy + headR * 0.28);
      ctx.closePath();
    }
    ctx.fill();

    // 吠叫张嘴 + 汪字
    if (pose === 'bark') {
      ctx.fillStyle = '#5a2230';
      ctx.beginPath();
      ctx.ellipse(headR * 0.5, headCy + headR * 0.72, headR * 0.22, headR * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff9bb3';
      ctx.beginPath();
      ctx.ellipse(headR * 0.5, headCy + headR * 0.78, headR * 0.14, headR * 0.08, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 对峙气泡（哈 / 汪）：仅对峙阶段显示，逃跑时不显示
    if (showBubble && (pose === 'arch' || pose === 'bark')) {
      const label = pose === 'bark' ? '汪!' : '哈!';
      ctx.font = `bold ${Math.round(size * 0.2)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = pose === 'bark' ? '#c04438' : '#d85545';
      const pulse = 1 + 0.08 * Math.sin(lt * 14);
      ctx.save();
      ctx.translate(0, headCy - headR * 0.95);
      ctx.scale(pulse, pulse);
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawEars(
    v: CharVisual,
    headR: number,
    headCy: number,
    pose: Pose,
    lt: number,
  ): void {
    const ctx = this.ctx;
    ctx.fillStyle = v.ear;
    const back = pose === 'arch' || pose === 'bark';
    if (v.kind === 'dog') {
      // 垂耳：头两侧下垂的长椭圆
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.translate(s * headR * 0.85, headCy + headR * 0.1);
        ctx.rotate(s * (back ? 0.25 : 0.12));
        ctx.beginPath();
        ctx.ellipse(0, headR * 0.5, headR * 0.26, headR * 0.62, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else {
      // 猫尖耳（对峙时后压）
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.translate(s * headR * 0.62, headCy - headR * 0.7);
        ctx.rotate(s * (back ? 0.5 : 0.12));
        ctx.beginPath();
        ctx.moveTo(-headR * 0.28, headR * 0.18);
        ctx.lineTo(0, -headR * 0.5);
        ctx.lineTo(headR * 0.28, headR * 0.18);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  private drawTail(v: CharVisual, size: number, pose: Pose, lt: number): void {
    const ctx = this.ctx;
    ctx.strokeStyle = v.dark;
    ctx.lineCap = 'round';
    if (v.kind === 'dog') {
      // 小毛球尾
      ctx.fillStyle = v.dark;
      ctx.beginPath();
      ctx.arc(size * 0.42, -size * 0.02, size * 0.14, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // 细长弯尾
      ctx.lineWidth = size * 0.08;
      ctx.beginPath();
      ctx.moveTo(size * 0.36, size * 0.05);
      ctx.quadraticCurveTo(size * 0.72, -size * 0.1 + Math.sin(lt * 6) * size * 0.04, size * 0.7, -size * 0.34);
      ctx.stroke();
    }
  }
}

type Pose = 'sit' | 'arch' | 'bark';
