/* 資料檢查：推上去之前在自己電腦跑 node .github/check.cjs
   有格式問題 → 結束代碼 1；還沒填的欄位和缺圖只列出來，不算錯。 */
const fs = require('fs');
const path = require('path');
const Rules = require('../js/rules.js');

/* ---------- 一隻妖怪 json 的格式規則（只有資料檢查用） ---------- */
const { norm, blank, KEYS, FACTION_ZH, TYPE_ZH } = Rules;
const FACTIONS = ['good', 'neutral', 'bad'];
const OPTION_TYPES = ['understand', 'amuse', 'offend', 'break-general', 'break-special', 'correct', 'wrong'];
const ABC = ['A', 'B', 'C', 'D', 'E', 'F'];
/* 每個陣營一定要有的圖（img/ 裡的固定檔名） */
const IMAGES_BY = {
  good: ['full.webp', 'q.webp', 'bg-q1.webp'],
  neutral: ['full.webp', 'q.webp', 'bg-q1.webp'],
  bad: ['full.webp', 'q.webp', 'bg-q1.webp', 'bg-q2.webp', 'bg-q3.webp', 'bg-battle.webp', 'item-main.webp', 'item-good.webp']
};
/* 可以有、沒有也行的圖：trace.webp = 抵達畫面「阿嬤的痕跡」的圖（沒有就顯示寫著「阿嬤的痕跡」的框；中立沒有抵達畫面）；
   trace-back.webp = 阿嬤痕跡的背面（有這張，痕跡可以點一下翻面）；diary.webp、diary-2.webp、diary-3.webp = 日記頁裡故事上面的插畫（客製化，沒有就不顯示，多張並排）。
   json 的「立繪」指定的圖（例如 full-1 → full-1.webp）也算用得到，而且一定要有 */
const DIARY_ART = ['diary.webp', 'diary-2.webp', 'diary-3.webp'];
const OPTIONAL_BY = { good: ['trace.webp', 'trace-back.webp', ...DIARY_ART], neutral: DIARY_ART, bad: ['trace.webp', 'trace-back.webp', ...DIARY_ART] };
/* json 裡所有「立繪」指定的檔名（對話每一題、每個選項、決戰） */
const standFiles = d => [...(Array.isArray(d.dialogue) ? d.dialogue : []).flatMap(q => [q?.stand, ...(Array.isArray(q?.options) ? q.options : []).map(o => o?.stand)]), d.battle?.stand]
  .filter(v => typeof v === 'string' && v.trim()).map(v => `${v.trim().replace(/\.webp$/, '')}.webp`);
const ZH = Object.fromEntries(Object.entries(KEYS).map(([z, e]) => [e, z]));
const zhOf = (o, v) => (Object.entries(o).find(([, e]) => e === v) || [v])[0];
const hasText = v => typeof v === 'string' && v.trim() !== '';
/* 還沒填：空的或 null（內容由試算表收集，json 裡沒填的就留空） */
const isBlank = v => v !== undefined && blank(v);

/* 還沒填的欄位有幾個（「場景」、選項的「妖怪反應」、圖卡的「文化脈絡／補充說明」可以空著，不算） */
function countUnfilled(v, key = '', inOption = false) {
  if (v === null || typeof v === 'string') return isBlank(v) && !(key === '場景' || key === '文化脈絡' || key === '補充說明' || (inOption && key === '妖怪反應')) ? 1 : 0;
  if (Array.isArray(v)) return v.reduce((n, x) => n + countUnfilled(x, key), 0);
  if (v && typeof v === 'object') return Object.keys(v).reduce((n, k) => n + countUnfilled(v[k], k, '回答' in v), 0);
  return 0;
}

/* 每個陣營該有的欄位（json 的中文欄位名；多了或少了都算格式問題） */
const FIELDS = {
  good:    ['名字', '地點', '陣營', '阿嬤的痕跡', '規則段落', '對話', '阿嬤的話', '和阿嬤的故事', '圖卡'],
  neutral: ['名字', '地點', '陣營', '規則段落', '對話', '和阿嬤的故事', '圖卡'],
  bad:     ['名字', '地點', '陣營', '阿嬤的痕跡', '專屬規則', '對話', '故事複習', '決戰', '和阿嬤的故事', '圖卡']
};
const CARD_FIELDS = ['MBTI', '傳說', '文化脈絡', '補充說明', '出處']; // 「文化脈絡」「補充說明」兩欄都要有，內容可以空著（空的就不顯示）
const BATTLE_FIELDS = ['兩句話', '本命裝備', '有效裝備', '用錯裝備時'];
const BATTLE_OPTIONAL = ['立繪']; // 可以有、沒有也行

/* 檢查一隻妖怪。listFaction = data/list.json 寫的陣營（中文）。回傳 { errors 格式問題, unfilled 還沒填的數量 } */
function checkYokai(raw, listFaction) {
  const errors = [], notes = []; // notes：不算錯，列在「提醒」
  const err = s => errors.push(s);
  const need = (v, name) => { if (v === undefined) err(`少了「${name}」`); else if (!isBlank(v) && typeof v !== 'string') err(`「${name}」要是文字`); }; // 空的算「還沒填」，不算格式錯誤
  const exact = (have, want, where) => {
    want.filter(k => !have.includes(k)).forEach(k => err(`${where}少了「${k}」`));
    have.filter(k => !want.includes(k)).forEach(k => err(`${where}多了「${k}」（這個陣營不用這一欄，請刪掉）`));
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { errors: ['檔案內容要用 { } 包起來'], unfilled: 0 };
  const d = norm(raw);
  const zhFaction = raw['陣營'];
  const f = FACTION_ZH[zhFaction];
  if (!f) { err(`「陣營」只能填 ${Object.keys(FACTION_ZH).join('、')}，現在是「${zhFaction}」`); return { errors, unfilled: countUnfilled(raw) }; }
  if (listFaction !== zhFaction) err(`陣營對不起來：data/list.json 寫「${listFaction}」，這個檔案寫「${zhFaction}」`);
  exact(Object.keys(raw), FIELDS[f], '');
  if (raw['圖卡'] && typeof raw['圖卡'] === 'object') {
    exact(Object.keys(raw['圖卡']), CARD_FIELDS, '「圖卡」裡');
    ['文化脈絡', '補充說明'].forEach(k => { const v = raw['圖卡'][k]; if (v !== undefined && v !== null && typeof v !== 'string') err(`「圖卡 › ${k}」要是文字`); });
  }

  need(d.name, '名字'); need(d.place, '地點'); need((d.card || {}).legend, '圖卡 › 傳說'); need(d.grandmaStory, '和阿嬤的故事');
  if (f !== 'neutral') need(d.trace, '阿嬤的痕跡');
  const dlg = Array.isArray(d.dialogue) ? d.dialogue : [];
  const checkQ = (q, i, types, typeNames) => {
    const qn = `對話第 ${i + 1} 題`;
    q = q || {};
    need(q.says, `${qn} › 妖怪說`);
    if (!Array.isArray(q.options) || q.options.length !== 3) { err(`${qn}要剛好 3 個選項`); return []; }
    q.options.forEach((o, j) => {
      const on = `${qn} › 選項 ${ABC[j]}`;
      o = o || {};
      need(o.text, `${on} › 回答`);
      if (!isBlank(o.type) && !types.includes(o.type)) err(`${on} 的類型寫成「${zhOf(TYPE_ZH, o.type)}」，這個陣營只能填 ${typeNames}`);
    });
    return q.options.map(o => o && o.type);
  };

  if (f === 'good' || f === 'neutral') {
    need(d.ruleText, '規則段落');
    if (dlg.length !== 1) err('「對話」要剛好 1 題');
    dlg.slice(0, 1).forEach((q, i) => {
      const types = checkQ(q, i, ['correct', 'wrong'], '對、錯');
      if (types.length && types.every(t => !isBlank(t)) && types.filter(t => t === 'correct').length !== 1) err('對話第 1 題要剛好 1 個「對」的選項');
      (q?.options || []).forEach((o, j) => { if (o && o.reply === undefined) err(`對話第 1 題 › 選項 ${ABC[j]} 少了「妖怪反應」（對、錯都要有）`); });
    });
    if (f === 'good') need(d.grandmaWords, '阿嬤的話');
  } else {
    if (!Array.isArray(d.rules) || d.rules.length !== 2) err('「專屬規則」要剛好 2 條');
    if (dlg.length !== 3) err('「對話」要剛好 3 題');
    dlg.forEach((q, i) => {
      const types = checkQ(q, i, OPTION_TYPES.filter(t => t !== 'correct' && t !== 'wrong'), '理解、逗樂、冒犯、違反通則、違反專屬規則');
      if (types.length && types.every(t => !isBlank(t)) && !types.includes('understand')) notes.push(`對話第 ${i + 1} 題沒有「理解」的選項（還是打得贏，只是遺物「命盤」這題亮不出選項）`);
    });
    need(d.review, '故事複習');
    const bRaw = raw['決戰'];
    if (bRaw && typeof bRaw === 'object') exact(Object.keys(bRaw).filter(k => !BATTLE_OPTIONAL.includes(k)), BATTLE_FIELDS, '「決戰」裡');
    const b = d.battle || {};
    if (!Array.isArray(b.lines) || b.lines.length !== 2) err('「決戰 › 兩句話」要剛好 2 句');
    ['itemMain', 'itemGood'].forEach(k => {
      const it = b[k];
      if (it && typeof it === 'object') { need(it.name, `決戰 › ${ZH[k]} › 名字`); need(it.reply, `決戰 › ${ZH[k]} › 妖怪反應`); }
    });
    need(b.uselessReply, '決戰 › 用錯裝備時');
  }

  const c = d.card || {};
  if (hasText(c.mbti) && !/^[EI][NS][TF][JP]$/i.test(c.mbti.trim())) err(`「圖卡 › MBTI」要是四個字母，例如 INFJ，現在是「${c.mbti}」`);

  return { errors, notes, unfilled: countUnfilled(raw), stands: standFiles(d) };
}

const ROOT = path.join(__dirname, '..');
let errors = 0;
const w = s => console.log(s);
const read = rel => {
  const f = path.join(ROOT, rel);
  return fs.existsSync(f) ? Rules.parseJSON(fs.readFileSync(f, 'utf8')) : { error: '找不到檔案' };
};

w('## 尋妖資料檢查\n');
let list = [];
for (const f of ['data/settings.json', 'data/grandma.json', 'data/list.json']) {
  const r = read(f);
  if (r.error) { errors++; w(`- ❌ ${f} ${r.error}`); }
  else if (f.endsWith('list.json')) list = r.data.yokai || [];
}
const folders = fs.readdirSync(path.join(ROOT, 'iau-kuai'), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
for (const y of list) if (!folders.includes(y.id)) { errors++; w(`- ❌ list.json 裡有「${y.id}」，但 iau-kuai/ 裡沒有這個資料夾`); }
for (const f of folders) if (!list.some(y => y.id === f)) w(`- ⚠️ 資料夾「${f}」不在 data/list.json 裡，地圖上不會出現`);
/* 頁碼（page）：日記第幾頁，要是 1 開始的整數、不能重複 */
const pages = {};
for (const y of list) {
  if (!Number.isInteger(y.page) || y.page < 1) { errors++; w(`- ❌ list.json 的「${y.id}」頁碼（page）要寫 1 以上的整數`); continue; }
  if (pages[y.page]) { errors++; w(`- ❌ list.json 的「${y.id}」和「${pages[y.page]}」都是第 ${y.page} 頁`); }
  pages[y.page] = y.id;
}

w('\n| 妖怪 | 格式問題 | 還沒填的欄位 | 缺圖 |');
w('| --- | --- | --- | --- |');
const detail = [], warns = [];
for (const y of list.filter(y => folders.includes(y.id))) {
  const file = `iau-kuai/${y.id}/${y.id}.json`;
  const probs = [];
  const r = read(file);
  let res = null;
  if (r.error) probs.push(`${y.id}.json ${r.error}`);
  else {
    res = checkYokai(r.data, y.faction);
    res.errors.forEach(e => probs.push(`${y.id}.json：${e}`));
    (res.notes || []).forEach(n => warns.push(`- ⚠️ ${y.name}：${n}`));
  }
  /* 圖片：遊戲只讀固定檔名的 .webp；PNG、JPG 要先轉成 webp */
  const imgDir = path.join(ROOT, 'iau-kuai', y.id, 'img');
  const IMAGES = IMAGES_BY[FACTION_ZH[y.faction]] || IMAGES_BY.bad;
  const have = fs.existsSync(imgDir) ? fs.readdirSync(imgDir).filter(f => !f.startsWith('.')) : [];
  const stands = (res && res.stands || []).filter(f => f !== 'full.webp');
  stands.filter(f => !have.includes(f)).forEach(f => probs.push(`json 的「立繪」寫了 ${f.replace(/\.webp$/, '')}，但 img/ 裡沒有 ${f}`));
  for (const f of have) {
    if (IMAGES.includes(f) || stands.includes(f) || (OPTIONAL_BY[FACTION_ZH[y.faction]] || []).includes(f)) {
      const kb = Math.round(fs.statSync(path.join(imgDir, f)).size / 1024);
      if (kb > 500) warns.push(`- ⚠️ ${y.name}：${f} 有 ${kb} KB，超過 500 KB`);
    } else probs.push(`img/ 裡的 ${f} 用不到（${y.faction}只需要 ${IMAGES.join('、')}）`);
  }
  const missing = IMAGES.filter(f => !have.includes(f));
  errors += probs.length;
  w(`| ${y.name} | ${probs.length ? '❌ ' + probs.length : '✅'} | ${res ? (res.unfilled || '✅') : '—'} | ${missing.length || '✅'} |`);
  if (probs.length) detail.push(`**${y.name}**（iau-kuai/${y.id}/）\n` + probs.map(e => `- ❌ ${e}`).join('\n'));
}
if (detail.length) { w('\n### 要修的地方'); detail.forEach(d => w(d)); }
if (warns.length) { w('\n### 提醒'); warns.forEach(d => w(d)); }
w(errors ? `\n**有 ${errors} 個格式問題要修。**` : '\n**格式都正確。** 還沒填的欄位和缺圖可以之後再補。');
process.exit(errors ? 1 : 0);
