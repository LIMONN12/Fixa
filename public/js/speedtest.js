// Тест скорости чтения: обычный текст против текста с выделением Fixa
import { h, icon, haptic, toast } from './ui.js';
import { t, nf, lang } from './i18n.js';
import { bionicFragment, countWords } from './bionic.js';
import { settings, setSetting } from './settings.js';
import { recordTest } from './stats.js';
import { syncThemeColor } from './look.js';
import { testCard, prepare, shareFile } from './share.js';
import { confetti } from './celebrate.js';

// Оригинальные тексты примерно одинаковой сложности (~140 слов) и вопросы к ним
const PASSAGES = {
  ru: [
    {
      text: 'Маяки веками помогали морякам находить путь в темноте. Первые из них были просто кострами на высоких скалах. Позже над огнём стали строить каменные башни, чтобы свет было видно издалека. Настоящий прорыв случился в начале девятнадцатого века, когда французский инженер Огюстен Френель придумал особую линзу из множества стеклянных колец. Такая линза собирала свет в узкий луч, и его стало видно за десятки километров.\n\nУ каждого маяка был свой ритм вспышек, поэтому капитан мог понять, какой именно берег перед ним. Смотрители жили прямо в башнях: следили за огнём, чистили стёкла и записывали погоду в журнал. Сегодня большинство маяков работают автоматически, а спутниковая навигация подсказывает путь точнее любого огня. Но многие старые башни сохранили как музеи, и туристы поднимаются по винтовым лестницам, чтобы посмотреть на море глазами смотрителей.',
      qs: [
        { q: 'Что придумал Огюстен Френель?', a: ['Особую линзу из стеклянных колец', 'Первый электрический фонарь', 'Морской компас'], ok: 0 },
        { q: 'Как капитан узнавал, какой маяк перед ним?', a: ['По цвету башни', 'По ритму вспышек', 'По звуку сирены'], ok: 1 },
      ],
    },
    {
      text: 'Пчёлы умеют рассказывать друг другу, где искать цветы. Учёные долго не понимали, как это происходит, пока не заметили странный танец. Вернувшись в улей, пчела-разведчица бегает по сотам восьмёркой и покачивает брюшком. Направление танца показывает, куда лететь относительно солнца, а его длительность — насколько далеко находятся цветы. Чем дольше танец, тем дальше цель.\n\nДругие пчёлы следуют за танцующей, запоминают сигнал и отправляются в путь. Так за одно утро весь улей может узнать о поле клевера в паре километров от дома. Нектар пчёлы превращают в мёд: они испаряют лишнюю воду, взмахивая крыльями, и запечатывают ячейки воском. Чтобы получить одну ложку мёда, нескольким пчёлам приходится трудиться почти всю жизнь. Поэтому пасечники говорят, что в каждой банке мёда спрятаны тысячи полётов.',
      qs: [
        { q: 'Что показывает длительность танца?', a: ['Сколько в поле цветов', 'Насколько далеко цветы', 'Какая будет погода'], ok: 1 },
        { q: 'Как пчёлы превращают нектар в мёд?', a: ['Смешивают его с пыльцой', 'Испаряют воду взмахами крыльев', 'Хранят его в земле'], ok: 1 },
      ],
    },
  ],
  uk: [
    {
      text: 'Маяки століттями допомагали морякам знаходити шлях у темряві. Перші з них були просто вогнищами на високих скелях. Згодом над вогнем почали будувати камʼяні вежі, щоб світло було видно здалеку. Справжній прорив стався на початку девʼятнадцятого століття, коли французький інженер Огюстен Френель винайшов особливу лінзу з безлічі скляних кілець. Така лінза збирала світло у вузький промінь, і його стало видно за десятки кілометрів.\n\nКожен маяк мав власний ритм спалахів, тож капітан міг зрозуміти, який саме берег перед ним. Доглядачі жили просто у вежах: стежили за вогнем, чистили скло й записували погоду в журнал. Сьогодні більшість маяків працюють автоматично, а супутникова навігація підказує шлях точніше за будь-який вогонь. Але чимало старих веж зберегли як музеї, і туристи піднімаються гвинтовими сходами, щоб подивитися на море очима доглядачів.',
      qs: [
        { q: 'Що винайшов Огюстен Френель?', a: ['Особливу лінзу зі скляних кілець', 'Перший електричний ліхтар', 'Морський компас'], ok: 0 },
        { q: 'Як капітан дізнавався, який маяк перед ним?', a: ['За кольором вежі', 'За ритмом спалахів', 'За звуком сирени'], ok: 1 },
      ],
    },
    {
      text: 'Бджоли вміють розповідати одна одній, де шукати квіти. Науковці довго не розуміли, як це відбувається, доки не помітили дивний танок. Повернувшись до вулика, бджола-розвідниця бігає по стільниках вісімкою і похитує черевцем. Напрямок танку показує, куди летіти відносно сонця, а його тривалість — наскільки далеко квіти. Що довший танок, то далі ціль.\n\nІнші бджоли рухаються за танцівницею, запамʼятовують сигнал і вирушають у дорогу. Так за один ранок увесь вулик може дізнатися про поле конюшини за кілька кілометрів від дому. Нектар бджоли перетворюють на мед: вони випаровують зайву воду, змахуючи крилами, і запечатують комірки воском. Щоб отримати одну ложку меду, кільком бджолам доводиться працювати майже все життя. Тому пасічники кажуть, що в кожній банці меду сховані тисячі польотів.',
      qs: [
        { q: 'Що показує тривалість танку?', a: ['Скільки в полі квітів', 'Наскільки далеко квіти', 'Якою буде погода'], ok: 1 },
        { q: 'Як бджоли перетворюють нектар на мед?', a: ['Змішують його з пилком', 'Випаровують воду змахами крил', 'Зберігають його в землі'], ok: 1 },
      ],
    },
  ],
  en: [
    {
      text: 'For centuries, lighthouses helped sailors find their way in the dark. The first ones were simply bonfires on high cliffs. Later, people built stone towers above the flames so the light could be seen from far away. The real breakthrough came in the early nineteenth century, when the French engineer Augustin Fresnel invented a special lens made of many glass rings. The lens gathered light into a narrow beam that could be seen tens of kilometres away.\n\nEvery lighthouse had its own rhythm of flashes, so a captain could tell exactly which coast lay ahead. Keepers lived inside the towers: they tended the flame, cleaned the glass and wrote the weather in a logbook. Today most lighthouses run automatically, and satellite navigation shows the way better than any flame. Yet many old towers are kept as museums, and visitors climb the spiral stairs to see the sea through a keeper’s eyes.',
      qs: [
        { q: 'What did Augustin Fresnel invent?', a: ['A special lens made of glass rings', 'The first electric lamp', 'A ship’s compass'], ok: 0 },
        { q: 'How could a captain tell which lighthouse it was?', a: ['By the colour of the tower', 'By the rhythm of the flashes', 'By the sound of a siren'], ok: 1 },
      ],
    },
    {
      text: 'Bees can tell each other where to find flowers. For a long time scientists could not work out how they do it, until they noticed a strange dance. Back in the hive, a scout bee runs across the comb in a figure eight, waggling its body. The direction of the dance shows where to fly relative to the sun, and its length shows how far away the flowers are. The longer the dance, the farther the goal.\n\nOther bees follow the dancer, memorise the signal and set off. In a single morning the whole hive can learn about a field of clover a couple of kilometres away. Bees turn nectar into honey: they evaporate the extra water by fanning their wings, then seal the cells with wax. Making a single spoonful of honey takes several bees almost their whole lives. That is why beekeepers say every jar of honey holds thousands of flights.',
      qs: [
        { q: 'What does the length of the dance show?', a: ['How many flowers there are', 'How far away the flowers are', 'What the weather will be'], ok: 1 },
        { q: 'How do bees turn nectar into honey?', a: ['They mix it with pollen', 'They evaporate water by fanning their wings', 'They store it underground'], ok: 1 },
      ],
    },
  ],
};

export function openSpeedTest(ctx) {
  const set = PASSAGES[lang] || PASSAGES.en;
  // Случайный порядок режимов и текстов — чтобы «разогрев» не давал преимущества одному режиму
  const modes = Math.random() < 0.5 ? ['normal', 'fixa'] : ['fixa', 'normal'];
  const texts = Math.random() < 0.5 ? [set[0], set[1]] : [set[1], set[0]];
  const results = {};
  let correct = 0, asked = 0;

  const stage = h('div', { class: 'st-stage' });
  const closeBtn = h('button', { class: 'icon-btn round', 'aria-label': t('stClose'), onClick: close }, icon('close'));
  const el = h('div', { class: 'speedtest', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('speedTest') },
    h('div', { class: 'st-top' }, closeBtn, h('span', { class: 'st-step' })), stage);
  document.body.append(el);
  requestAnimationFrame(() => { el.classList.add('open'); syncThemeColor(); });
  const stepEl = el.querySelector('.st-step');

  function close() {
    document.removeEventListener('keydown', onKey);
    removeEventListener('hashchange', close);
    el.classList.remove('open');
    setTimeout(() => { el.remove(); syncThemeColor(); }, 220);
  }

  function intro() {
    stepEl.textContent = '';
    stage.replaceChildren(h('div', { class: 'st-intro' },
      h('div', { class: 'app-badge' }, icon('bolt', 30)),
      h('h2', { text: t('stIntroTitle') }),
      h('p', { class: 'muted', text: t('stIntroText') }),
      h('button', { class: 'btn primary big', onClick: () => read(0) }, t('stStart'))));
  }

  function read(n) {
    const mode = modes[n];
    const passage = texts[n];
    stepEl.textContent = `${n + 1} / 2 · ${mode === 'fixa' ? t('stModeFixa') : t('stModeNormal')}`;
    // Выделение в тесте всегда включено в режиме Fixa (даже если в настройках его выключили)
    const dim = mode === 'fixa' ? String(1 - (settings.dimRest ?? 0.25)) : '1';
    const article = h('article', { class: 'rd-text st-text ' + mode, lang, style: { '--rd-dim': dim, '--rd-weight': String(settings.weight || 700) } });
    for (const para of passage.text.split('\n\n')) {
      const p = h('p');
      p.append(bionicFragment(para, settings.fixation, mode === 'fixa'));
      article.append(p);
    }
    const started = performance.now();
    stage.replaceChildren(h('div', { class: 'st-read' },
      h('span', { class: 'st-mode ' + mode, text: mode === 'fixa' ? t('stModeFixa') : t('stModeNormal') }),
      article,
      h('p', { class: 'muted small center', text: t('stReadHint') }),
      h('button', { class: 'btn primary big', onClick: () => {
        const sec = (performance.now() - started) / 1000;
        const words = countWords(passage.text);
        results[mode] = Math.round(words / (sec / 60));
        haptic();
        quiz(n, 0);
      } }, t('stDone'))));
    stage.scrollTop = 0;
  }

  function quiz(n, qi) {
    const item = texts[n].qs[qi];
    stepEl.textContent = t('stQuestion', { a: n * 2 + qi + 1, b: 4 });
    stage.replaceChildren(h('div', { class: 'st-quiz' },
      h('h3', { text: item.q }),
      h('div', { class: 'st-answers' }, item.a.map((ans, i) => h('button', { class: 'st-answer', onClick: (e) => {
        asked++;
        const ok = i === item.ok;
        if (ok) correct++;
        e.currentTarget.classList.add(ok ? 'right' : 'wrong');
        e.currentTarget.parentElement.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        if (!ok) e.currentTarget.parentElement.children[item.ok].classList.add('right');
        haptic(ok ? 8 : 20);
        setTimeout(() => {
          if (qi < texts[n].qs.length - 1) quiz(n, qi + 1);
          else if (n === 0) between();
          else result();
        }, 650);
      } }, ans)))));
  }

  function between() {
    stepEl.textContent = '2 / 2';
    stage.replaceChildren(h('div', { class: 'st-intro' },
      h('span', { class: 'st-mode ' + modes[1], text: modes[1] === 'fixa' ? t('stModeFixa') : t('stModeNormal') }),
      h('h2', { text: t('stNext') }),
      h('button', { class: 'btn primary big', onClick: () => read(1) }, t('stStart'))));
  }

  function result() {
    stepEl.textContent = '';
    const normal = Math.min(1500, results.normal || 0);
    const fixa = Math.min(1500, results.fixa || 0);
    const comp = Math.round((correct / Math.max(1, asked)) * 100);
    const delta = normal ? Math.round(((fixa - normal) / normal) * 100) : 0;
    const tooFast = normal > 1200 || fixa > 1200;
    recordTest({ normal, fixa, comprehension: comp });
    const max = Math.max(normal, fixa, 1);
    const bar = (label, v, cls) => h('div', { class: 'st-bar ' + cls },
      h('div', { class: 'st-bar-head' }, h('span', { text: label }), h('strong', { text: t('stOf', { a: nf(v) }) })),
      h('div', { class: 'st-bar-track' }, h('span', { style: { width: `${Math.max(6, (v / max) * 100)}%` } })));
    const verdict = tooFast ? t('stTooFast') : delta > 3 ? t('stFaster', { n: delta }) : delta < -3 ? t('stSlower') : t('stSame');
    const flowWpm = Math.max(150, Math.min(900, Math.round((Math.max(fixa, normal) * 1.15) / 25) * 25));
    let file = null;
    const shareBtn = h('button', { class: 'btn big', disabled: true, onClick: () => shareFile(file) }, icon('share', 18), t('shareStats'));
    prepare(testCard({ normal, fixa }), 'fixa-speed.png').then((f) => { file = f; shareBtn.disabled = !f; });
    stage.replaceChildren(h('div', { class: 'st-result' },
      h('h2', { text: t('stResultTitle') }),
      bar(t('stNormal'), normal, 'normal'),
      bar(t('stWithFixa'), fixa, 'fixa'),
      h('p', { class: 'st-verdict' + (delta > 3 && !tooFast ? ' good' : ''), text: verdict }),
      h('p', { class: 'muted', text: t('stComprehension', { n: comp }) }),
      tooFast ? null : h('button', { class: 'btn primary big', onClick: (e) => { setSetting('wpm', flowWpm); toast(t('stFlowSet', { n: flowWpm })); e.currentTarget.disabled = true; } }, icon('play', 18), t('stUseFlow', { n: flowWpm })),
      shareBtn,
      h('button', { class: 'btn ghost', onClick: close }, t('stClose')),
      h('p', { class: 'muted small center', text: t('stApprox') })));
    if (delta > 3 && !tooFast) confetti(70);
  }

  function onKey(e) { if (e.key === 'Escape') close(); }
  document.addEventListener('keydown', onKey);
  addEventListener('hashchange', close); // жест «назад» и переходы закрывают тест
  intro();
  closeBtn.focus({ preventScroll: true });
  return { close };
}
