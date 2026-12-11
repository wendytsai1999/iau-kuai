/* 試算表 → 妖怪 json：把「資料填寫表」的內容寫進 iau-kuai/<id>/<id>.json 和 data/settings.json 的通則。
   用法：
     1. Google 試算表 → 檔案 → 下載 → Microsoft Excel (.xlsx)
     2. 第一次用先裝套件：npm install
     3. node .github/sheet2json.cjs <下載的 .xlsx>
     4. 跑資料檢查：node .github/check.cjs

   試算表的格式：
     - 「通則」分頁：A 欄一格一條通則，寫進 data/settings.json 的 generalRules。
     - 每隻妖怪一個分頁：A 欄「代號」是 json 的欄位路徑（例如 對話.0.選項.1.回答，數字從 0 開始），D 欄是內容。
       用「頁碼」那一列對到 data/list.json 的 page；沒有頁碼就用分頁名稱對 list.json 的 name。
     - A 欄空白、但 C 欄是「文化脈絡」或「補充說明」的列，寫進 圖卡.文化脈絡／圖卡.補充說明。
     - 不寫進 json 的列：「頁碼」（遊戲的頁碼在 data/list.json，這裡只核對）、「圖.」開頭的圖片說明、沒有代號的列。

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
const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/list.json'), 'utf8')).yokai;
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
  const pageRow = rows.find(r => cell(r[0]) === '頁碼');
  const y = list.find(i => pageRow && i.page === Number(pageRow[3])) || list.find(i => i.name === sheet);
  if (!y) { report.push(`⚠️ 分頁「${sheet}」對不到 data/list.json 裡的妖怪（頁碼或名字），略過`); continue; }

  const jsonPath = path.join(ROOT, 'iau-kuai', y.id, `${y.id}.json`);
  const data = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
  const kept = [];
  let changed = 0;

  for (const r of rows) {
    let code = cell(r[0]);
    const label = cell(r[2]);
    if (!code && CARD_LABELS.includes(label)) code = `圖卡.${label}`;
    if (!code || code === '代號' || code.startsWith('圖.')) continue;
    if (code === '頁碼') {
      if (Number(r[3]) !== y.page) report.push(`⚠️ ${sheet}：試算表的頁碼 ${r[3]} 跟 data/list.json 的 ${y.page} 不一樣`);
      continue;
    }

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
  report.push(`${y.name}：更新 ${changed} 欄` + (kept.length ? `；試算表空白、保留 json 原本內容：${kept.join('、')}` : ''));
}

console.log(report.join('\n'));
console.log('\n接著跑資料檢查：node .github/check.cjs');
