// Жанр, серия, год и язык книги из метаданных файла (FB2 / EPUB). Всё необязательно:
// чего в файле нет — спросим у человека, когда он дочитает книгу.

// Коды жанров FB2 (как в библиотеках FB2): префикс или точный код → жанр Fixa. Порядок важен — первое совпадение.
const FB2 = [
  [/^(sf_horror|sf_mystic|horror|det_maniac)/, 'horror'],
  [/^(sf_fantasy|fantasy|dragon_fantasy|sf_technofantasy|love_fantasy|magician_book|fairy_fantasy|historical_fantasy|russian_fantasy|modern_tale)/, 'fantasy'],
  [/^(sf|popadanec|litrpg|sci_fi|science_fiction)/, 'scifi'],
  [/^(det|thriller|detective|love_detective|crime)/, 'detective'],
  [/^(love|romance)/, 'romance'],
  [/^(adv|adventure|child_adv)/, 'adventure'],
  [/^(prose_classic|prose_rus_classic|prose_su_classics|antique|literature_19|literature_20|foreign_antique|epic|folklore|folk_)/, 'classics'],
  [/^(poetry|dramaturgy|poem|lyrics|humor_verse|child_verse)/, 'poetry'],
  [/^(child|children|tale_chivalry|ya)/, 'kids'],
  [/^(prose_history|sci_history|history|military_history|nonf_military)/, 'history'],
  [/^(sci_philosophy|philosophy|religion|religion_|esoterics)/, 'philosophy'],
  [/^(sci_psychology|psy_|psychology)/, 'psychology'],
  [/^(economics|sci_business|org_behavior|marketing|popular_business|small_business|management|personal_finance|job_hunting|banking|accounting|global_economy|stock|real_estate|paper_work|industries|business)/, 'business'],
  [/^(ref_|foreign_language|sci_textbook|textbook|reference|languages)/, 'education'],
  [/^(sci_|science|computers|comp_)/, 'science'],
  [/^(nonf_|nonfiction|design|travel|home|cooking|health)/, 'nonfiction'],
  [/^(prose|humor|fiction|short_story|great_story)/, 'fiction'],
];

/** Первый узнанный жанр из списка кодов FB2 */
export function fb2Genre(codes) {
  for (const raw of codes) {
    const c = String(raw || '').trim().toLowerCase();
    if (!c) continue;
    for (const [re, g] of FB2) if (re.test(c)) return g;
  }
  return '';
}

// Свободные «темы» EPUB (dc:subject): «Fiction / Fantasy / Epic», «Фэнтези», «Детективи»… — по ключевым словам
const WORDS = [
  [/horror|ужас|жах|мистик|містик|gothic|готик/, 'horror'],
  [/fantasy|фэнтези|фентез|фантази/, 'fantasy'],
  [/science fiction|sci-?fi|фантастик|\bsf\b|dystopi|антиутоп|cyberpunk|киберпанк|space opera/, 'scifi'],
  [/myster|detective|crime|thriller|детектив|триллер|трилер|кримінал|криминал/, 'detective'],
  [/romance|любовн|любов|роман о любви|love stor/, 'romance'],
  [/adventure|приключ|пригод/, 'adventure'],
  [/classic|класси|класич|класик/, 'classics'],
  [/poetry|poems|поэз|поэзи|поезі|вірш|стих/, 'poetry'],
  [/juvenile|children|kids|детск|дитяч|сказк|казк/, 'kids'],
  [/histor|истори|історі/, 'history'],
  [/philosoph|философ|філософ|religio|религ|реліг/, 'philosophy'],
  [/psycholog|психолог|self-help|саморазвит|саморозвит/, 'psychology'],
  [/business|economic|finance|management|marketing|бизнес|бізнес|экономи|економ|финанс|фінанс/, 'business'],
  [/education|textbook|study aids|language|учебн|навчальн|підручник|учебник/, 'education'],
  [/science|physics|mathemat|biology|chemistry|наук|физик|фізик|математ|биолог|біолог/, 'science'],
  [/biograph|memoir|non-?fiction|essay|journalism|публицист|публіцист|мемуар|документал|true story/, 'nonfiction'],
  [/fiction|novel|literature|проза|роман|литератур|літератур/, 'fiction'],
];

export function subjectGenre(subjects) {
  const text = subjects.map((s) => String(s || '').toLowerCase()).join(' | ');
  if (!text.trim()) return '';
  for (const [re, g] of WORDS) if (re.test(text)) return g;
  return '';
}

/** Год из строки: «1866», «1866-01-01», «около 1866 г.» → 1866 (правдоподобный: 1–2100) */
export function yearOf(s) {
  const m = /(?:^|\D)(\d{3,4})(?:\D|$)/.exec(String(s || ''));
  const y = m ? Number(m[1]) : 0;
  return y >= 1 && y <= 2100 ? y : 0;
}

/** Код языка: «ru», «ru-RU», «rus» → «ru»; непонятное — '' */
export function langOf(s) {
  const c = String(s || '').trim().toLowerCase();
  const three = { rus: 'ru', ukr: 'uk', eng: 'en', deu: 'de', ger: 'de', fra: 'fr', fre: 'fr', spa: 'es', ita: 'it', pol: 'pl', por: 'pt', bel: 'be' };
  if (three[c.slice(0, 3)] && (c.length === 3 || c[3] === '-')) return three[c.slice(0, 3)];
  return /^[a-z]{2}(?:[-_]|$)/.test(c) ? c.slice(0, 2) : '';
}

/** Номер в серии: «3», «3.5» → число; иначе 0 */
export function seriesNo(s) {
  const n = Number(String(s || '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n < 10000 ? n : 0;
}
