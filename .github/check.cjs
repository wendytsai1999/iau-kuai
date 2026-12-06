/* Data check: run locally before pushing — node .github/check.cjs
   Format problems → exit code 1. Unfilled fields and missing images → reported only. */
const fs = require('fs');
const path = require('path');
const Rules = require('../js/rules.js');

/* ---------- format rules for one yokai json (only this check uses them) ---------- */
const { norm, isTodo, KEYS, FACTION_ZH, TYPE_ZH } = Rules;
const FACTIONS = ['good', 'neutral', 'bad'];
const OPTION_TYPES = ['understand', 'amuse', 'offend', 'break-general', 'break-special'];
const STATS = ['resentment', 'illusion', 'ferocity', 'elusiveness', 'cultivation'];
const ABC = ['A', 'B', 'C', 'D', 'E', 'F'];
/* every yokai folder has these image files in img/ (fixed names) */
const IMAGES = ['full.webp', 'q.webp', 'bg-q1.webp', 'bg-q2.webp', 'bg-q3.webp', 'bg-battle.webp', 'item-main.webp', 'item-good.webp', 'trace.webp'];
const ZH = Object.fromEntries(Object.entries(KEYS).map(([z, e]) => [e, z]));
const zhOf = (o, v) => (Object.entries(o).find(([, e]) => e === v) || [v])[0];
const hasText = v => typeof v === 'string' && v.trim() !== '';
/* 還沒填：空的、null 或「待補…」（內容改由試算表收集，json 裡沒填的就留空） */
const isBlank = v => v === null || (typeof v === 'string' && (v.trim() === '' || isTodo(v)));

/* how many fields are still unfilled（「場景」、選項的「妖怪反應」、圖卡的「文化脈絡」可以空著，不算） */
function countUnfilled(v, key = '', inOption = false) {
  if (v === null || typeof v === 'string') return isBlank(v) && !(key === '場景' || key === '文化脈絡' || (inOption && key === '妖怪反應')) ? 1 : 0;
  if (Array.isArray(v)) return v.reduce((n, x) => n + countUnfilled(x, key), 0);
  if (v && typeof v === 'object') return Object.keys(v).reduce((n, k) => n + countUnfilled(v[k], k, '回答' in v), 0);
  return 0;
}

/* Check one yokai. Returns { errors, todos } */
function checkYokai(raw) {
  const errors = [];
  const err = s => errors.push(s);
  const need = (v, name) => { if (v === undefined) err(`少了「${name}」`); else if (!isBlank(v) && typeof v !== 'string') err(`「${name}」要是文字`); }; // 空的算「還沒填」，不算格式錯誤
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { errors: ['檔案內容要用 { } 包起來'], unfilled: 0 };
  const d = norm(raw);
  const eng = Object.keys(raw).filter(k => ZH[k]);
  if (FACTIONS.includes(raw['陣營'])) err(`「陣營」要寫中文，請改成「${zhOf(FACTION_ZH, raw["陣營"])}」`);
  (Array.isArray(raw['對話']) ? raw['對話'] : []).forEach((q, i) => (q && Array.isArray(q['選項']) ? q['選項'] : []).forEach((o, j) => {
    if (o && OPTION_TYPES.includes(o['類型'])) err(`對話第 ${i + 1} 題 › 選項 ${ABC[j]} 的類型要寫中文，請改成「${zhOf(TYPE_ZH, o["類型"])}」`);
  }));
  if (eng.length) err(`欄位名稱要用中文：${eng.map(k => `${k} 要改成 ${ZH[k]}`).join('、')}`);

  need(d.name, '名字');
  need(d.place, '地點');
  if (!isBlank(d.faction) && !FACTIONS.includes(d.faction)) err(`「陣營」只能填 ${Object.keys(FACTION_ZH).join('、')}，現在是「${d.faction}」`);
  need(d.legend, '傳說');
  need(d.obsession, '執念');

  need(d.trace, '阿嬤的痕跡');
  if (!Array.isArray(d.rules) || d.rules.length !== 2) err('「專屬規則」要剛好 2 條');

  const dlg = d.dialogue;
  if (!Array.isArray(dlg) || dlg.length !== 3) err('「對話」要剛好 3 題');
  (Array.isArray(dlg) ? dlg : []).forEach((q, i) => {
    const qn = `對話第 ${i + 1} 題`;
    q = q || {};
    need(q.says, `${qn} › 妖怪說`);
    if (!Array.isArray(q.options) || q.options.length !== 3) { err(`${qn}要剛好 3 個選項`); return; }
    let hasUnderstand = false;
    q.options.forEach((o, j) => {
      const on = `${qn} › 選項 ${ABC[j]}`;
      o = o || {};
      need(o.text, `${on} › 回答`);
      if (!isBlank(o.type) && !OPTION_TYPES.includes(o.type)) err(`${on} 的類型寫成「${o.type}」，只能填 ${Object.keys(TYPE_ZH).join('、')}`);
      if (o.type === 'understand') hasUnderstand = true;
    });
    if (!hasUnderstand && q.options.every(o => o && !isBlank(o.type))) err(`${qn}一定要有一個類型是「理解」的選項`);
  });
  /* 陣營揭露：選第 1 或第 2 題，那一題三個選項的妖怪反應都要寫 */
  if (d.revealQ === undefined) err('少了「揭露陣營」');
  else if (!isBlank(d.revealQ)) {
    if (![1, 2].includes(d.revealQ)) err(`「揭露陣營」只能填 1 或 2，現在是「${d.revealQ}」`);
    else if (Array.isArray(dlg)) (dlg[d.revealQ - 1]?.options || []).forEach((o, j) => { if (!hasText(o?.reply)) err(`第 ${d.revealQ} 題是揭露陣營的題目，選項 ${ABC[j]} 的「妖怪反應」不能空著`); });
  }

  need(d.review, '故事複習');
  const b = d.battle || {};
  if (!d.battle) err('少了「決戰」');
  if (!Array.isArray(b.lines) || b.lines.length !== 3) err('「決戰 › 三句話」要剛好 3 句');
  ['itemMain', 'itemGood'].forEach(k => {
    const it = b[k];
    if (!it || typeof it !== 'object') err(`少了「決戰 › ${ZH[k]}」`);
    else { need(it.name, `決戰 › ${ZH[k]} › 名字`); need(it.reply, `決戰 › ${ZH[k]} › 妖怪反應`); }
  });
  ['uselessReply', 'emptyReply', 'grandmaWords', 'grandmaReply'].forEach(k => need(b[k], `決戰 › ${ZH[k]}`));
  need(d.grandmaStory, '和阿嬤的故事');

  const c = d.card || {};
  if (!d.card) err('少了「圖卡」');
  if (hasText(c.mbti) && !isTodo(c.mbti) && !/^[EI][NS][TF][JP]$/i.test(c.mbti.trim())) err(`「圖卡 › MBTI」要是四個字母，例如 INFJ，現在是「${c.mbti}」`);
  const st = c.stats || {};
  STATS.forEach(k => {
    const v = st[k];
    if (v === undefined) err(`「圖卡 › 能力值」少了「${ZH[k]}」`);
    else if (!isBlank(v) && !(typeof v === 'number' && v >= 0 && v <= 100)) err(`「圖卡 › 能力值 › ${ZH[k]}」要是 0 到 100 的數字（不要加引號），現在是「${v}」`);
  });

  return { errors, unfilled: countUnfilled(raw) };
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
    res = checkYokai(r.data);
    res.errors.forEach(e => probs.push(`${y.id}.json：${e}`));
  }
  /* images: the game only reads .webp (static) with these exact names; PNG/JPG must be converted first */
  const imgDir = path.join(ROOT, 'iau-kuai', y.id, 'img');
  const have = fs.existsSync(imgDir) ? fs.readdirSync(imgDir).filter(f => !f.startsWith('.')) : [];
  for (const f of have) {
    if (IMAGES.includes(f)) {
      const kb = Math.round(fs.statSync(path.join(imgDir, f)).size / 1024);
      if (kb > 500) warns.push(`- ⚠️ ${y.name}：${f} 有 ${kb} KB，超過 500 KB`);
    } else probs.push(`img/ 裡的 ${f} 遊戲讀不到（要轉成 webp，檔名要是 ${IMAGES.join('、')} 其中一個）`);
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
