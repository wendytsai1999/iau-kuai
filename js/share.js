/* share.js — 每一頁都會用到的共用功能：讀資料、存進度、彈窗、工具列、圖卡、日記。 */

/* ---------- 讀資料 ---------- */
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
const SAMPLES = { good: 'maoyao', neutral: 'hongyi-xiaonuhai', bad: 'yushan-xiaofeixia' };
const factionOf = {}; // 妖怪 id → good / neutral / bad（data/list.json 的「faction」，讀進 list 時填好）
const sampleOf = id => SAMPLES[factionOf[id]] || SAMPLES.good;
const yokaiImage = (id, file) => `${yokaiDir(id)}img/${file}`;
const sampleData = {};

/* 還沒填 = 不見、空的或 null，就借範例妖怪的。例外：「場景」、選項的「妖怪反應」、圖卡的「文化脈絡」「補充說明」可以空著，空的就是空的；
   「違反第幾條」「立繪」跟著自己的題目和圖走，不借 */
function fillFromSample(value, sample, key = '', inOption = false) {
  if (key === 'ruleNo' || key === 'stand') return value;
  const optional = key === 'scene' || key === 'knowledge' || key === 'extra' || (inOption && key === 'reply');
  if (optional ? value === undefined : blank(value)) return sample ?? value;
  if (Array.isArray(value)) return value.map((item, index) => fillFromSample(item, sample?.[index]));
  if (value && typeof value === 'object' && sample && typeof sample === 'object') {
    // 還沒寫回答的選項，連同妖怪反應和類型整個借，免得配錯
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

/* ---------- 日記等共用圖（放進 share-img/ 就會自動用上）----------
   靜態圖和動畫都用 .webp（動畫 webp 比 gif 小很多）。
   沒有圖時，畫面用 CSS 畫的矩形代替；有圖時會設 CSS 變數 --名字-img 和 <html> 的 class has-名字-img。
     share-img/diary-upright.webp   日記本（攤開的書）  → 開場、規則日記、故事複習（--diary-img）
     share-img/diary-flip.webp      日記本翻頁（動畫）  → flipDiary()，播 DIARY_FLIP_MS 毫秒（地圖的規則日記）
     share-img/diary-torn.webp      破爛日記翻頁（動畫）→ flipDiary(box, 'diary-torn')：開場「你往前翻，發現有 14 頁有問題」
     share-img/diary-page-wide.webp 日記紙（單張）      → diaryPage()：找回的日記頁、阿嬤的話、阿嬤的故事、結局 */
const SHARE_PICS = {
  diary: 'diary-upright.webp', 'diary-flip': 'diary-flip.webp', 'diary-torn': 'diary-torn.webp',
  'diary-page-wide': 'diary-page-wide.webp'
};
const DIARY_FLIP_MS = 1800; // 翻頁動畫等多久才出下一步（動畫本身一輪 12 格 × 0.25 秒 = 3 秒，會繼續重播）
const sharePicSize = {}; // 翻頁動畫的長寬，翻頁時框照這個比例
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
const pace = ms => isFast() ? ms / 4 : ms; // 普通速度＝程式裡寫的時間
document.documentElement.classList.toggle('fast', isFast());
/* 動畫和動畫之間的停頓：程式裡寫的時間 × GAP（想再快就調小，1 = 程式裡寫的長度）。
   打字機和翻頁動畫不受 GAP 影響，用 wait()。 */
const GAP = 0.65;
const wait = ms => new Promise(r => setTimeout(r, pace(ms)));
const sleep = ms => wait(ms * GAP);
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* 在日記框（.diary-sheet 或 .rules-book）上播翻頁動畫。
   which = 'diary-flip'（一般翻頁）或 'diary-torn'（破爛的日記）；沒那張就用 diary-flip。
   動畫不停重播，不換回靜態日記；等 DIARY_FLIP_MS 後才結束，讓下一步按鈕在那之後出現。
   兩張動畫都沒有時，框裡是寫著「翻動中」的矩形。 */
async function flipDiary(box, which = 'diary-flip') {
  let src = await sharePicFound[which];
  if (!src && which !== 'diary-flip') { which = 'diary-flip'; src = await sharePicFound[which]; }
  if (src) {
    box.style.setProperty('--flip-now', `url("${src}?t=${Date.now()}")`); // 加 ?t= 讓動畫從第一格開始播
    const [w, h] = sharePicSize[which]; box.style.setProperty('--flip-ratio', `${w} / ${h}`);
  }
  box.classList.add('flipping');
  await wait(reducedMotion() ? 300 : DIARY_FLIP_MS);
}

/* 打字機：把文字一個字一個字打進 target，打完才結束。
   同一個 target 又開始打新的字時，舊的那段會停掉。空的文字直接顯示「還沒填」的框。 */
const typingRuns = new WeakMap();
async function typeText(target, value, field, speed = 45) {
  const run = {}; typingRuns.set(target, run);
  target.replaceChildren();
  if (blank(value) || reducedMotion()) { target.append(text(value, field)); return; }
  const chars = Array.from(String(value));
  for (let i = 0; i < chars.length; i++) {
    if (typingRuns.get(target) !== run) return;
    const ch = chars[i];
    target.append(ch === '\n' ? el('br') : ch);
    await wait(speed); // 打字速度不跟著 GAP 變
  }
}

/* ---------- 進度（存在玩家自己的瀏覽器） ---------- */
const KEY_PROGRESS = 'iaukuai-progress', KEY_TRIP = 'iaukuai-trip', KEY_LEVEL = 'iaukuai-level', KEY_DEMO = 'iaukuai-demo';
/* 這一趟（遺物、擲筊、答題）存在 sessionStorage：重新整理還在，關掉分頁就清空。
   收服的妖怪、銅錢、圖卡和日記存在 localStorage，關掉瀏覽器也還在。 */
const tripStore = sessionStorage;
/* 展示模式：網址帶 ?demo=all 進來，這個分頁當作 14 隻都收服（之後換頁不用再帶參數）。
   進度改存在這個分頁（sessionStorage），關掉分頁就結束，玩家原本的紀錄不動。
   第一次進來先寫好全部收服的進度，再拿掉 demo 參數（其他參數留著）重新載入一次；載入前畫面先藏起來，不會閃一下原本的進度 */
const isDemo = () => tripStore.getItem(KEY_DEMO) === '1';
const progressStore = () => isDemo() ? tripStore : localStorage;
if (new URLSearchParams(location.search).get('demo') === 'all') {
  tripStore.setItem(KEY_DEMO, '1');
  document.documentElement.style.visibility = 'hidden';
  loadList().then(l => {
    tripStore.setItem(KEY_PROGRESS, JSON.stringify({ captured: l.map(y => y.id) }));
    const u = new URL(location.href); u.searchParams.delete('demo');
    location.replace(u);
  }).catch(() => { document.documentElement.style.visibility = ''; }); // 名單讀不到：照常顯示，讓頁面自己的錯誤訊息看得到
}
function getProgress() {
  try {
    const captured = JSON.parse(progressStore().getItem(KEY_PROGRESS))?.captured;
    return { captured: Array.isArray(captured) ? captured : [] };
  } catch { return { captured: [] }; }
}
const saveProgress = p => progressStore().setItem(KEY_PROGRESS, JSON.stringify(p));
/* 清除紀錄；展示模式只結束展示（清掉這個分頁的進度），不動玩家原本的紀錄 */
function resetAll() {
  if (isDemo()) [KEY_DEMO, KEY_PROGRESS].forEach(k => tripStore.removeItem(k));
  else localStorage.removeItem(KEY_PROGRESS);
  [KEY_TRIP, KEY_LEVEL].forEach(k => tripStore.removeItem(k));
}
function getTrip() { try { return JSON.parse(tripStore.getItem(KEY_TRIP)); } catch (e) { return null; } }
const saveTrip = t => tripStore.setItem(KEY_TRIP, JSON.stringify(t));
const clearTrip = () => tripStore.removeItem(KEY_TRIP);
/* 左上的註記：再玩一次（已收服的妖怪純玩）和展示模式都標著，提醒不會改變紀錄。展示模式每一頁都標，關卡裡不再另標「再玩一次」 */
function replayNote(on) {
  const note = document.getElementById('replay-note');
  if (!on && !isDemo()) return note?.remove();
  if (!note) document.body.append(el('p', { class: 'replay-note', id: 'replay-note' }, isDemo() ? '展示模式（不改變紀錄）' : '再玩一次（不改變紀錄）'));
}
/* 離開這一趟前先跳的彈窗；lose = 這一趟的進度會不會作廢（會的話多一句提醒），place = 要去哪 */
const askLeave = (lose = true, place = '地圖頁') => ask(el('div', {}, el('h2', {}, `要回${place}嗎？`),
  lose ? el('p', {}, '這一趟的進度都會作廢') : null), { yes: `回${place}`, no: '留下來' });

/* ---------- 建立畫面元素 ---------- */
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
const pageOf = {}, pageNo = n => n ? el('span', { class: 'page-no' }, `日記第 ${n} 頁`) : null;
const lastYokaiPage = () => Math.max(0, ...Object.values(pageOf)) || 14; // 阿嬤的體悟接在這頁後面
/* 找回的妖怪日記頁，整頁都是阿嬤寫的：
   好妖、中立 = 上面是原本塗抹過、一直看得到的那段（規則段落，紙色深、留著淡淡墨漬）＋ 下面是這次找回的「和阿嬤的故事」（紙色亮）；
   壞妖整頁被撕掉，整頁都是找回的 */
const yokaiPage = (d, heading) => diaryPage(pageNo(pageOf[d.id]), heading,
  d.faction !== 'bad' && d.ruleText ? el('div', { class: 'page-old' }, el('p', {}, diaryText(d.ruleText))) : null,
  el('div', { class: 'page-new' }, diaryArt(d), el('p', {}, diaryText(d.grandmaStory, 'grandmaStory'))));
/* 日記插畫（客製化，不是每隻都有）：夾在找回的故事上面，點一下放大。
   依序找 img/diary.webp、diary-2.webp、diary-3.webp，讀得到一張才找下一張，多張並排；
   一張都沒有就什麼都不放，也不借範例妖怪的圖 */
const DIARY_ART = ['diary.webp', 'diary-2.webp', 'diary-3.webp'];
function diaryArt(d) {
  const box = el('div', { class: 'diary-arts hidden' });
  const next = i => {
    if (i >= DIARY_ART.length) return;
    const art = new Image(); art.alt = `${d.name || ''}的插畫`;
    art.addEventListener('load', () => {
      box.append(zoomable(el('figure', { class: 'diary-art' }, art), art.alt,
        () => el('figure', { class: 'diary-art big' }, el('img', { src: art.src, alt: art.alt }))));
      box.classList.remove('hidden');
      next(i + 1);
    });
    art.src = yokaiImage(d.id, DIARY_ART[i]);
  };
  next(0);
  return box;
}

/* 點一下（或按 Enter、空白鍵）放大：node 變成可以按的，按了跳出 big() 做的大圖（彈窗透明，只用叉叉或 Esc 關） */
function zoomable(node, label, big) {
  node.classList.add('zoomable'); node.tabIndex = 0;
  node.setAttribute('role', 'button'); node.setAttribute('aria-label', `${label}，點一下放大`);
  const zoom = () => popup(big(), { button: null });
  node.addEventListener('click', zoom);
  node.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); zoom(); } });
  return node;
}

/* 阿嬤的照片：老年（share-img/grandma-old.webp）= 開場從抽屜飄出來那張；
   年輕（share-img/grandma-young.webp）和老年兩張並排夾在最後那封信的最上面（收回全部銅錢才有）。
   照片下方的白邊寫著年份。點一下（或按 Enter）跳出放大的照片。沒有圖時是一個空的相框。 */
const GRANDMA_PHOTOS = { old: ['share-img/grandma-old.webp', '阿嬤的照片', '2020'], young: ['share-img/grandma-young.webp', '年輕時的阿嬤', '1978'] };
function grandmaPhoto(age = 'old', big = false) {
  const [src, label, year] = GRANDMA_PHOTOS[age];
  const f = el('figure', { class: `grandma-photo${big ? ' big' : ''}`, role: 'img', 'aria-label': `${label}（${year}）` },
    el('span', { class: 'photo-year', 'aria-hidden': 'true' }, year));
  if (!big) zoomable(f, `${label}（${year}）`, () => grandmaPhoto(age, true));
  const img = new Image();
  f.ready = new Promise(done => { // 圖讀好（或讀不到）才結束：結局飛出來的照片要等它，不然複製到的是空框
    img.onload = () => { f.style.backgroundImage = `url("${src}")`; f.classList.add('has-img'); done(); };
    img.onerror = done;
  });
  img.src = src;
  return f;
}
/* 阿嬤故事的一頁：只有阿嬤寫的內文，不放標題（grandma.json 的 title 不顯示）；最後一封信夾著年輕和老年的照片 */
function grandmaPage(grandma, s) {
  const page = diaryPage(pageNo(lastYokaiPage() + grandma.stories.indexOf(s) + 1), el('p', {}, diaryText(s.text)));
  if (s === grandma.stories.at(-1)) page.querySelector('.diary-mask').prepend(el('div', { class: 'grandma-photos' }, grandmaPhoto('young'), grandmaPhoto('old')));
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

/* Popup：右上有叉叉（捲到哪都看得到），效果跟最下面的按鈕一樣；Esc 也可以關。button: null = 最下面不放按鈕，只用叉叉關。
   內容裡有 .popup-ok-slot 的話，按鈕放在那個位置（例如規則日記的通則下面），不放最下面 */
function popup(content, { button = '知道了' } = {}) {
  return new Promise(done => {
    let closed = false;
    const close = () => {
      if (closed) return; closed = true;
      document.removeEventListener('keydown', onKey);
      mask.classList.remove('show'); setTimeout(() => mask.remove(), 250); done();
    };
    const onKey = e => { if (e.key === 'Escape' && mask === [...document.querySelectorAll('.mask')].at(-1)) close(); };
    const ok = button ? el('button', { class: 'btn primary popup-ok', onclick: close }, button) : null;
    const slot = ok && content.querySelector?.('.popup-ok-slot');
    if (slot) slot.replaceWith(ok);
    const mask = el('div', { class: 'mask' }, el('div', { class: 'popup', role: 'dialog' },
      el('button', { class: 'popup-x', 'aria-label': '關閉', onclick: close }, '✕'),
      content, slot ? null : ok));
    document.addEventListener('keydown', onKey);
    document.body.append(mask);
    requestAnimationFrame(() => mask.classList.add('show'));
  });
}

/* 是／否彈窗：玩家選「是」回傳 true */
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

/* 右上「清除紀錄」：問過再清掉全部紀錄（收服、銅錢、圖卡、日記、這一趟），回到開場；展示模式則是結束展示 */
async function clearRecord() {
  const ok = await ask(isDemo()
    ? el('div', {}, el('h2', {}, '要結束展示模式嗎？'), el('p', {}, '你原本的紀錄不會改變。'))
    : el('div', {}, el('h2', {}, '要清除紀錄嗎？'), el('p', {}, '所有紀錄都會清除，清除後救不回來。')),
    { yes: isDemo() ? '結束展示' : '清除紀錄', no: '取消' });
  if (ok) { resetAll(); location.href = 'index.html'; }
}

/* 開關（加快、音效）：滑動鈕＋ON／OFF 字樣；狀態記在 aria-checked，CSS 依它換樣式 */
const switchParts = () => [el('span', { class: 'sound-switch', 'aria-hidden': 'true' }), el('span', { class: 'switch-state', 'aria-hidden': 'true' })];
function setSwitch(b, on) {
  b.setAttribute('aria-checked', String(on));
  b.querySelector('.switch-state').textContent = on ? 'ON' : 'OFF';
}

/* 右下角：「加快」滑動開關＋「地圖頁」按鈕（map: 按下去要做的事；null = 不放這顆。id="return-map"，地圖頁在選妖怪那步把它藏起來）。
   skip = 給了就多一顆 SKIP（一開始藏著，id="skip"；地圖頁的遺物、擲筊用來跳過這一頁） */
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
  const skipBtn = skip ? el('button', { class: 'btn small skip hidden', id: 'skip', onclick: skip }, 'SKIP') : null;
  const box = el('div', { class: 'corner', id: 'corner' }, fast, skipBtn,
    map ? el('button', { class: 'btn small return-map', id: 'return-map', onclick: map }, '地圖頁', el('span', { 'aria-hidden': 'true' }, '›')) : null);
  document.body.append(box);
  /* 右下角按鈕的高度存成 --corner-h：手機上左下的好感／反感列疊在它上面，不會被擋住 */
  new ResizeObserver(() => document.documentElement.style.setProperty('--corner-h', `${box.offsetHeight}px`)).observe(box);
  return box;
}

/* 上方工具列和右下角按鈕。map = 右下「地圖頁」按鈕按下去要做的事（關卡、遺物、擲筊、規則會先問；開場直接去地圖） */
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
  if (isDemo()) replayNote(true);
  /* 工具列的高度（手機會變兩行）存成 --topbar-h，讓黏在它下面的東西（執念力場的命數條）知道要停在哪 */
  const bar = document.querySelector('.topbar');
  new ResizeObserver(() => document.documentElement.style.setProperty('--topbar-h', `${bar.offsetHeight}px`)).observe(bar);
}

/* 音效檔放在 share-sound/，沒有的檔案就不播。
   背景音樂（循環播放）：bgm-home.mp3 = 開場到地圖（主畫面音樂_2）、bgm-yokai.mp3 = 進關卡遇妖（遇妖音樂_1）、
   bgm-battle.mp3 = 壞妖的執念力場，含結算、商店、戰鬥（遇妖音樂_3）。
   click.mp3 = 按按鈕、jiaobei.mp3 = 擲筊、wrong.mp3 = 違反規則、capture.mp3 = 收服。
   「音效」開關一次開關全部，記在瀏覽器裡。 */
const SOUND_DIR = 'share-sound/';
const SOUND_KEY = 'iaukuai-sound';
const soundOn = () => localStorage.getItem(SOUND_KEY) === '1';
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
  const b = el('button', { class: 'tool sound', role: 'switch', 'aria-label': '音效' },
    '音效', ...switchParts());
  const set = on => { localStorage.setItem(SOUND_KEY, on ? '1' : '0'); setSwitch(b, on); if (on) playBgm(); else bgm.pause(); };
  b.addEventListener('click', () => set(!soundOn()));
  setSwitch(b, soundOn());
  if (soundOn()) document.addEventListener('pointerdown', playBgm, { once: true }); // 瀏覽器要等玩家點過畫面才肯播
  return b;
}

/* 卡冊彈窗：每隻妖怪一格，收服的才點得開完整圖卡 */
async function openCards(shared) {
  const p = getProgress();
  const grid = el('div', { class: 'card-grid' });
  for (const y of shared.list) {
    const got = p.captured.includes(y.id);
    grid.append(got
      ? el('button', { class: 'card-slot', onclick: async () => {
          try { const d = await loadPlayableYokai(y.id); popup(el('div', { class: 'card-pop' }, drawCard(d, y.id)), { button: null }); } catch (e) { popup(el('p', {}, e.message)); }
        } }, img(`${yokaiDir(y.id)}img/q.webp`, { cls: 'slot-q', placeholder: '圖卡' }), el('b', {}, y.name))
      : el('div', { class: 'card-slot locked', 'aria-hidden': 'true' }));
  }
  return popup(el('div', { class: 'cards-pop' }, el('h2', {}, '妖怪卡冊'),
    grid), { button: '關閉' });
}

/* 妖怪圖卡（收服畫面、卡冊共用），點一下翻面。
   背面每一段太長（超過 MORE_AT 個字）就先只露出幾行，下面一顆「閱讀更多」，按了在背面展開（不會翻面） */
const MORE_AT = 90;
function drawCard(d, id) {
  const c = d.card || {};
  const q = v => blank(v) ? el('span', { class: 'unknown' }, '？') : text(v);
  const front = el('div', { class: 'face front' },
    img(`${yokaiDir(id)}img/q.webp`, { cls: 'card-pic', alt: d.name, placeholder: '圖卡插圖' }),
    el('h3', { class: 'card-name' }, d.name),
    /* 地點和 MBTI 寫在同一列（放在上面會被彈窗的叉叉擋住）；圖卡不寫好妖／中立／壞妖 */
    el('p', { class: 'card-place' }, el('span', {}, d.place), el('span', { class: 'mbti' }, q(c.mbti))),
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
async function capturedPages(list) {
  const { captured } = getProgress();
  return (await Promise.all(list.filter(y => captured.includes(y.id)).map(y => loadPlayableYokai(y.id).catch(() => null)))).filter(Boolean);
}
/* 日記頁太長時：先露出幾行，下面一顆「閱讀更多」，按了才展開。
   頁面要顯示出來才量得到高度，所以每次翻到這頁（check）、頁裡的插畫讀好時都重新量一次 */
function readMore(page) {
  const more = el('button', { class: 'read-more diary-more hidden', 'aria-expanded': 'false' }, '閱讀更多');
  more.addEventListener('click', () => {
    const open = page.classList.toggle('clamped') === false;
    more.textContent = open ? '收起' : '閱讀更多';
    more.setAttribute('aria-expanded', String(open));
  });
  const check = () => {
    if (more.getAttribute('aria-expanded') === 'true' || !page.isConnected) return;
    page.classList.add('clamped');
    const mask = page.querySelector('.diary-mask');
    const long = mask.scrollHeight > mask.clientHeight + 2;
    page.classList.toggle('clamped', long); more.classList.toggle('hidden', !long);
  };
  page.addEventListener('load', check, true); // 插畫讀好，頁面變高
  return { node: el('div', { class: 'diary-leaf' }, page, more), check };
}
/* 翻頁：一次只看一頁，上面「‹ 日記第 N 頁 ›」左右切換。leaves = [{ no: 頁碼, page }]，start = 一開始翻在第幾張 */
function pager(leaves, start = 0) {
  const items = leaves.map(({ no, page }) => ({ no, ...readMore(page) }));
  let at = 0;
  const label = el('span', { class: 'pager-no' });
  const prev = el('button', { class: 'pager-btn', 'aria-label': '上一頁', onclick: () => turn(at - 1) }, '‹');
  const next = el('button', { class: 'pager-btn', 'aria-label': '下一頁', onclick: () => turn(at + 1) }, '›');
  function turn(i) {
    at = Math.max(0, Math.min(i, items.length - 1));
    items.forEach((it, k) => it.node.classList.toggle('hidden', k !== at));
    label.textContent = `日記第 ${items[at].no} 頁`;
    prev.disabled = at === 0; next.disabled = at === items.length - 1;
    requestAnimationFrame(items[at].check);
  }
  const box = el('div', { class: 'pager' }, el('div', { class: 'pager-nav' }, prev, label, next), ...items.map(it => it.node));
  turn(start);
  return box;
}
/* 還翻不開的阿嬤那頁：黏在一起，寫著懸念文字 */
const STUCK_MORE = '這一頁跟前一頁黏在一起，翻不開。';
const stuckPage = (no, line) => el('div', { class: 'diary-box diary-page stuck' }, el('div', { class: 'diary-mask' }, pageNo(no), el('p', {}, text(line))));
/* 日記左右對開（日記彈窗、結局共用），兩邊各自翻頁：
   左邊阿嬤的體悟（接在妖怪頁後面，第 15–17 頁）：銅錢夠了的才讀得到，一開始翻在最新解鎖的那頁。
     還翻不開的頁：第一張寫上一頁的 hint（一頁都還沒解鎖就寫 ending.notEnough），後面的寫 STUCK_MORE。
   右邊收服的妖怪們（照頁碼排）：一開始翻在 startId 那隻（沒給就第一頁）；一隻都沒有就寫 emptyRight */
function diarySpread(grandma, coins, pages, { emptyRight = '還沒有找回妖怪的日記頁。', startId = null } = {}) {
  const base = lastYokaiPage();
  const open = grandma.stories.filter(s => coins >= s.coins).length;
  const grandmaLeaves = grandma.stories.map((s, i) => ({ no: base + i + 1,
    page: coins >= s.coins ? grandmaPage(grandma, s)
      : stuckPage(base + i + 1, i === open ? grandma.stories[i - 1]?.hint || grandma.ending.notEnough : STUCK_MORE) }));
  const sorted = [...pages].sort((a, b) => (pageOf[a.id] || 0) - (pageOf[b.id] || 0));
  const left = el('div', {}, el('h3', {}, '阿嬤的體悟'), pager(grandmaLeaves, open - 1));
  const right = el('div', {}, el('h3', {}, '阿嬤和妖怪們'), sorted.length
    ? pager(sorted.map(d => ({ no: pageOf[d.id], page: yokaiPage(d, el('h4', {}, d.name)) })), sorted.findIndex(d => d.id === startId))
    : el('p', { class: 'empty-note' }, emptyRight));
  return el('div', { class: 'diary-spread' }, left, right);
}

/* 日記彈窗：右邊一開始翻在最近收服的那隻 */
async function openDiary({ grandma, list }) {
  const p = getProgress(), pages = await capturedPages(list);
  const body = el('div', { class: 'diary-pop' }, el('h2', {}, '阿嬤的日記'),
    diarySpread(grandma, p.captured.length, pages, { startId: p.captured.at(-1) }));
  return popup(body, { button: '闔上日記' });
}
