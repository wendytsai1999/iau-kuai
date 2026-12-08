/* rules.js — reads a yokai json (Chinese keys and values) into the shape the game uses.
   Shared by the game and the data check (.github/check.cjs, which has the format rules). */
(function (root) {
  /* Yokai json keys are Chinese. The game code uses the English names on the right.
     To rename a Chinese key, change it here only. */
  const KEYS = {
    '名字': 'name', '地點': 'place', '陣營': 'faction', '傳說': 'legend',
    '阿嬤的痕跡': 'trace', '專屬規則': 'rules', '規則段落': 'ruleText', '對話': 'dialogue', '場景': 'scene', '妖怪說': 'says', '選項': 'options',
    '回答': 'text', '類型': 'type', '妖怪反應': 'reply', '阿嬤的話': 'grandmaWords', '故事複習': 'review',
    '決戰': 'battle', '兩句話': 'lines', '本命裝備': 'itemMain', '有效裝備': 'itemGood', '用錯裝備時': 'uselessReply',
    '和阿嬤的故事': 'grandmaStory', '圖卡': 'card', 'MBTI': 'mbti', '文化脈絡': 'knowledge', '出處': 'source', '違反第幾條': 'ruleNo'
  };
  /* 好妖、中立：段落 → 1 題（對／錯）；壞妖：專屬規則 → 3 題 → 故事複習 → 決戰 */
  const FACTION_ZH = { '好妖': 'good', '中立': 'neutral', '壞妖': 'bad' };
  const TYPE_ZH = { '理解': 'understand', '逗樂': 'amuse', '冒犯': 'offend', '違反通則': 'break-general', '違反專屬規則': 'break-special', '對': 'correct', '錯': 'wrong', '答對': 'correct', '答錯': 'wrong' }; // 答對／答錯是舊寫法，也讀得懂

  function convert(v) {
    if (Array.isArray(v)) return v.map(convert);
    if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[KEYS[k] || k] = convert(v[k]); return o; }
    return v;
  }
  /* Chinese json → the shape the game uses */
  function norm(raw) {
    if (!raw || typeof raw !== 'object') return raw;
    const d = convert(raw);
    if (FACTION_ZH[d.faction]) d.faction = FACTION_ZH[d.faction];
    /* 圖卡：傳說放在「圖卡」裡（舊檔放最上層也讀得懂）；第二段可以叫「文化脈絡」或「補充說明」，標題跟著顯示 */
    if (d.card && typeof d.card === 'object') {
      if (d.card.legend !== undefined) d.legend = d.card.legend;
      if (d.card['補充說明'] !== undefined && d.card.knowledge === undefined) { d.card.knowledge = d.card['補充說明']; d.card.knowledgeTitle = '補充說明'; }
      else d.card.knowledgeTitle = '文化脈絡';
    }
    (Array.isArray(d.dialogue) ? d.dialogue : []).forEach(q => (q && Array.isArray(q.options) ? q.options : []).forEach(o => { if (o && TYPE_ZH[o.type]) o.type = TYPE_ZH[o.type]; }));
    return d;
  }

  /* old placeholder text in a field = not written yet */
  const isTodo = v => typeof v === 'string' && v.trim().startsWith('待補');

  /* Parse JSON; on failure return a Chinese message with the line number */
  function parseJSON(text) {
    try { return { data: JSON.parse(text) }; }
    catch (e) {
      let line = null;
      const l = /line (\d+)/.exec(e.message), p = /position (\d+)/.exec(e.message);
      if (l) line = Number(l[1]); else if (p) line = text.slice(0, Number(p[1])).split('\n').length;
      let hint = '格式寫錯了';
      if (/Expected ',' or|after property value|after array element|Unexpected string/.test(e.message)) hint = '格式寫錯了，常見原因：上一行結尾少了逗號';
      if (/Unexpected token/.test(e.message)) hint = '格式寫錯了，常見原因：多了逗號、少了引號，或用了全形引號「」';
      if (/Unexpected end/.test(e.message)) hint = '檔案結尾少了 } 或 ]';
      if (/control character/.test(e.message)) hint = '文字裡直接換行了，要換行請寫 \\n';
      return { error: (line ? `第 ${line} 行附近，` : '') + hint };
    }
  }

  const api = { parseJSON, norm, isTodo, KEYS, FACTION_ZH, TYPE_ZH };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Rules = api;
})(typeof window !== 'undefined' ? window : globalThis);
