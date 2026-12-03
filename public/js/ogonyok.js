// Огонёк — живой огонёк в фонаре. Растёт вместе с уровнем читателя, засыпает, если долго не читать,
// и носит наряды. Рисуется SVG из постоянного шаблона: в разметку попадают только числа и цвета
// из таблиц ниже, имя (данные пользователя) ставится отдельно через setAttribute.

/** Стадии роста: с какого уровня */
export const STAGES = [
  { id: 'spark', level: 1 },
  { id: 'candle', level: 5 },
  { id: 'lantern', level: 10 },
  { id: 'beacon', level: 20 },
  { id: 'star', level: 35 },
  { id: 'luminary', level: 60 },
];

/** Номер стадии (1–6) по уровню */
export function stageOf(level) {
  let n = 1;
  STAGES.forEach((s, i) => { if (level >= s.level) n = i + 1; });
  return n;
}

/**
 * Настроение по дням чтения: читал сегодня — сияет, вчера или позавчера — спокоен, дольше — дремлет.
 * lastReadAgo — сколько дней назад было чтение (0 — сегодня, null — ещё ни разу).
 */
export function moodOf(lastReadAgo) {
  if (lastReadAgo === 0) return 'joy';
  if (lastReadAgo == null || lastReadAgo <= 2) return 'happy';
  return 'sleepy';
}

const STAGE_LOOK = {
  1: { fs: 0.72, ay: 178, lo: 0, dso: 0, ro: 0, orn: 0, co: 0, so: 0.9, go: 0.55, c: ['#FF8A3D', '#FFB84D', '#FFE9A8'] },
  2: { fs: 0.8, ay: 198, lo: 0, dso: 1, ro: 0, orn: 0, co: 0, so: 0.45, go: 0.65, c: ['#FF8A3D', '#FFBC4F', '#FFEDB0'] },
  3: { fs: 0.9, ay: 196, lo: 1, dso: 0, ro: 0, orn: 0, co: 0, so: 0.3, go: 0.75, c: ['#FF9440', '#FFC453', '#FFF0B8'] },
  4: { fs: 0.95, ay: 196, lo: 1, dso: 0, ro: 0.55, orn: 0, co: 0, so: 0.5, go: 0.85, c: ['#FFA347', '#FFCF5E', '#FFF4C8'] },
  5: { fs: 1, ay: 196, lo: 1, dso: 0, ro: 0.8, orn: 1, co: 0, so: 0.8, go: 0.95, c: ['#FFB54F', '#FFDC72', '#FFF8DC'] },
  6: { fs: 1.04, ay: 196, lo: 1, dso: 0, ro: 1, orn: 1, co: 1, so: 1, go: 1, c: ['#FFC25C', '#FFE68E', '#FFFDF0'] },
};
const MOODS = {
  happy: { eo: 1, eh: 0, ec: 0, bl: 0.55, sm: 1, om: 0, zz: 0, spo: 0.7, gm: 1, fo: 1 },
  joy: { eo: 0, eh: 1, ec: 0, bl: 0.85, sm: 1, om: 0, zz: 0, spo: 1, gm: 1.1, fo: 1 },
  sleepy: { eo: 0, eh: 0, ec: 1, bl: 0.3, sm: 0, om: 1, zz: 1, spo: 0, gm: 0.35, fo: 0.82 },
};
export const SKINS = {
  brass: { fc: '#7A4A22', cc: '#9C5E2B', ch: '#C98B4E', gf: '#FFF6E0', oc: '#E0A84E', sn: 0, bm: 0 },
  silver: { fc: '#5E6678', cc: '#8A93A6', ch: '#C9D0DC', gf: '#F2F6FF', oc: '#D6DBE6', sn: 0, bm: 0 },
  birch: { fc: '#8B6B4A', cc: '#EDE6D6', ch: '#FFFFFF', gf: '#FFF6E0', oc: '#7E9F7A', sn: 0, bm: 1 },
  crystal: { fc: '#6C7FB0', cc: '#A9BCE8', ch: '#E6EEFF', gf: '#E8F1FF', oc: '#B8D4FF', sn: 0, bm: 0 },
  snow: { fc: '#6F86A3', cc: '#DCE6F2', ch: '#FFFFFF', gf: '#F4F9FF', oc: '#FFFFFF', sn: 1, bm: 0 },
};
export const HATS = ['none', 'beanie', 'beret', 'wreath', 'crown', 'wizard'];
export const NECKS = ['none', 'scarf', 'stripes', 'bow'];

const op = (v) => (+v).toFixed(2);

function markup(o) {
  const s = STAGE_LOOK[o.stage] || STAGE_LOOK[3];
  const m = MOODS[o.mood] || MOODS.happy;
  const k = SKINS[o.skin] || SKINS.brass;
  const dim = o.mood === 'sleepy' ? 0.3 : 1;
  const hat = (id) => op(o.hat === id ? 1 : 0);
  const neck = (id) => op(o.neck === id ? 1 : 0);
  const [c1, c2, c3] = s.c;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 240" class="og fx-anim" role="img" style="overflow:visible">
<defs><radialGradient id="ogGlow${o.uid}" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#FFD27A" stop-opacity="0.8"/><stop offset="55%" stop-color="#FFB347" stop-opacity="0.28"/><stop offset="100%" stop-color="#FFB347" stop-opacity="0"/></radialGradient></defs>
<g opacity="${op(Math.min(1, s.go * m.gm))}"><circle class="og-g" cx="100" cy="146" r="100" fill="url(#ogGlow${o.uid})"/></g>
<g opacity="${op(s.ro * dim)}"><g class="og-r" fill="none" stroke="#FFD27A" stroke-width="4" stroke-linecap="round"><path d="M100 60V44M100 220V236M20 140H4M180 140H196M43 83L32 72M157 83L168 72M43 197L32 208M157 197L168 208"/></g></g>
<g opacity="${op(s.so * dim)}" fill="#FFE08A"><path d="M28 52Q29.2 58.8 36 60Q29.2 61.2 28 68Q26.8 61.2 20 60Q26.8 58.8 28 52Z"/><path d="M174 86Q175 91 180 92Q175 93 174 98Q173 93 168 92Q173 91 174 86Z"/><path d="M22 182Q23 187 28 188Q23 189 22 194Q21 189 16 188Q21 187 22 182Z"/><path d="M178 176Q179.2 182.8 186 184Q179.2 185.2 178 192Q176.8 185.2 170 184Q176.8 182.8 178 176Z"/></g>
<g opacity="${op(s.lo)}"><circle cx="100" cy="32" r="11" fill="none" stroke="${k.fc}" stroke-width="5"/><path d="M68 70L82 46L118 46L132 70Z" fill="${k.cc}"/><path d="M86 53H114" stroke="${k.ch}" stroke-width="3" stroke-linecap="round"/><path opacity="${op(k.bm)}" d="M76 62h6M97 57h8M113 64h5" stroke="#5A4A38" stroke-width="2" stroke-linecap="round"/><rect x="58" y="66" width="84" height="10" rx="5" fill="${k.fc}"/><rect x="52" y="74" width="96" height="132" rx="18" fill="${k.gf}" fill-opacity="0.38" stroke="${k.fc}" stroke-width="5"/><path d="M65 94V184" stroke="#FFFFFF" stroke-opacity="0.6" stroke-width="4" stroke-linecap="round"/><rect x="46" y="204" width="108" height="14" rx="7" fill="${k.fc}"/><path d="M62 219V226M138 219V226" stroke="${k.fc}" stroke-width="6" stroke-linecap="round"/></g>
<g opacity="${op(s.orn)}" fill="none" stroke="${k.oc}" stroke-width="2.5" stroke-linecap="round"><path d="M69 66C60 58 63 47 72 47"/><path d="M131 66C140 58 137 47 128 47"/><path d="M58 213C50 211 48 203 55 199"/><path d="M142 213C150 211 152 203 145 199"/><circle cx="100" cy="211" r="3" fill="${k.oc}" stroke="none"/></g>
<g opacity="${op(k.sn * s.lo)}" fill="#FFFFFF"><path d="M64 70C68 59 79 57 86 61C92 52 108 52 114 61C121 57 132 59 136 70Z"/><path d="M60 76l3 9 3-9ZM134 76l3 8 3-8ZM96 76l2.5 7 2.5-7Z"/><path d="M46 207C60 198 80 202 100 199C120 202 140 198 154 207Z"/></g>
<path opacity="${op(s.co)}" d="M100 0L103.4 7L111 8.1L105.5 13.4L106.8 21L100 17.4L93.2 21L94.5 13.4L89 8.1L96.6 7Z" fill="#FFD95A" stroke="#C98B2E" stroke-width="1.2"/>
<g opacity="${op(s.dso)}"><ellipse cx="100" cy="212" rx="40" ry="10" fill="#9C5E2B"/><ellipse cx="100" cy="208" rx="30" ry="6" fill="#C98B4E"/><path d="M140 210C151 210 154 219 146 222" fill="none" stroke="#9C5E2B" stroke-width="5" stroke-linecap="round"/></g>
<g transform="translate(100 ${s.ay}) scale(${s.fs})" opacity="${op(m.fo)}"><g class="og-f">
<path d="M0,-98C16,-76 40,-60 40,-30C40,-6 22,10 0,10C-22,10 -40,-6 -40,-30C-40,-60 -16,-76 0,-98Z" fill="${c1}"/>
<path d="M-27,-58C-35,-68 -33,-80 -24,-88C-25,-74 -17,-68 -15,-60Z" fill="${c1}"/>
<path d="M0,-76C12,-58 31,-46 31,-24C31,-5 17,8 0,8C-17,8 -31,-5 -31,-24C-31,-46 -12,-58 0,-76Z" fill="${c2}"/>
<path d="M0,-52C9,-40 22,-31 22,-16C22,-2 12,7 0,7C-12,7 -22,-2 -22,-16C-22,-31 -9,-40 0,-52Z" fill="${c3}"/>
<g opacity="${op(m.eo)}"><g class="og-b"><ellipse cx="-12" cy="-24" rx="5" ry="6.5" fill="#3A2210"/><ellipse cx="12" cy="-24" rx="5" ry="6.5" fill="#3A2210"/><circle cx="-10.3" cy="-26.4" r="1.9" fill="#FFFFFF"/><circle cx="13.7" cy="-26.4" r="1.9" fill="#FFFFFF"/></g></g>
<g opacity="${op(m.eh)}" fill="none" stroke="#3A2210" stroke-width="2.6" stroke-linecap="round"><path d="M-17,-23Q-12,-30 -7,-23"/><path d="M7,-23Q12,-30 17,-23"/></g>
<g opacity="${op(m.ec)}" fill="none" stroke="#3A2210" stroke-width="2.4" stroke-linecap="round"><path d="M-17,-25Q-12,-20 -7,-25"/><path d="M7,-25Q12,-20 17,-25"/></g>
<g opacity="${op(m.bl)}" fill="#FF7E6B"><ellipse cx="-21" cy="-13" rx="6" ry="3.6"/><ellipse cx="21" cy="-13" rx="6" ry="3.6"/></g>
<path opacity="${op(m.sm)}" d="M-6,-15Q0,-8 6,-15" fill="none" stroke="#3A2210" stroke-width="2.4" stroke-linecap="round"/>
<ellipse opacity="${op(m.om)}" cx="0" cy="-12" rx="2.6" ry="2.2" fill="#3A2210"/>
<g opacity="${op(o.glasses ? 1 : 0)}" fill="#FFFFFF" fill-opacity="0.18" stroke="#3A2210" stroke-width="2.2"><circle cx="-12" cy="-24" r="9"/><circle cx="12" cy="-24" r="9"/><path d="M-3.5 -26Q0 -29 3.5 -26" fill="none"/></g>
<g opacity="${neck('scarf')}"><path d="M-37,-4C-20,4 20,4 37,-4L37,7C20,15 -20,15 -37,7Z" fill="#D9566A"/><path d="M-26,-1v9M-13,2v9M0,3v9M13,2v9M26,-1v9" stroke="#B8455A" stroke-width="1.6"/><path d="M12,9L23,32L13,34L6,12Z" fill="#D9566A"/><path d="M15,34l-1,5M19,33l0,5M22,32l1,4" stroke="#B8455A" stroke-width="1.6" stroke-linecap="round"/></g>
<g opacity="${neck('stripes')}"><path d="M-37,-4C-20,4 20,4 37,-4L37,7C20,15 -20,15 -37,7Z" fill="#7E9F7A"/><path d="M-30,-2v10M-18,1v11M-6,2v11M6,2v11M18,1v11M30,-2v10" stroke="#FFF4D6" stroke-width="3"/><path d="M12,9L23,32L13,34L6,12Z" fill="#7E9F7A"/><path d="M10,16l9,-3M13,23l8,-3" stroke="#FFF4D6" stroke-width="2.6"/></g>
<g opacity="${neck('bow')}" fill="#8C5A9E"><path d="M-15,-1L-2,5L-15,11Z"/><path d="M15,-1L2,5L15,11Z"/><circle cx="0" cy="5" r="3.4" fill="#6E4380"/></g>
<g opacity="${hat('beanie')}"><path d="M-18,-74C-18,-93 -9,-103 0,-103C9,-103 18,-93 18,-74Z" fill="#D9566A"/><path d="M-8,-78V-96M0,-78V-100M8,-78V-96" stroke="#B8455A" stroke-width="1.6" stroke-linecap="round"/><rect x="-20" y="-80" width="40" height="10" rx="5" fill="#F2E6D8"/><circle cx="0" cy="-106" r="7" fill="#F2E6D8"/></g>
<g opacity="${hat('beret')}"><ellipse cx="4" cy="-86" rx="22" ry="8" fill="#3F4A7A" transform="rotate(-12 4 -86)"/><circle cx="7" cy="-95" r="3.2" fill="#2E3760"/></g>
<g opacity="${hat('wreath')}"><path d="M-28,-52C-18,-66 18,-66 28,-52" fill="none" stroke="#7E9F7A" stroke-width="3" stroke-linecap="round"/><circle cx="-24" cy="-56" r="4.2" fill="#FF8FB1"/><circle cx="-13" cy="-62" r="4.2" fill="#FFFFFF"/><circle cx="0" cy="-65" r="4.6" fill="#FFD95A"/><circle cx="13" cy="-62" r="4.2" fill="#FF8FB1"/><circle cx="24" cy="-56" r="4.2" fill="#FFFFFF"/></g>
<g opacity="${hat('crown')}"><path d="M-15,-78L-15,-96L-7,-88L0,-104L7,-88L15,-96L15,-78Z" fill="#FFD95A" stroke="#C98B2E" stroke-width="1.6" stroke-linejoin="round"/><circle cx="0" cy="-84" r="2.8" fill="#D9566A"/><circle cx="-9" cy="-83" r="2" fill="#5E7FA6"/><circle cx="9" cy="-83" r="2" fill="#5E7FA6"/></g>
<g opacity="${hat('wizard')}"><path d="M-18,-76L2,-122L18,-76Z" fill="#3F4A7A"/><ellipse cx="0" cy="-76" rx="24" ry="5.5" fill="#33406B"/><path d="M-4,-98l1.4,3 3.2,.4 -2.3,2.2 .6,3.2 -2.9,-1.5 -2.9,1.5 .6,-3.2 -2.3,-2.2 3.2,-.4Z" fill="#FFD95A"/><circle cx="7" cy="-88" r="1.8" fill="#FFD95A"/><circle cx="-7" cy="-84" r="1.4" fill="#FFF4D6"/></g>
</g></g>
<g opacity="${op(m.spo)}" fill="#FFD27A"><circle class="og-s" cx="78" cy="118" r="2.6"/><circle class="og-s og-s2" cx="124" cy="110" r="2.2"/><circle class="og-s og-s3" cx="102" cy="96" r="2"/></g>
<g opacity="${op(m.zz)}" fill="#8C7BB5" font-family="Georgia, serif" font-weight="700"><text x="146" y="70" font-size="20">z</text><text x="160" y="52" font-size="15">z</text><text x="171" y="38" font-size="11">z</text></g>
</svg>`;
}

let parser = null;
let uid = 0;
/**
 * Огонёк как SVG-элемент. stage 1–6, mood happy|joy|sleepy, hat/neck — из HATS/NECKS, skin — ключ SKINS.
 * size — ширина в пикселях (высота ×1,2). label — подпись для экранного диктора (например, имя Огонька).
 */
export function ogonyok({ stage = 3, mood = 'happy', hat = 'none', neck = 'none', glasses = false, skin = 'brass', size = 120, label = '' } = {}) {
  parser ||= new DOMParser();
  const o = {
    stage: Math.min(6, Math.max(1, stage | 0 || 3)), mood: MOODS[mood] ? mood : 'happy',
    uid: ++uid, hat: HATS.includes(hat) ? hat : 'none', neck: NECKS.includes(neck) ? neck : 'none', glasses: !!glasses, skin: SKINS[skin] ? skin : 'brass',
  };
  const svg = document.importNode(parser.parseFromString(markup(o), 'image/svg+xml').documentElement, true);
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(Math.round(size * 1.2)));
  if (label) svg.setAttribute('aria-label', label); else svg.setAttribute('aria-hidden', 'true');
  return svg;
}
