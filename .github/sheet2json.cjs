/* 試算表 → 妖怪 json：把「資料填寫表」的內容寫進 iau-kuai/<id>/<id>.json 和 data/settings.json 的通則。
   用法：
     1. Google 試算表 → 檔案 → 下載 → Microsoft Excel (.xlsx)
     2. 第一次用先裝套件：npm install
     3. node .github/sheet2json.cjs <下載的 .xlsx>
     4. 跑資料檢查：node .github/check.cjs

   試算表的格式：
     - 「通則」分頁：A 欄一格一條通則，寫進 data/settings.json 的 generalRules。
     - 每隻妖怪一個分頁：A 欄「代號」是 json 的欄位路徑（例如 對話.0.選項.1.回答，數字從 0 開始），D 欄是內容。
       用分頁名稱對 data/list.json 的 name（「貓將軍/貓妖」這種有斜線的名字，對其中一個就算）。
     - 「頁碼」「陣營」兩列以試算表為準，跟 data/list.json 不一樣就改 list.json。
       陣營改了，json 的欄位也要換成新陣營的格式：先照同陣營示範妖怪的格式建一份空白的，再填入試算表的內容。
     - A 欄空白、但 C 欄是「文化脈絡」或「補充說明」的列，寫進 圖卡.文化脈絡／圖卡.補充說明。
     - 不寫進 json 的列：「頁碼」（寫進 data/list.json）、「圖.」開頭的圖片說明、沒有代號的列。

   寫入規則：
     - 試算表是空白、json 已經有內容的欄位，保留 json 的內容並列在報告裡（要清空請直接改 json）。
     - 「違反第幾條」寫成數字，其他都寫成文字（頭尾的空白和換行會去掉）。 */
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

const ROOT = path.join(__dirname, '..');
const CARD_LABELS = ['文化脈絡', '補充說明'];

const file = process.argv[2];
if (!file) { console.log('用法：node .github/sheet2json.cjs <試算表.xlsx>'); process.exit(1); }

const wb = XLSX.readFile(file);
const LIST_PATH = path.join(ROOT, 'data/list.json');
let listText = fs.readFileSync(LIST_PATH, 'utf8');
const list = JSON.parse(listText).yokai;
/* 每個陣營的示範妖怪（js/share.js 的 SAMPLES）：陣營改了就照它的欄位格式重建 json */
const SAMPLE_OF = { '好妖': 'maoyao', '中立': 'hongyi-xiaonuhai', '壞妖': 'yushan-xiaofeixia' };
const readJson = id => JSON.parse(fs.readFileSync(path.join(ROOT, 'iau-kuai', id, `${id}.json`), 'utf8'));
const blankCopy = v => Array.isArray(v) ? v.map(blankCopy)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, blankCopy(x)]))
  : typeof v === 'string' ? '' : undefined; // 數字（違反第幾條）不留，試算表有填才寫
/* 只改 list.json 裡這隻那一行的某個欄位，其他排版不動 */
function setListField(y, key, value) {
  const line = listText.split('\n').find(l => l.includes(`"id": "${y.id}"`));
  const next = line.replace(new RegExp(`("${key}":\\s*)("[^"]*"|\\d+)`), (_, a) => a + JSON.stringify(value));
  listText = listText.replace(line, next); y[key] = value;
}
const rowsOf = sheet => XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header: 1, defval: '' });
const cell = v => String(v).trim();
const report = [];

/* 通則：只換 settings.json 裡 generalRules 那一段，其他排版不動 */
if (wb.SheetNames.includes('通則')) {
  const rules = rowsOf('通則').map(r => cell(r[0])).filter(Boolean);
  const p = path.join(ROOT, 'data/settings.json');
  const s = fs.readFileSync(p, 'utf8');
  const block = `"generalRules": [\n${rules.map(r => `    ${JSON.stringify(r)}`).join(',\n')}\n  ]`;
  const next = s.replace(/"generalRules":\s*\[[\s\S]*?\]/, block);
  if (rules.length && next !== s) { fs.writeFileSync(p, next); report.push(`通則：更新為 ${rules.length} 條`); }
  else report.push('通則：沒有變動');
}

/* 照代號（例如 對話.0.選項.1.回答）找到 json 裡的位置，沒有的層會建起來 */
function parentOf(data, keys) {
  let o = data;
  for (const k of keys) { if (o[k] === undefined) o[k] = {}; o = o[k]; }
  return o;
}

for (const sheet of wb.SheetNames.filter(n => n !== '通則')) {
  const rows = rowsOf(sheet);
  const y = list.find(i => i.name === sheet || i.name.split('/').includes(sheet));
  if (!y) { report.push(`⚠️ 分頁「${sheet}」對不到 data/list.json 裡的妖怪名字，略過`); continue; }
  const valueOf = code => cell((rows.find(r => cell(r[0]) === code) || [])[3] ?? '');
  const notes = [];

  const page = Number(valueOf('頁碼'));
  if (page && page !== y.page) { notes.push(`頁碼 ${y.page} → ${page}`); setListField(y, 'page', page); }

  const jsonPath = path.join(ROOT, 'iau-kuai', y.id, `${y.id}.json`);
  let data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  let changed = 0;
  const faction = valueOf('陣營');
  if (SAMPLE_OF[faction] && faction !== y.faction) {
    notes.push(`陣營 ${y.faction} → ${faction}（json 換成${faction}的格式）`);
    setListField(y, 'faction', faction);
    if (SAMPLE_OF[faction] !== y.id) { data = blankCopy(readJson(SAMPLE_OF[faction])); changed++; }
  }
  const kept = [];

  for (const r of rows) {
    let code = cell(r[0]);
    const label = cell(r[2]);
    if (!code && CARD_LABELS.includes(label)) code = `圖卡.${label}`;
    if (!code || code === '代號' || code.startsWith('圖.')) continue;
    if (code === '頁碼') continue;

    const keys = code.split('.'), key = keys.pop();
    const parent = parentOf(data, keys);
    const raw = cell(r[3]);
    if (raw === '') {
      if (typeof parent[key] === 'string' && parent[key].trim() !== '') kept.push(code);
      continue;
    }
    const value = key === '違反第幾條' ? Number(raw) : raw;
    if (JSON.stringify(parent[key]) !== JSON.stringify(value)) { parent[key] = value; changed++; }
  }

  if (changed) fs.writeFileSync(jsonPath, JSON.stringify(data, null, 2) + '\n');
  report.push(`${y.name}：更新 ${changed} 欄` + (notes.length ? `；${notes.join('；')}` : '') + (kept.length ? `；試算表空白、保留 json 原本內容：${kept.join('、')}` : ''));
}

/* list.json 照頁碼重新排序（一隻一行） */
const lines = listText.split('\n'), rowIdx = lines.map((l, i) => /"id":/.test(l) ? i : -1).filter(i => i >= 0);
const sorted = rowIdx.map(i => lines[i].replace(/,\s*$/, ''))
  .sort((a, b) => Number(a.match(/"page":\s*(\d+)/)[1]) - Number(b.match(/"page":\s*(\d+)/)[1]));
rowIdx.forEach((li, k) => { lines[li] = sorted[k] + (k < sorted.length - 1 ? ',' : ''); });
const nextList = lines.join('\n');
if (nextList !== fs.readFileSync(LIST_PATH, 'utf8')) fs.writeFileSync(LIST_PATH, nextList);

console.log(report.join('\n'));
console.log('\n接著跑資料檢查：node .github/check.cjs');
