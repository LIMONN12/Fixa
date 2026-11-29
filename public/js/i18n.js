// Простая локализация: en / ru / uk. Язык выбирается по браузеру, можно сменить в настройках.
const dict = {
  en: {
    finished: "Finished", newBook: "New", more: "More", read: "Read", libraryView: "Library view", view_list: "List", view_shelf: "Bookshelf", view_grid: "Covers", view_carousel: "Carousel", view_compact: "Compact", viewHint_list: "Cards with progress and time left", viewHint_shelf: "Books standing on wooden shelves", viewHint_grid: "Big covers in a grid, like a bookstore", viewHint_carousel: "Swipe through covers one by one", viewHint_compact: "Dense list with progress rings",
    support: 'Support', supportTitle: 'Enjoying Fixa?', supportText: 'Fixa is free, with no ads and no limits. If it helps you read more, you can support its development on Patreon — every bit keeps the app alive.', supportBtn: 'Support on Patreon', supportShort: 'Fixa is free and ad-free — help keep it that way', freeForever: 'Free forever', later: 'Maybe later', pageOf: '{a} of {b}', pageTurn: 'Page turn', turnSlide: 'Slide', turnCurl: 'Curl', turnScroll: 'Scroll', brightness: 'Brightness', background: 'Background', anchorWeight: 'Anchor weight', wMedium: 'Medium', wBold: 'Bold', wHeavy: 'Heavy', margins: 'Margins', narrow: 'Narrow', normal: 'Normal', wide: 'Wide', align: 'Alignment', alignLeft: 'Left', alignJustify: 'Justified', paraSpacing: 'Paragraph spacing', letterSpacing: 'Character spacing', wordSpacing: 'Word spacing', hyphens: 'Hyphenation', layout: 'Layout', resetLook: 'Reset to defaults',
    library: 'Library', search: 'Search your texts', add: 'Add text', addPaste: 'Write or paste',
    addFile: 'Open book or file', addLink: 'From web link', settings: 'Settings', pro: 'Pro',
    continueReading: 'Continue reading', minLeft: '{n} min left', aboutMinLeft: 'About {n} min left',
    words: '{n} words', emptyTitle: 'Nothing to read yet',
    emptyText: 'Open an EPUB, FB2 or PDF book, or paste any text to read it faster.',
    addFirst: 'Add your first text', limitUsed: '{used} of {limit} free texts used',
    limitSub: 'Unlock unlimited library, Flow mode and more', delete: 'Delete', cancel: 'Cancel', save: 'Save',
    title: 'Title (optional)', pasteHere: 'Paste or type text here…', pasteBtn: 'Paste', newText: 'New text',
    importing: 'Importing…', importFailed: 'Couldn’t import', ok: 'OK', untitled: 'Untitled',
    appearance: 'Appearance', bionic: 'Fixa highlighting', fixation: 'Fixation', light: 'Light', strong: 'Strong',
    fade: 'Fade the rest', none: 'None', soft: 'Soft', textSize: 'Text size', lineSpacing: 'Line spacing',
    tight: 'Tight', airy: 'Airy', font: 'Font', theme: 'Theme', chapters: 'Chapters', flow: 'Flow mode',
    wpm: '{n} words per minute', niceReading: 'Nice reading!', language: 'Language',
    proActive: 'Fixa Pro is active', upgrade: 'Upgrade to Pro', restore: 'Restore purchase',
    restoreHint: 'Enter the transaction ID from your Paddle receipt email (starts with txn_).',
    restoreBtn: 'Restore', restored: 'Pro restored. Enjoy!', manageSub: 'Manage subscription',
    install: 'Install app', installIos: 'Tap Share, then “Add to Home Screen”.', privacy: 'Privacy', terms: 'Terms',
    contact: 'Contact support',
    pwHeadlineGeneric: 'Read faster. Remember more.', pwHeadlineLimit: 'Your library is full',
    pwHeadlineFeature: '{f} is a Pro feature', pwDemo: 'Read up to twice as fast without losing focus.',
    fUnlimited: 'Unlimited library', fUnlimitedSub: 'Every book, article and note',
    fFlow: 'Flow mode', fFlowSub: 'Words one by one — up to 900 wpm',
    fBooks: 'Big books & PDFs', fBooksSub: 'No size limit, chapters, progress sync on device',
    fWeb: 'Import from links', fWebSub: 'Paste a link — get a clean article',
    fLook: 'Fonts & themes', fLookSub: 'Serif, Rounded, Mono, Sepia and OLED',
    monthly: 'Monthly', yearly: 'Yearly', lifetime: 'Lifetime', bestValue: 'BEST VALUE', oneTime: 'ONE-TIME',
    billedMonthly: 'Billed monthly', billedYearly: 'Billed yearly', payOnce: 'Pay once, yours forever',
    continue: 'Continue', startTrial: 'Start free trial', unlockForever: 'Unlock forever',
    legalSub: 'Auto-renews until cancelled. Cancel anytime from the receipt email.',
    legalOnce: 'One-time payment. No subscription.', checkoutUnavailable: 'Payments are not configured yet.',
    thanks: 'Thank you! Activating Pro…', linkPrompt: 'Paste a link to an article', import: 'Import',
    linkHint: 'On Android you can also tap Share → Fixa in Chrome.',
    obTitle1: 'Read faster,\nnaturally', obText1: 'Fixa highlights the beginning of each word so your eyes jump from anchor to anchor.',
    obTitle2: 'Tune it to\nyour brain', obText2: 'Everyone reads differently. Find the fixation that feels effortless.',
    obTitle3: 'Read\nanything', obText3: 'EPUB, FB2 and PDF books, Word files, articles and notes.',
    obRow1: 'Install to your home screen', obRow2: 'EPUB, FB2, PDF, DOCX, TXT', obRow3: 'Works offline', obRow4: 'Page turning like a real book',
    startReading: 'Start reading', sample: 'Bold anchors guide your eyes through the line, and your brain quietly fills in the rest of every word.',
    tooBig: 'This file is too large (max {n} MB).', unsupported: 'This file type isn’t supported yet.',
    emptyFile: 'No readable text was found.', drm: 'This book is DRM-protected and can’t be opened.',
    offline: 'You’re offline', back: 'Back', proFeature: 'Pro', fontsThemes: 'Fonts & themes', linkImport: 'Link import',
    trialN: '{n}-day free trial', prevChapter: 'Previous chapter', favorite: 'Add to favorites', unfavorite: 'Remove from favorites', by: 'by {a}', storageWarn: 'Storage is almost full on this device.',
  },
  ru: {
    finished: "Прочитано", newBook: "Новая", more: "Ещё", read: "Читать", libraryView: "Вид библиотеки", view_list: "Список", view_shelf: "Книжная полка", view_grid: "Обложки", view_carousel: "Карусель", view_compact: "Компактно", viewHint_list: "Карточки с прогрессом и временем", viewHint_shelf: "Книги стоят на деревянных полках", viewHint_grid: "Крупные обложки сеткой, как в магазине", viewHint_carousel: "Листайте обложки по одной", viewHint_compact: "Плотный список с кольцами прогресса",
    support: 'Поддержать', supportTitle: 'Нравится Fixa?', supportText: 'Fixa бесплатна, без рекламы и ограничений. Если она помогает вам читать больше, поддержите разработку на Patreon — так приложение будет жить и развиваться.', supportBtn: 'Поддержать на Patreon', supportShort: 'Fixa бесплатна и без рекламы — помогите ей оставаться такой', freeForever: 'Бесплатно навсегда', later: 'Позже', pageOf: '{a} из {b}', pageTurn: 'Перелистывание', turnSlide: 'Сдвиг', turnCurl: 'Страница', turnScroll: 'Лента', brightness: 'Яркость', background: 'Фон', anchorWeight: 'Жирность выделения', wMedium: 'Средне', wBold: 'Жирно', wHeavy: 'Очень', margins: 'Поля', narrow: 'Узкие', normal: 'Обычные', wide: 'Широкие', align: 'Выравнивание', alignLeft: 'По левому', alignJustify: 'По ширине', paraSpacing: 'Между абзацами', letterSpacing: 'Между буквами', wordSpacing: 'Между словами', hyphens: 'Переносы слов', layout: 'Макет', resetLook: 'Сбросить настройки',
    library: 'Библиотека', search: 'Поиск по текстам', add: 'Добавить', addPaste: 'Написать или вставить',
    addFile: 'Открыть книгу или файл', addLink: 'По ссылке', settings: 'Настройки', pro: 'Pro',
    continueReading: 'Продолжить чтение', minLeft: 'осталось {n} мин', aboutMinLeft: 'Осталось примерно {n} мин',
    words: '{n} слов', emptyTitle: 'Пока нечего читать',
    emptyText: 'Откройте книгу EPUB, FB2 или PDF или вставьте любой текст, чтобы читать быстрее.',
    addFirst: 'Добавить первый текст', limitUsed: 'Использовано {used} из {limit} бесплатных текстов',
    limitSub: 'Безлимитная библиотека, Flow-режим и другое', delete: 'Удалить', cancel: 'Отмена', save: 'Сохранить',
    title: 'Название (необязательно)', pasteHere: 'Вставьте или напечатайте текст…', pasteBtn: 'Вставить', newText: 'Новый текст',
    importing: 'Загрузка…', importFailed: 'Не удалось загрузить', ok: 'OK', untitled: 'Без названия',
    appearance: 'Оформление', bionic: 'Выделение Fixa', fixation: 'Сила выделения', light: 'Слабее', strong: 'Сильнее',
    fade: 'Приглушить окончание', none: 'Нет', soft: 'Мягко', textSize: 'Размер текста', lineSpacing: 'Межстрочный интервал',
    tight: 'Плотно', airy: 'Свободно', font: 'Шрифт', theme: 'Тема', chapters: 'Главы', flow: 'Flow-режим',
    wpm: '{n} слов в минуту', niceReading: 'Отличное чтение!', language: 'Язык',
    proActive: 'Fixa Pro активна', upgrade: 'Перейти на Pro', restore: 'Восстановить покупку',
    restoreHint: 'Введите ID транзакции из письма-чека Paddle (начинается с txn_).',
    restoreBtn: 'Восстановить', restored: 'Pro восстановлена!', manageSub: 'Управление подпиской',
    install: 'Установить приложение', installIos: 'Нажмите «Поделиться», затем «На экран „Домой“».', privacy: 'Конфиденциальность', terms: 'Условия',
    contact: 'Поддержка',
    pwHeadlineGeneric: 'Читайте быстрее. Запоминайте больше.', pwHeadlineLimit: 'Библиотека заполнена',
    pwHeadlineFeature: '{f} — функция Pro', pwDemo: 'Читайте до двух раз быстрее, не теряя фокус.',
    fUnlimited: 'Безлимитная библиотека', fUnlimitedSub: 'Все книги, статьи и заметки',
    fFlow: 'Flow-режим', fFlowSub: 'Слова по одному — до 900 слов/мин',
    fBooks: 'Большие книги и PDF', fBooksSub: 'Без ограничений по размеру, с главами и прогрессом',
    fWeb: 'Импорт по ссылке', fWebSub: 'Вставьте ссылку — получите чистую статью',
    fLook: 'Шрифты и темы', fLookSub: 'Serif, Rounded, Mono, Сепия и OLED',
    monthly: 'Месяц', yearly: 'Год', lifetime: 'Навсегда', bestValue: 'ВЫГОДНО', oneTime: 'РАЗОВО',
    billedMonthly: 'Оплата каждый месяц', billedYearly: 'Оплата раз в год', payOnce: 'Платите один раз',
    continue: 'Продолжить', startTrial: 'Попробовать бесплатно', unlockForever: 'Открыть навсегда',
    legalSub: 'Продлевается автоматически. Отменить можно в любой момент по ссылке из письма-чека.',
    legalOnce: 'Разовый платёж. Без подписки.', checkoutUnavailable: 'Оплата ещё не настроена.',
    thanks: 'Спасибо! Активируем Pro…', linkPrompt: 'Вставьте ссылку на статью', import: 'Загрузить',
    linkHint: 'На Android можно нажать «Поделиться → Fixa» прямо в Chrome.',
    obTitle1: 'Читайте быстрее,\nестественно', obText1: 'Fixa выделяет начало каждого слова — глаза прыгают от опоры к опоре.',
    obTitle2: 'Настройте\nпод себя', obText2: 'Все читают по-разному. Найдите выделение, с которым легко.',
    obTitle3: 'Читайте\nчто угодно', obText3: 'Книги EPUB, FB2 и PDF, файлы Word, статьи и заметки.',
    obRow1: 'Установка на экран «Домой»', obRow2: 'EPUB, FB2, PDF, DOCX, TXT', obRow3: 'Работает без интернета', obRow4: 'Перелистывание как в настоящей книге',
    startReading: 'Начать чтение', sample: 'Жирные опоры ведут взгляд по строке, а мозг сам достраивает окончание каждого слова.',
    tooBig: 'Файл слишком большой (максимум {n} МБ).', unsupported: 'Этот формат пока не поддерживается.',
    emptyFile: 'Не найден текст для чтения.', drm: 'Книга защищена DRM и не может быть открыта.',
    offline: 'Нет подключения', back: 'Назад', proFeature: 'Pro', fontsThemes: 'Шрифты и темы', linkImport: 'Импорт по ссылке',
    trialN: '{n} дней бесплатно', prevChapter: 'Предыдущая глава', favorite: 'В избранное', unfavorite: 'Убрать из избранного', by: '{a}', storageWarn: 'На устройстве почти закончилось место.',
  },
  uk: {
    finished: "Прочитано", newBook: "Нова", more: "Ще", read: "Читати", libraryView: "Вигляд бібліотеки", view_list: "Список", view_shelf: "Книжкова полиця", view_grid: "Обкладинки", view_carousel: "Карусель", view_compact: "Компактно", viewHint_list: "Картки з прогресом і часом", viewHint_shelf: "Книжки стоять на деревʼяних полицях", viewHint_grid: "Великі обкладинки сіткою, як у книгарні", viewHint_carousel: "Гортайте обкладинки по одній", viewHint_compact: "Щільний список з кільцями прогресу",
    support: 'Підтримати', supportTitle: 'Подобається Fixa?', supportText: 'Fixa безкоштовна, без реклами та обмежень. Якщо вона допомагає вам читати більше, підтримайте розробку на Patreon — так застосунок житиме й розвиватиметься.', supportBtn: 'Підтримати на Patreon', supportShort: 'Fixa безкоштовна й без реклами — допоможіть їй такою лишатися', freeForever: 'Безкоштовно назавжди', later: 'Пізніше', pageOf: '{a} з {b}', pageTurn: 'Гортання', turnSlide: 'Зсув', turnCurl: 'Сторінка', turnScroll: 'Стрічка', brightness: 'Яскравість', background: 'Фон', anchorWeight: 'Жирність виділення', wMedium: 'Середньо', wBold: 'Жирно', wHeavy: 'Дуже', margins: 'Поля', narrow: 'Вузькі', normal: 'Звичайні', wide: 'Широкі', align: 'Вирівнювання', alignLeft: 'Ліворуч', alignJustify: 'За шириною', paraSpacing: 'Між абзацами', letterSpacing: 'Між літерами', wordSpacing: 'Між словами', hyphens: 'Перенесення слів', layout: 'Макет', resetLook: 'Скинути налаштування',
    library: 'Бібліотека', search: 'Пошук у текстах', add: 'Додати', addPaste: 'Написати або вставити',
    addFile: 'Відкрити книгу або файл', addLink: 'За посиланням', settings: 'Налаштування', pro: 'Pro',
    continueReading: 'Продовжити читання', minLeft: 'лишилось {n} хв', aboutMinLeft: 'Лишилось приблизно {n} хв',
    words: '{n} слів', emptyTitle: 'Поки нічого читати',
    emptyText: 'Відкрийте книгу EPUB, FB2 чи PDF або вставте будь-який текст, щоб читати швидше.',
    addFirst: 'Додати перший текст', limitUsed: 'Використано {used} з {limit} безкоштовних текстів',
    limitSub: 'Безлімітна бібліотека, Flow-режим та інше', delete: 'Видалити', cancel: 'Скасувати', save: 'Зберегти',
    title: 'Назва (необовʼязково)', pasteHere: 'Вставте або надрукуйте текст…', pasteBtn: 'Вставити', newText: 'Новий текст',
    importing: 'Завантаження…', importFailed: 'Не вдалося завантажити', ok: 'OK', untitled: 'Без назви',
    appearance: 'Вигляд', bionic: 'Виділення Fixa', fixation: 'Сила виділення', light: 'Слабше', strong: 'Сильніше',
    fade: 'Приглушити закінчення', none: 'Ні', soft: 'Мʼяко', textSize: 'Розмір тексту', lineSpacing: 'Міжрядковий інтервал',
    tight: 'Щільно', airy: 'Вільно', font: 'Шрифт', theme: 'Тема', chapters: 'Розділи', flow: 'Flow-режим',
    wpm: '{n} слів за хвилину', niceReading: 'Чудове читання!', language: 'Мова',
    proActive: 'Fixa Pro активна', upgrade: 'Перейти на Pro', restore: 'Відновити покупку',
    restoreHint: 'Введіть ID транзакції з листа-чека Paddle (починається з txn_).',
    restoreBtn: 'Відновити', restored: 'Pro відновлено!', manageSub: 'Керування підпискою',
    install: 'Встановити застосунок', installIos: 'Натисніть «Поділитися», потім «На початковий екран».', privacy: 'Конфіденційність', terms: 'Умови',
    contact: 'Підтримка',
    pwHeadlineGeneric: 'Читайте швидше. Запамʼятовуйте більше.', pwHeadlineLimit: 'Бібліотека заповнена',
    pwHeadlineFeature: '{f} — функція Pro', pwDemo: 'Читайте до двох разів швидше, не втрачаючи фокус.',
    fUnlimited: 'Безлімітна бібліотека', fUnlimitedSub: 'Усі книги, статті та нотатки',
    fFlow: 'Flow-режим', fFlowSub: 'Слова по одному — до 900 слів/хв',
    fBooks: 'Великі книги та PDF', fBooksSub: 'Без обмежень розміру, з розділами та прогресом',
    fWeb: 'Імпорт за посиланням', fWebSub: 'Вставте посилання — отримайте чисту статтю',
    fLook: 'Шрифти й теми', fLookSub: 'Serif, Rounded, Mono, Сепія та OLED',
    monthly: 'Місяць', yearly: 'Рік', lifetime: 'Назавжди', bestValue: 'ВИГІДНО', oneTime: 'РАЗОВО',
    billedMonthly: 'Оплата щомісяця', billedYearly: 'Оплата раз на рік', payOnce: 'Платите один раз',
    continue: 'Продовжити', startTrial: 'Спробувати безкоштовно', unlockForever: 'Відкрити назавжди',
    legalSub: 'Подовжується автоматично. Скасувати можна будь-коли за посиланням із листа-чека.',
    legalOnce: 'Разовий платіж. Без підписки.', checkoutUnavailable: 'Оплату ще не налаштовано.',
    thanks: 'Дякуємо! Активуємо Pro…', linkPrompt: 'Вставте посилання на статтю', import: 'Завантажити',
    linkHint: 'На Android можна натиснути «Поділитися → Fixa» прямо в Chrome.',
    obTitle1: 'Читайте швидше,\nприродно', obText1: 'Fixa виділяє початок кожного слова — очі стрибають від опори до опори.',
    obTitle2: 'Налаштуйте\nпід себе', obText2: 'Усі читають по-різному. Знайдіть виділення, з яким легко.',
    obTitle3: 'Читайте\nбудь-що', obText3: 'Книги EPUB, FB2 і PDF, файли Word, статті та нотатки.',
    obRow1: 'Встановлення на початковий екран', obRow2: 'EPUB, FB2, PDF, DOCX, TXT', obRow3: 'Працює без інтернету', obRow4: 'Гортання як у справжній книжці',
    startReading: 'Почати читання', sample: 'Жирні опори ведуть погляд рядком, а мозок сам добудовує закінчення кожного слова.',
    tooBig: 'Файл завеликий (максимум {n} МБ).', unsupported: 'Цей формат поки не підтримується.',
    emptyFile: 'Не знайдено тексту для читання.', drm: 'Книга захищена DRM і не може бути відкрита.',
    offline: 'Немає підключення', back: 'Назад', proFeature: 'Pro', fontsThemes: 'Шрифти й теми', linkImport: 'Імпорт за посиланням',
    trialN: '{n} днів безкоштовно', prevChapter: 'Попередній розділ', favorite: 'В обране', unfavorite: 'Прибрати з обраного', by: '{a}', storageWarn: 'На пристрої майже закінчилось місце.',
  },
};

export const LANGS = { en: 'English', ru: 'Русский', uk: 'Українська' };

function detect() {
  try {
    const saved = localStorage.getItem('lang');
    if (saved && dict[saved]) return saved;
  } catch {}
  for (const l of navigator.languages || [navigator.language || 'en']) {
    const code = String(l).slice(0, 2).toLowerCase();
    if (code === 'uk' || code === 'ru' || code === 'en') return code;
    if (code === 'be' || code === 'kk') return 'ru';
  }
  return 'en';
}

export let lang = detect();

export function setLang(code) {
  if (!dict[code]) return;
  lang = code;
  try { localStorage.setItem('lang', code); } catch {}
  document.documentElement.lang = code;
}

export function t(key, vars = {}) {
  const s = dict[lang][key] ?? dict.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : ''));
}

/** Форматирование чисел по языку интерфейса */
export function nf(n) {
  return new Intl.NumberFormat(lang).format(n);
}
