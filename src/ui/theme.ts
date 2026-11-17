/** Visual tokens. Placeholder look until the approved art is sliced in (docs/ART_STYLE.md). */
export const FONT = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif';

/** Lacquered toy-wood colors, index = piece color. */
export const BLOCK_COLORS = ['#E5584F', '#F28C38', '#F4C542', '#6CBF5B', '#3F9FE0', '#9C6ADE'];

export const C = {
  bgTop: '#F7ECDA',
  bgBottom: '#E6CFAB',
  ink: '#4A2E1C',
  inkSoft: '#8A6A50',
  cream: '#FFF6E8',
  frameLight: '#A8764D',
  frameDark: '#6B4126',
  well: '#4C301D',
  cellWell: '#5C3B24',
  cellShadow: '#3F2716',
  gold: '#F6C34A',
  dim: 'rgba(43,26,14,0.58)',
};

export function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(amount >= 0 ? v + (255 - v) * amount : v * (1 + amount))));
  const r = ch(n >> 16), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `rgb(${r},${g},${b})`;
}

export const PRAISE = ['', '', '漂亮!', '太棒了!', '完美!', '无敌了!'];
