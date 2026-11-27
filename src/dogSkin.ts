import type { CatSkinConfig } from './catSkins';

// 黑棕长毛小型犬定制皮肤（卡通插画风）：
// 黑灰身体 + 深色描边 + 黑色垂耳 + 棕褐眉斑脸颊 + 米白口鼻胡子 + 暖棕前爪 + 黑色圆眼 + 黑色圆鼻
export const dogSkin: CatSkinConfig = {
  id: 'lumodog',
  name: 'Lumo狗',
  emoji: '🐶',
  builtin: true,

  // 主体黑灰毛（头顶略浅、身体略深，配合引擎径向渐变）
  furColor: '#484441',
  furSecondaryColor: '#221e1c',

  // 深色描边（参考图有清晰轮廓线，在浅色块边缘尤其明显）
  outlineColor: '#1b1410',

  // 暖棕前腿/爪
  armColor: '#c08a5a',
  pawColor: '#c08a5a',

  // 黑色垂耳
  earOuterColor: '#2a2623',
  earInnerColor: '#3a322d',
  earShape: 'floppy',
  earScale: 1.32,
  earSpacing: 1.12,
  // 3D 轮廓参数（2D 走 PNG 不吃这些）：圆脑袋 + 外扩垂耳，避免头身融合成海豹
  headWidth: 1.15,
  bodyChubbiness: 1.0,

  // 黑色圆鼻
  noseColor: '#1a1410',
  noseShape: 'round',
  noseScale: 1.18,
  noseOffsetY: 0.22,

  // 黑色大圆眼（黑亮，靠白色高光提神）
  eyeColorTop: '#241a14',
  eyeColorBottom: '#120c09',
  pupilColor: '#0a0705',
  eyeCatchlight: true,
  eyeScale: 1.0,
  eyeAspect: 0.96,
  pupilShape: 'round',
  pupilScale: 1.3,

  // 柔和小嘴，去掉猫胡须
  mouthColor: '#5a4030',
  mouthShape: 'smile',
  mouthScale: 0.95,
  mouthOffsetY: 0.42,
  whiskerLength: 0,

  // 蓬松深色尾巴
  tailColor: '#2a2623',
  tailTipColor: '#2a2623',
  tailFluffy: true,

  // 色块（head：x*52, y*36；body：x*65, y*65；原点为各自中心）
  spots: [
    // —— 胸口米白（窄长，与口鼻胡子连贯）——
    { part: 'body', x: 0, y: 0.28, rx: 24, ry: 40, color: '#efe1cd', opacity: 0.96 },

    // —— 头部：眉斑（棕色底层 + 米白点缀）——
    { part: 'head', x: -0.42, y: -0.5, rx: 9, ry: 7, color: '#c08a5a', opacity: 0.95 },
    { part: 'head', x: 0.42, y: -0.5, rx: 9, ry: 7, color: '#c08a5a', opacity: 0.95 },
    { part: 'head', x: -0.4, y: -0.4, rx: 5, ry: 4, color: '#e8d3b8', opacity: 0.9 },
    { part: 'head', x: 0.4, y: -0.4, rx: 5, ry: 4, color: '#e8d3b8', opacity: 0.9 },

    // —— 棕色脸颊（米白胡子两侧）——
    { part: 'head', x: -0.56, y: 0.34, rx: 11, ry: 10, color: '#bd8657', opacity: 0.92 },
    { part: 'head', x: 0.56, y: 0.34, rx: 11, ry: 10, color: '#bd8657', opacity: 0.92 },

    // —— 米白色口鼻大胡子（中央下方）——
    { part: 'head', x: 0, y: 0.58, rx: 22, ry: 17, color: '#f0e2cf', opacity: 0.98 },
  ],
};
