/* share.js — helpers used by every page: load data, save progress, popups, top bar, cards, diary. */

/* ---------- load data ---------- */
async function loadJSON(path) {
  const res = await fetch(path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`找不到檔案：${path}`);
  const r = Rules.parseJSON(await res.text());
  if (r.error) throw new Error(`${path} ${r.error}`);
  return r.data;
}
const yokaiDir = id => `iau-kuai/${id}/`;
const loadYokai = async id => Rules.norm(await loadJSON(`${yokaiDir(id)}${id}.json`));
/* 每個陣營有一隻寫好的示範：其他同陣營的妖怪還沒填的欄位、還沒放的圖，都先借它的 */
const SAMPLES = { good: 'lintoujie', neutral: 'hongyi-xiaonuhai', bad: 'yushan-xiaofeixia' };
const factionOf = {}; // 妖怪 id → good / neutral / bad（data/list.json 的「faction」，讀進 list 時填好）
const sampleOf = id => SAMPLES[factionOf[id]] || SAMPLES.good;
const yokaiImage = (id, file) => `${yokaiDir(id)}img/${file}`;
const sampleData = {};

/* 還沒填 = 不見、空的或 null。例外：「場景」、選項的「妖怪反應」和圖卡的「文化脈絡」本來就可以空著，空的就是空的；
   「違反第幾條」跟著自己的題目走，不借 */
function fillFromSample(value, sample, key = '', inOption = false) {
  if (key === 'ruleNo') return value;
  const optional = key === 'scene' || key === 'knowledge' || key === 'extra' || (inOption && key === 'reply');
  if (optional ? value === undefined : blank(value)) return sample ?? value;
  if (Array.isArray(value)) return value.map((item, index) => fillFromSample(item, sample?.[index]));
  if (value && typeof value === 'object' && sample && typeof sample === 'object') {
    // An unfinished answer borrows its reaction and scoring type together.
    const isOption = 'text' in value || 'text' in sample;
    if (isOption && blank(value.text) && typeof sample.text === 'string') return sample;
    return Object.fromEntries([...new Set([...Object.keys(sample), ...Object.keys(value)])]
      .map(k => [k, fillFromSample(value[k], sample[k], k, isOption)]));
  }
  return value;
}

/* 每隻妖怪一定玩得到：自己的 json 沒寫的欄位借同陣營示範的；整份讀不到（格式寫錯等）就整份借，
   名字和地點用 data/list.json 的。陣營以 data/list.json 為準。 */
async function loadPlayableYokai(id) {
  const info = (await loadList()).find(y => y.id === id) || {};
  const sampleId = sampleOf(id);
  if (id === sampleId) return { ...await (sampleData[id] ??= loadYokai(id)), id, faction: factionOf[id] };
  const sample = await loadPlayableYokai(sampleId);
  let own;
  try { own = await loadYokai(id); }
  catch (e) { console.error(`${id}.json 讀不到，先整份借用 ${sampleId} 的資料：`, e); own = {}; }
  const d = fillFromSample(own, sample);
  return { ...d, id, name: own.name || info.name || id, place: own.place || info.place || '', faction: factionOf[id] || sample.faction };
}

let listData;
const loadList = () => listData ??= loadJSON('data/list.json').then(l => {
  l.yokai.forEach((y, i) => { pageOf[y.id] = Number(y.page) || i + 1; });
  const shown = l.yokai.filter(y => y.show !== false);
  shown.forEach(y => { factionOf[y.id] = Rules.FACTION_ZH[y.faction] || y.faction; });
  return shown;
});
async function loadShared() {
  const [settings, grandma, list] = await Promise.all([loadJSON('data/settings.json'), loadJSON('data/grandma.json'), loadList()]);
  return { settings, grandma, list };
}

/* ---------- 日記等共用圖（之後放進 share-img/ 就會自動換上）----------
   規則：靜態圖 → .webp；動畫 → .gif。
   沒放圖之前，畫面用 CSS 畫的矩形代替。放了之後會設 CSS 變數 --名字-img 和 <html> 的 class has-名字-img。
     share-img/diary-upright.webp   日記本（攤開的書）  → 開場、規則日記、故事複習（--diary-img）
     share-img/diary-flip.gif       日記本翻頁（動畫）  → flipDiary()，播 DIARY_FLIP_MS 毫秒（地圖的規則日記）
     share-img/diary-torn.gif       破爛日記翻頁（動畫）→ flipDiary(box, 'diary-torn')：開場「你往前翻，發現有 14 頁有問題」
     share-img/diary-page-wide.webp 日記紙（單張）      → diaryPage()：找回的日記頁、阿嬤的話、阿嬤的故事、結局 */
const SHARE_PICS = {
  diary: 'diary-upright.webp', 'diary-flip': 'diary-flip.gif', 'diary-torn': 'diary-torn.gif',
  'diary-page-wide': 'diary-page-wide.webp'
};
const DIARY_FLIP_MS = 1800; // 翻頁 GIF 等多久才出下一步（GIF 本身一輪 12 格 × 0.25 秒 = 3 秒，會繼續重播）
const sharePicSize = {}; // GIF 的長寬，翻頁時框照這個比例
const sharePicFound = {};
Object.entries(SHARE_PICS).forEach(([name, file]) => {
  sharePicFound[name] = new Promise(resolve => {
    const src = new URL(`share-img/${file}`, location.href).href, probe = new Image(); // 完整網址：CSS 變數裡的相對路徑會被當成相對於 css/ 資料夾
    probe.onload = () => {
      document.documentElement.style.setProperty(`--${name}-img`, `url("${src}")`);
      document.documentElement.classList.add(`has-${name}-img`);
      sharePicSize[name] = [probe.naturalWidth, probe.naturalHeight];
      if (name === 'diary') document.documentElement.style.setProperty('--diary-ratio', probe.naturalWidth / probe.naturalHeight);
      resolve(src);
    };
    probe.onerror = () => resolve(null);
    probe.src = src;
  });
});
/* 右下「加快」開關：打開時所有等待、打字機、翻頁都變成 1/4 的時間（記在瀏覽器裡，下次還是開著） */
const FAST_KEY = 'iaukuai-fast';
const isFast = () => localStorage.getItem(FAST_KEY) === '1';
/* SKIP（開場右下）：skipAnimations() 讓正在等的、正在打的字、正在跑的動畫立刻做完；
   endSkip() 之前新的等待和動畫也都是 0 秒（一段動畫跑完再呼叫 endSkip） */
let skipping = false;
const pendingWaits = new Set();
const pace = ms => skipping ? 0 : isFast() ? ms / 4 : ms; // 普通速度＝程式裡寫的時間
document.documentElement.classList.toggle('fast', isFast());
/* 動畫和動畫之間的停頓：程式裡寫的時間 × GAP（想再快就調小，1 = 原本的長度）。
   打字機和翻頁 GIF 不受 GAP 影響，用 wait()。 */
const GAP = 0.65;
const wait = ms => new Promise(r => {
  if (skipping) return r();
  const done = () => { clearTimeout(t); pendingWaits.delete(done); r(); };
  const t = setTimeout(done, pace(ms));
  pendingWaits.add(done);
});
function skipAnimations() {
  skipping = true;
  [...pendingWaits].forEach(done => done());
  document.getAnimations().forEach(a => { // 一直重播的（發光、抖動）不能跳到結尾，跳過
    try { if (Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish(); } catch (e) {}
  });
}
const endSkip = () => { skipping = false; };
const sleep = ms => wait(ms * GAP);
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Play a page-turning GIF on a diary box (.diary-sheet or .rules-book).
   which = 'diary-flip'（一般翻頁）或 'diary-torn'（破爛的日記）；沒那張就用 diary-flip。
   GIF 不停重播，不換回靜態日記；播完第一輪（DIARY_FLIP_MS）才 resolve，讓下一步按鈕在那之後出現。
   Without any GIF, the box shows a plain 「翻動中」 rectangle. */
async function flipDiary(box, which = 'diary-flip') {
  let src = await sharePicFound[which];
  if (!src && which !== 'diary-flip') { which = 'diary-flip'; src = await sharePicFound[which]; }
  if (src) {
    box.style.setProperty('--flip-now', `url("${src}?t=${Date.now()}")`); // ?t= restarts the GIF from frame 1
    const [w, h] = sharePicSize[which]; box.style.setProperty('--flip-ratio', `${w} / ${h}`);
  }
  box.classList.add('flipping');
  await wait(reducedMotion() ? 300 : DIARY_FLIP_MS);
}

/* Typewriter: types text into target, one character at a time. Resolves when done.
   A new call on the same target stops the old one. Empty text is shown as the empty box at once. */
const typingRuns = new WeakMap();
async function typeText(target, value, field, speed = 45) {
  const run = {}; typingRuns.set(target, run);
  target.replaceChildren();
  if (blank(value) || reducedMotion()) { target.append(text(value, field)); return; }
  const chars = Array.from(String(value));
  for (let i = 0; i < chars.length; i++) {
    if (typingRuns.get(target) !== run) return;
    if (skipping) { chars.slice(i).forEach(c => target.append(c === '\n' ? el('br') : c)); return; } // SKIP：剩下的字一次出現
    const ch = chars[i];
    target.append(ch === '\n' ? el('br') : ch);
    await wait(speed); // 打字速度不跟著 GAP 變
  }
}

/* ---------- progress (saved in the player's own browser) ---------- */
const KEY_PROGRESS = 'iaukuai-progress', KEY_TRIP = 'iaukuai-trip', KEY_LEVEL = 'iaukuai-level';
function getProgress() {
  try {
    const captured = JSON.parse(localStorage.getItem(KEY_PROGRESS))?.captured;
    return { captured: Array.isArray(captured) ? captured : [] };
  } catch { return { captured: [] }; }
}
const saveProgress = p => localStorage.setItem(KEY_PROGRESS, JSON.stringify(p));
/* The current trip (relic, 擲筊, answers) lives in sessionStorage: a refresh keeps it, closing the tab drops it.
   Captured yokai, coins, cards and diary live in localStorage and stay. */
const tripStore = sessionStorage;
function resetAll() { localStorage.removeItem(KEY_PROGRESS); [KEY_TRIP, KEY_LEVEL].forEach(k => tripStore.removeItem(k)); }
function getTrip() { try { return JSON.parse(tripStore.getItem(KEY_TRIP)); } catch (e) { return null; } }
const saveTrip = t => tripStore.setItem(KEY_TRIP, JSON.stringify(t));
const clearTrip = () => tripStore.removeItem(KEY_TRIP);

/* ---------- DOM helper ---------- */
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) {
    if (c === null || c === undefined || c === false) continue;
    e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return e;
}
const blank = Rules.blank;
const $ = id => document.getElementById(id);

function text(v, field = '') {
  if (blank(v)) {
    return field ? el('span', { class: 'todo', 'aria-hidden': 'true' }) : document.createTextNode('');
  }
  const f = document.createDocumentFragment();
  String(v).split('\n').forEach((line, i) => { if (i) f.append(el('br')); f.append(line); });
  return f;
}

/* 日記的一頁 = 日記紙（diary-page-wide.webp，沒放時是矩形）＋ 上面的半透明白色遮罩寫字 */
const diaryPage = (...kids) => el('div', { class: 'diary-box diary-page' }, el('div', { class: 'diary-mask' }, ...kids));
/* 日記類的長文字一句一行：句號、問號、驚嘆號（連同後面的引號）後面換行，標點才不會剛好排成一直列 */
const sentenceLines = v => String(v).replace(/([。！？]+[」』）]*)(?=[^\n」』）。！？])/g, '$1\n');
const diaryText = (v, field) => blank(v) ? text(v, field) : text(sentenceLines(v), field);
/* 頁碼：妖怪頁看 data/list.json 的「page」（沒寫就照由上到下的順序），後面接阿嬤的體悟（最後一頁之後，第 15–17 頁） */
const pageOf = {}, pageNo = n => n ? el('span', { class: 'page-no' }, `第 ${n} 頁`) : null;
/* 找回的妖怪日記頁，整頁都是阿嬤寫的：
   好妖、中立 = 上面是原本塗抹過、一直看得到的那段（規則段落，紙色深、留著淡淡墨漬）＋ 下面是這次找回的「和阿嬤的故事」（紙色亮）；
   壞妖整頁被撕掉，整頁都是找回的 */
const yokaiPage = (d, heading) => diaryPage(pageNo(pageOf[d.id]), heading,
  d.faction !== 'bad' && d.ruleText ? el('div', { class: 'page-old' }, el('p', {}, diaryText(d.ruleText))) : null,
  el('div', { class: 'page-new' }, el('p', {}, diaryText(d.grandmaStory, 'grandmaStory')), diaryArt(d)));
/* 日記插畫（客製化，不是每隻都有）：img/diary.webp 讀得到才夾進故事下面；讀不到什麼都不放，也不借範例妖怪的圖 */
function diaryArt(d) {
  const fig = el('figure', { class: 'diary-art hidden' });
  const art = new Image(); art.alt = `${d.name || ''}的插畫`;
  art.addEventListener('load', () => { fig.append(art); fig.classList.remove('hidden'); });
  art.src = yokaiImage(d.id, 'diary.webp');
  return fig;
}

/* 阿嬤的照片：夾在最後那封信的最上面（收回全部銅錢才有）。
   share-img/grandma-photo.webp 還沒畫好之前，先是一個空的相框。 */
const GRANDMA_PHOTO = 'share-img/grandma-photo.webp';
function grandmaPhoto() {
  const f = el('figure', { class: 'grandma-photo', role: 'img', 'aria-label': '阿嬤的照片' });
  const img = new Image();
  img.onload = () => { f.style.backgroundImage = `url("${GRANDMA_PHOTO}")`; f.classList.add('has-img'); };
  img.src = GRANDMA_PHOTO;
  return f;
}
/* 阿嬤故事的一頁；最後一封信夾著照片 */
function grandmaPage(grandma, s) {
  const page = diaryPage(pageNo(grandma.stories.indexOf(s) + 1 + (Math.max(0, ...Object.values(pageOf)) || 14)), el('h4', {}, s.title), el('p', {}, diaryText(s.text)));
  if (s === grandma.stories.at(-1)) page.firstChild.prepend(grandmaPhoto());
  return page;
}

/* mark = { side: 'general' | 'special', no: 違反第幾條 (1 起算，可省略) }：亮出違反的那一條；沒寫第幾條就亮整組 */
function rulesSpread(general, title, specific, heading, mark) {
  const list = (side, rules, field) => el('ol', { class: mark && mark.side === side && !mark.no ? 'broken' : '' },
    rules.map((rule, i) => el('li', { class: mark && mark.side === side && mark.no === i + 1 ? 'broken' : '' }, text(rule, field))));
  return el('div', { class: 'rules-book diary-box' },
    el('section', { class: 'rules-page diary-mask' },
      heading ? el('h2', {}, heading) : null,
      el('h3', {}, '通則'), list('general', general, '')),
    el('section', { class: 'rules-page diary-mask' },
      el('h3', {}, title), Array.isArray(specific) ? list('special', specific, 'rules') // 壞妖：專屬規則（條列）
        : el('p', { class: 'rule-text smudged' }, smudge(specific))));                 // 好妖、中立：規則段落（一段話），這頁被塗抹、弄髒過
}
/* 被塗抹的那頁：大部分字還看得清楚，零星幾個字被墨暈開（固定是同幾個字，每次看都一樣） */
function smudge(v) {
  if (blank(v)) return text(v, 'ruleText');
  const f = document.createDocumentFragment();
  [...sentenceLines(v)].forEach((c, i) => {
    if (c === '\n') f.append(el('br'));
    else if (i % 9 === 4 && !/[，。、「」：；！？（）]/.test(c)) f.append(el('span', { class: 'blot' }, c));
    else f.append(c);
  });
  return f;
}

function img(path, { cls = '', alt = '', placeholder = alt } = {}) {
  const box = el('div', { class: 'pic ' + cls });
  const missing = () => {
    box.classList.add('missing');
    box.replaceChildren(placeholder ? el('span', { class: 'missing-label' }, placeholder) : '');
  };
  if (blank(path)) { missing(); return box; }
  const i = el('img', { src: path, alt, loading: 'lazy' });
  i.addEventListener('error', () => {
    const fallback = sampleImage(path);
    if (fallback && i.getAttribute('src') !== fallback) i.src = fallback;
    else missing();
  });
  box.append(i);
  return box;
}

function sampleImage(path) {
  const match = /^iau-kuai\/([^/]+)\/img\/([^/]+\.webp)$/.exec(path);
  return match && match[1] !== sampleOf(match[1]) ? yokaiImage(sampleOf(match[1]), match[2]) : null;
}

/* Popup：右上有叉叉（捲到哪都看得到），效果跟最下面的按鈕一樣；Esc 也可以關 */
function popup(content, { button = '知道了' } = {}) {
  return new Promise(done => {
    let closed = false;
    const close = () => {
      if (closed) return; closed = true;
      document.removeEventListener('keydown', onKey);
      mask.classList.remove('show'); setTimeout(() => mask.remove(), 250); done();
    };
    const onKey = e => { if (e.key === 'Escape' && mask === [...document.querySelectorAll('.mask')].at(-1)) close(); };
    const mask = el('div', { class: 'mask' }, el('div', { class: 'popup', role: 'dialog' },
      el('button', { class: 'popup-x', 'aria-label': '關閉', onclick: close }, '✕'),
      content, el('button', { class: 'btn primary popup-ok', onclick: close }, button)));
    document.addEventListener('keydown', onKey);
    document.body.append(mask);
    requestAnimationFrame(() => mask.classList.add('show'));
  });
}

/* Yes/no popup. Resolves true when the player picks yes. */
function ask(content, { yes = '確定', no = '取消' } = {}) {
  return new Promise(done => {
    const close = v => { mask.classList.remove('show'); setTimeout(() => mask.remove(), 250); done(v); };
    const mask = el('div', { class: 'mask' }, el('div', { class: 'popup', role: 'dialog' }, content,
      el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => close(false) }, no), el('button', { class: 'btn primary', onclick: () => close(true) }, yes))));
    document.body.append(mask);
    requestAnimationFrame(() => mask.classList.add('show'));
  });
}

function showError(e, box = document.querySelector('main') || document.body) {
  console.error(e);
  box.prepend(el('p', { class: 'error-box' }, '畫面暫時無法載入。請重新整理。'));
}

const param = k => new URLSearchParams(location.search).get(k);
const hash = () => decodeURIComponent(location.hash.slice(1));
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* 右上「清除紀錄」：問過再清掉全部紀錄（收服、銅錢、圖卡、日記、這一趟），回到開場 */
async function clearRecord() {
  const ok = await ask(el('div', {}, el('h2', {}, '要清除紀錄嗎？'),
    el('p', {}, '所有紀錄都會清除，清除後救不回來。')), { yes: '清除紀錄', no: '取消' });
  if (ok) { resetAll(); location.href = 'index.html'; }
}

/* 開關（加快、音效）：滑動鈕＋ON／OFF 字樣；狀態記在 aria-checked，CSS 依它換樣式 */
const switchParts = () => [el('span', { class: 'sound-switch', 'aria-hidden': 'true' }), el('span', { class: 'switch-state', 'aria-hidden': 'true' })];
function setSwitch(b, on) {
  b.setAttribute('aria-checked', String(on));
  b.querySelector('.switch-state').textContent = on ? 'ON' : 'OFF';
}

/* 右下角：「加快」滑動開關＋「地圖頁」按鈕（map: 按下去要做的事；null = 不放這顆，例如地圖頁本身） */
/* skip = 開場才有的 SKIP（跳過這一段動畫）要做的事；沒給就不放 */
function cornerButtons(map, skip) {
  const fast = el('button', { class: 'btn small corner-switch', role: 'switch' },
    '加快', ...switchParts());
  setSwitch(fast, isFast());
  fast.addEventListener('click', () => {
    const on = !isFast();
    localStorage.setItem(FAST_KEY, on ? '1' : '0');
    setSwitch(fast, on);
    document.documentElement.classList.toggle('fast', on);
  });
  const skipBtn = skip ? el('button', { class: 'btn small skip', id: 'skip', disabled: true, onclick: skip, 'aria-label': '跳過這一段動畫' }, 'SKIP', el('span', { 'aria-hidden': 'true' }, '»')) : null;
  const box = el('div', { class: 'corner', id: 'corner' }, fast, skipBtn,
    map ? el('button', { class: 'btn small return-map', onclick: map }, '地圖頁', el('span', { 'aria-hidden': 'true' }, '›')) : null);
  document.body.append(box);
  return box;
}

/* Shared game controls. map = 右下「地圖頁」按鈕按下去要做的事（關卡裡會先問；開場直接去地圖） */
function topBar({ inLevel = false, onLeave = null, map = null, skip = null } = {}) {
  const p = getProgress();
  let shared = null;
  const need = async () => shared || (shared = await loadShared());
  document.body.prepend(el('header', { class: 'topbar' },
    el('a', { class: 'logo', href: inLevel ? null : 'index.html' }, '尋妖，嬤？'),
    el('div', { class: 'tools', role: 'group', 'aria-label': '遊戲工具' },
      el('button', { class: 'tool', onclick: async () => openDiary(await need()) }, '日記'),
      el('button', { class: 'tool', onclick: async () => openCards(await need()) }, '卡冊'),
      el('span', { class: 'tool coins', title: '收回的銅錢' }, el('span', { class: 'coin', 'aria-hidden': 'true' }), el('span', { id: 'coin-count' }, `${p.captured.length}/14`)),
      soundButton(),
      el('button', { class: 'tool', onclick: clearRecord }, '清除紀錄'))));
  cornerButtons(inLevel ? onLeave : map, skip);
  /* 工具列的高度（手機會變兩行）存成 --topbar-h，讓黏在它下面的東西（執念力場的命數條）知道要停在哪 */
  const bar = document.querySelector('.topbar');
  new ResizeObserver(() => document.documentElement.style.setProperty('--topbar-h', `${bar.offsetHeight}px`)).observe(bar);
}

/* Sound files live in share-sound/. Any file that isn't there is simply skipped.
   背景音樂（循環播放）：bgm-home.mp3 = 開場到地圖（主畫面音樂_2）、bgm-yokai.mp3 = 進關卡遇妖（遇妖音樂_1）、
   bgm-battle.mp3 = 壞妖的執念力場，含結算、商店、戰鬥（遇妖音樂_3）。
   click.mp3 = buttons, jiaobei.mp3 = 擲筊, wrong.mp3 = broke a rule, capture.mp3 = captured.
   The 音效 switch turns all of them on/off and is remembered. */
const SOUND_DIR = 'share-sound/';
const soundOn = () => localStorage.getItem('iaukuai-sound') === '1';
const BGM_FILES = { home: 'bgm-home', yokai: 'bgm-yokai', battle: 'bgm-battle' };
const bgm = new Audio(); bgm.preload = 'none'; bgm.loop = true; bgm.volume = .5;
let bgmTrack = 'home'; // 沒換的頁面（開場、地圖）就是 home
function playBgm() {
  const src = `${SOUND_DIR}${BGM_FILES[bgmTrack]}.mp3`;
  if (!bgm.src.endsWith(src)) bgm.src = src;
  bgm.play().catch(() => {});
}
/* 換背景音樂（同一首就繼續播，不從頭開始） */
function setBgm(track) {
  if (track === bgmTrack) return;
  bgmTrack = track;
  if (soundOn() && bgm.src) playBgm(); // 還沒開始播過的（等第一次點畫面）就只記下來
}
function sfx(name) {
  if (!soundOn()) return;
  const a = new Audio(`${SOUND_DIR}${name}.mp3`); a.volume = .7;
  a.addEventListener('error', () => {}); a.play().catch(() => {});
}
document.addEventListener('click', e => { if (e.target.closest('button, .btn')) sfx('click'); });
function soundButton() {
  const KEY = 'iaukuai-sound';
  const b = el('button', { class: 'tool sound', role: 'switch', 'aria-label': '音效' },
    '音效', ...switchParts());
  const updateSoundLabel = on => setSwitch(b, on);
  const set = on => { localStorage.setItem(KEY, on ? '1' : '0'); updateSoundLabel(on); if (on) playBgm(); else bgm.pause(); };
  b.addEventListener('click', () => set(localStorage.getItem(KEY) !== '1'));
  updateSoundLabel(soundOn());
  if (localStorage.getItem(KEY) === '1') document.addEventListener('pointerdown', playBgm, { once: true }); // 瀏覽器要等玩家點過畫面才肯播
  return b;
}

/* Card collection popup: 14 slots; captured ones open the full card */
async function openCards(shared) {
  const p = getProgress();
  const grid = el('div', { class: 'card-grid' });
  for (const y of shared.list) {
    const got = p.captured.includes(y.id);
    grid.append(got
      ? el('button', { class: 'card-slot', onclick: async () => {
          try { const d = await loadPlayableYokai(y.id); popup(el('div', { class: 'card-pop' }, drawCard(d, y.id)), { button: '收起來' }); } catch (e) { popup(el('p', {}, e.message)); }
        } }, img(`${yokaiDir(y.id)}img/q.webp`, { cls: 'slot-q', placeholder: '圖卡' }), el('b', {}, y.name))
      : el('div', { class: 'card-slot locked', 'aria-hidden': 'true' }));
  }
  return popup(el('div', { class: 'cards-pop' }, el('h2', {}, '妖怪卡冊'),
    grid), { button: '關閉' });
}

/* Yokai card (capture screen + card page). Click to flip.
   背面每一段太長（超過 MORE_AT 個字）就先只露出幾行，下面一顆「閱讀更多」，按了在背面展開（不會翻面） */
const MORE_AT = 90;
function drawCard(d, id) {
  const c = d.card || {};
  const q = v => blank(v) ? el('span', { class: 'unknown' }, '？') : text(v);
  const front = el('div', { class: 'face front' },
    el('div', { class: 'card-head' }, el('span', { class: 'mbti' }, q(c.mbti))),
    img(`${yokaiDir(id)}img/q.webp`, { cls: 'card-pic', alt: d.name, placeholder: '圖卡插圖' }),
    el('h3', { class: 'card-name' }, d.name),
    el('p', { class: 'card-place' }, d.place), // 圖卡不寫好妖／中立／壞妖
    el('p', { class: 'flip-hint' }, '點一下翻到背面'));
  const section = (title, v) => {
    const p = el('p', {}, q(v));
    if (typeof v !== 'string' || v.length <= MORE_AT) return [el('h4', {}, title), p];
    p.classList.add('clamped');
    const more = el('button', { class: 'read-more', 'aria-expanded': 'false' }, '閱讀更多');
    more.addEventListener('click', e => {
      e.stopPropagation(); // 不要翻面
      const open = p.classList.toggle('clamped') === false;
      more.textContent = open ? '收起' : '閱讀更多';
      more.setAttribute('aria-expanded', String(open));
    });
    return [el('h4', {}, title), p, more];
  };
  const back = el('div', { class: 'face back' },
    el('h3', {}, d.name),
    ...section('傳說', c.legend),
    ...(blank(c.knowledge) ? [] : section('文化脈絡', c.knowledge)), // 可空：沒寫就整段不顯示
    ...(blank(c.extra) ? [] : section('補充說明', c.extra)),         // 可空：沒寫就整段不顯示
    ...section('出處', c.source));
  const card = el('div', { class: 'card', tabindex: 0 }, el('div', { class: 'card-body' }, front, back));
  card.addEventListener('click', () => card.classList.toggle('flipped'));
  return card;
}

/* 收服的妖怪們的日記頁（讀不到的略過） */
const capturedPages = async list => (await Promise.all(list.filter(y => getProgress().captured.includes(y.id))
  .map(y => loadPlayableYokai(y.id).catch(() => null)))).filter(Boolean);
/* 日記左右對開（日記彈窗、結局共用）：左邊阿嬤的體悟（銅錢夠了才看得到），右邊收服的妖怪們（照頁碼排）。
   還有沒開放的阿嬤故事：最後一張的下面放一行小字，告訴玩家還沒看完。
   emptyRight = 右邊沒有妖怪時的字；plainNote = 左邊「還翻不開」那行不加框（結局） */
function diarySpread(grandma, coins, pages, { emptyRight = '', plainNote = false } = {}) {
  const stories = grandma.stories.filter(s => coins >= s.coins);
  const left = el('div', {}, el('h3', {}, '阿嬤的體悟')), right = el('div', {}, el('h3', {}, '阿嬤和妖怪們'));
  if (!stories.length) left.append(el('p', { class: plainNote ? null : 'empty-note' }, text(grandma.ending.notEnough)));
  stories.forEach(s => left.append(grandmaPage(grandma, s)));
  const hint = stories.at(-1)?.hint;
  if (hint && stories.length < grandma.stories.length) left.append(el('p', { class: 'diary-hint' }, text(hint)));
  if (!pages.length && emptyRight) right.append(el('p', { class: 'empty-note' }, emptyRight));
  [...pages].sort((a, b) => (pageOf[a.id] || 0) - (pageOf[b.id] || 0)).forEach(d => right.append(yokaiPage(d, el('h4', {}, d.name))));
  return el('div', { class: 'diary-spread' }, left, right);
}

/* Diary popup: show only stories and pages the player can read. */
async function openDiary({ grandma, list }) {
  const coins = getProgress().captured.length, pages = await capturedPages(list);
  const body = el('div', { class: 'diary-pop' }, el('h2', {}, '阿嬤的日記'));
  const anyStory = grandma.stories.some(s => coins >= s.coins);
  body.append(!anyStory && !pages.length ? el('p', { class: 'empty-note' }, '日記裡還沒有找回的內容。') : diarySpread(grandma, coins, pages));
  return popup(body, { button: '闔上日記' });
}
