/* iau-kuai.js — one yokai level, shared by all 14 yokai. ?name=<folder id> picks which one.
   壞妖：arrive → talk (3 questions) → review → shop (2 件) → battle (2 rounds) → capture
   好妖：arrive（阿嬤的痕跡）→ talk（1 題）→ 阿嬤的話 → capture
   中立：talk（1 題）→ capture
   好妖、中立答錯可以再選一次，第二次還錯就回地圖頁（這一趟作廢） */
(async function () {
  /* 右下「地圖頁」 = give up this trip. Captured yokai, coins, cards and diary stay. */
  async function leaveLevel(askFirst = true) {
    if (askFirst && !preview && !S.coinTaken && S.result !== '失敗') {
      const ok = await ask(el('div', {}, el('h2', {}, '要回地圖頁嗎？'),
        el('p', {}, '這一趟的進度都會作廢')), { yes: '回地圖頁', no: '留下來' });
      if (!ok) return;
    }
    if (!preview) { tripStore.removeItem(KEY_LEVEL); clearTrip(); }
    location.href = 'map.html';
  }
  topBar({ inLevel: true, onLeave: () => leaveLevel() });
  const id = param('name');
  if (!id) { location.href = 'map.html'; return; }

  let settings, grandma, list, Y;
  try { ({ settings, grandma, list } = await loadShared()); Y = await loadPlayableYokai(id); }
  catch (e) { return showError(e, $('stage')); }
  document.title = `尋妖，嬤？｜${Y.name}`;
  const B = settings.battle;
  const pic = f => yokaiImage(id, f);
  const N = Y.name;
  const simple = Y.faction === 'good' || Y.faction === 'neutral'; // 好妖、中立：只有 1 題，沒有好感／怒氣、沒有執念力場

  /* trip from the map; opening this address directly = preview mode */
  let trip = getTrip();
  const preview = !trip || trip.id !== id;
  if (preview) {
    trip = { id, relic: param('relic') || null, jiaobei: param('jiaobei') || '正正' };
  }
  const rollEffect = settings.jiaobei.find(roll => roll.result === trip.jiaobei)?.id;
  const startAnger = settings.jiaobei.find(roll => roll.id === 'startAnger')?.anger || 0; // 反反：一開始的怒氣

  /* level state: saved after every committed step, so a reload returns to the same step.
     An answer counts once its option is clicked; reloading can't undo it. Only 回地圖 throws the trip away. */
  const fresh = () => ({
    id, favor: 0, anger: rollEffect === 'startAnger' && !simple ? startAnger : 0, q: 0, answered: false, answers: [], wrong: [],
    order: (Y.dialogue || []).map(q => shuffle((q.options || []).map((_, i) => i))),
    relicUsed: false, mingpanOn: false, angerCancelled: false,
    points: null, hp: null, shopItems: null, cart: [], bag: null, fighting: false,
    round: 0, playerHp: 0, yokaiHp: B.yokaiHp, used: [], log: [], result: null, coinTaken: false
  });
  let S = (() => {
    try {
      const s = JSON.parse(tripStore.getItem(KEY_LEVEL));
      if (s && s.id === id && !preview && !s.coinTaken) return s;
    } catch (e) {}
    return fresh();
  })();
  const save = () => { if (!preview) tripStore.setItem(KEY_LEVEL, JSON.stringify(S)); };

  /* background: each question has its own (bg-q1/2/3.webp), battle uses bg-battle.webp.
     Which file the other screens use is set in data/settings.json → backgrounds */
  let bgNow = null;
  function setBg(file, label) {
    const box = $('bg');
    box.dataset.placeholder = label;
    if (file === bgNow) return; bgNow = file;
    box.classList.remove('no-bg');
    box.style.backgroundImage = '';
    const probe = new Image();
    const path = pic(file);
    const fallback = sampleImage(path);
    probe.onload = () => { if (bgNow === file) box.style.backgroundImage = `url("${probe.src}")`; };
    probe.onerror = () => {
      if (bgNow !== file) return;
      if (fallback && !probe.src.endsWith(fallback)) probe.src = fallback;
      else box.classList.add('no-bg');
    };
    probe.src = path;
  }
  const setTalkBg = () => setBg(`bg-q${S.q + 1}.webp`, `第 ${S.q + 1} 段對話背景`);
  const equipmentLabel = item => item.name && !isTodo(item.name) ? `${item.name}插圖` : '裝備插圖';

  /* shop list: own 本命 + 有效 + settings.shop.uselessCount (2) useless items taken at random from other yokai */
  async function buildShop() {
    const own = [{ ...Y.battle.itemMain, kind: 'key', image: pic('item-main.webp') }, { ...Y.battle.itemGood, kind: 'useful', image: pic('item-good.webp') }];
    const others = (await Promise.all(list.filter(y => y.id !== id).map(async y => {
      try { const d = await loadYokai(y.id); return [['itemMain', 'item-main.webp'], ['itemGood', 'item-good.webp']]
        .map(([k, f]) => ({ name: (d.battle || {})[k] && d.battle[k].name, kind: 'useless', image: `${yokaiDir(y.id)}img/${f}`, from: y.name })); }
      catch (e) { return []; }
    }))).flat().filter(x => x.name && !isTodo(x.name));
    const pool = shuffle(others).slice(0, settings.shop.uselessCount);
    while (pool.length < settings.shop.uselessCount) pool.push({ name: '陌生的物件', kind: 'useless', image: '' });
    return shuffle(own.concat(pool));
  }

  /* screens */
  const ORDER = ['arrive', 'talk', 'review', 'shop', 'battle', 'capture'];
  const furthest = () => S.result === '收服' ? 'capture' : S.bag ? 'battle' : S.points !== null ? 'shop' : 'talk';
  function show() {
    let want = ORDER.includes(hash()) ? hash() : (S.answers.length || S.points !== null ? furthest() : 'arrive');
    if (want === 'arrive' && Y.faction === 'neutral') { want = 'talk'; if (!S.wrong.length) playIntro = true; } // 中立沒有阿嬤的痕跡，直接進題目
    if (ORDER.indexOf(want) > ORDER.indexOf(furthest())) want = furthest();
    if (S.fighting && ORDER.indexOf(want) < ORDER.indexOf('battle')) want = S.result === '收服' ? 'capture' : 'battle';
    document.querySelectorAll('.screen').forEach(e => e.classList.toggle('on', e.id === `screen-${want}`));
    if (want === 'talk' && S.q < (Y.dialogue || []).length) setTalkBg();
    else if (simple) setBg(settings.backgrounds.captureSimple || 'bg-q1.webp', '收服背景'); // 好妖、中立沒有執念力場的背景
    else setBg(settings.backgrounds[want] || 'bg-battle.webp', want === 'arrive' ? '抵達場景背景' : '執念力場背景');
    if (want !== 'arrive' && angerShown < 0) { angerShown = 0; S.startShown = true; save(); } // 沒經過抵達畫面就不播
    ({ arrive: drawArrive, talk: drawTalk, review: drawReview, shop: drawShop, battle: drawBattle, capture: drawCapture })[want]();
    $('bottombar').classList.toggle('hidden', simple || !['arrive', 'talk'].includes(want)); // 好妖、中立不顯示好感／怒氣和擲筊
    updateBar();
    window.scrollTo(0, 0);
  }
  const go = s => { if (hash() === s) show(); else location.hash = s; };
  window.addEventListener('hashchange', show);

  /* Bottom bar: trip scores, divination faces, and relic. */
  const relic = () => settings.relics.find(r => r.id === trip.relic);
  const questionCount = (Y.dialogue || []).length;
  const optionTypes = Object.values(settings.optionTypes);
  const maxFavor = Math.max(1, questionCount * Math.max(0, ...optionTypes.map(type => type.favor)));
  const maxAnger = Math.max(1, questionCount * Math.max(0, ...optionTypes.map(type => type.anger)) + startAnger);
  const meters = [
    { key: 'favor', label: '好感', max: maxFavor, read: () => S.favor },
    { key: 'anger', label: '怒氣', max: maxAnger, read: () => S.anger + angerShown }
  ].map(({ key, label, max, read }) => {
    const number = el('b', { id: key }, '0');
    const fill = el('i');
    const track = el('span', { class: 'gauge-track', role: 'meter', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': max }, fill);
    const gauge = el('div', { class: `gauge gauge-${key}` },
      el('span', { class: 'gauge-reading', 'aria-hidden': 'true' }, label, number), track);
    $('meters').append(gauge);
    return { max, read, number, track, fill, gauge, shown: null };
  });
  let spotlightRun = Promise.resolve();
  /* 擲筊的效果也用怒氣條動畫表現（不寫數字，條下面出現 settings.json jiaobei 的 note）：
     反反＝條先停在沒有怒氣，抵達時再漲到起始怒氣；正反＝第一次的怒氣先漲上去，再退回來。
     angerShown 只影響畫面上的條，存檔裡的 S.anger 一直是真正的值。 */
  const rollNote = settings.jiaobei.find(roll => roll.id === rollEffect)?.note || '';
  if (S.answers.length || S.points !== null) S.startShown = true;
  let angerShown = rollEffect === 'startAnger' && !S.startShown ? -S.anger : 0;
  async function showStartAnger() {
    if (angerShown >= 0) return;
    angerShown = 0; S.startShown = true; save();
    await updateBar(rollNote);
  }
  /* 左下的擲筊銅錢：一開始就擺著這趟的結果，不做投擲動畫（免得以為又擲了一次） */
  const roll = $('roll-status'), coinFaces = [...roll.querySelectorAll('i')];
  const setFaces = () => coinFaces.forEach((coin, i) => coin.classList.toggle('reverse', trip.jiaobei[i] === '反'));
  if (/^[正反]{2}$/.test(trip.jiaobei)) {
    roll.setAttribute('aria-label', `擲筊結果：${trip.jiaobei}`);
    roll.title = `擲筊：${trip.jiaobei}`;
    setFaces();
    roll.classList.remove('hidden');
  }

  /* 一句一句出現：先把要出現的東西藏起來，再照順序一個一個淡入 */
  /* 妖怪開口：立繪抖一下 */
  function speak() {
    const s = document.querySelector('.screen.on .stand .full');
    if (!s || reducedMotion()) return;
    s.classList.remove('speaking'); void s.offsetWidth; s.classList.add('speaking');
  }
  const hideAll = nodes => nodes.forEach(n => n && n.classList.add('pending'));
  /* 剛出現的東西如果在畫面下面看不到（或被下方的好感／怒氣列、右下按鈕擋住），就自動往下捲到它（手機尤其需要）。
     只往下捲；東西比畫面還高時，捲到它的頂端剛好在上方工具列下面為止。 */
  function keepInView(n) {
    const r = n.getBoundingClientRect();
    if (!r.height) return;
    const bar = $('bottombar'), topbar = document.querySelector('.topbar'), corner = $('corner');
    const bottom = Math.min(bar && !bar.classList.contains('hidden') ? bar.getBoundingClientRect().top : innerHeight,
      corner ? corner.getBoundingClientRect().top : innerHeight); // 也不要被右下的「加快」「地圖頁」擋住
    const stuck = document.querySelector('.screen.on .battle-meters'); // 執念力場的命數條黏在上面，也不要被它擋住
    const top = (topbar ? topbar.getBoundingClientRect().bottom : 0) + (stuck ? stuck.offsetHeight : 0);
    const by = Math.min(r.bottom + 16 - bottom, r.top - top - 16);
    if (by > 0) window.scrollBy({ top: by, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
  async function reveal(nodes, gap = 1000) {
    for (const n of nodes) {
      if (!n) continue;
      n.classList.remove('pending'); n.classList.add('appear');
      keepInView(n);
      await sleep(reducedMotion() ? 0 : gap);
    }
  }
  /* 好感／怒氣有變化時：整條放大變成畫面重點 → 變化的那格「一格接一格」往上或往下跑 → 縮回去。
     回傳的 Promise 在動畫跑完才結束，呼叫的地方 await 它，再進入下一步。
     holdMeters = true 時先不動（等妖怪的反應出現完再動）。 */
  let holdMeters = false;
  function updateBar(note = '', keep = false) { // note：擲筊說明小字；keep：跑完先不縮回去（下一段接著用）
    const changed = [];
    if (!holdMeters) for (const m of meters) {
      const value = m.read();
      const displayed = Math.max(0, Math.min(m.max, value));
      m.track.setAttribute('aria-valuenow', displayed);
      const set = () => { m.number.textContent = value; m.fill.style.width = `${displayed / m.max * 100}%`; };
      if (m.shown === null || m.shown === value || reducedMotion()) set();
      else changed.push({ m, set });
      m.shown = value;
    }
    updateRelic();
    if (!changed.length) return spotlightRun;
    const bar = $('bottombar');
    spotlightRun = (async () => {
      if (!bar.classList.contains('spotlight')) { // 已經放大著（上一段 keep）就直接接下去
        bar.classList.add('spotlight');      // 整條慢慢放大，後面變暗
        document.body.classList.add('dimmed-talk');
        await sleep(1000);
      }
      const noteP = $('bar-note');
      if (note) {                            // 說明小字 → 條才動
        noteP.textContent = note; noteP.classList.remove('hidden');
        await sleep(1500);
      }
      for (const { m, set } of changed) {    // 一格接一格
        m.gauge.classList.add('hit');
        await sleep(700);
        set();                               // 條往上／往下跑
        await sleep(1300);
        m.gauge.classList.remove('hit');
        await sleep(700);
      }
      if (note) await sleep(1200);           // 小字和條一起多留一下
      if (keep) return;
      bar.classList.remove('spotlight');     // 縮回去
      noteP.classList.add('hidden');
      document.body.classList.remove('dimmed-talk');
      await sleep(700);
    })();
    return spotlightRun;
  }
  function updateRelic() {
    const r = relic(), b = $('relic-btn');
    relicLabel.textContent = r ? `使用${r.name}` : '';
    let can = false;
    if (r && !S.relicUsed && S.points === null) {
      if (r.id === 'mingpan') can = hash() === 'talk' && !S.answered && !S.result;
      if (r.id === 'radio') can = !S.result;
      if (r.id === 'amulet') can = !simple && S.anger > 0; // 好妖、中立沒有怒氣，平安符沒有作用
    }
    b.disabled = !can;
    b.classList.toggle('ready', can);
    b.classList.toggle('glow', !!r && !S.relicUsed);
    b.classList.toggle('hidden', !r || S.relicUsed || hash() !== 'talk'); // 用掉就從畫面上消失
  }
  /* 遺物按鈕浮在畫面右下（返回地圖上面），還沒用掉之前一直發光 */
  const relicLabel = el('span', { class: 'relic-float-label' });
  if (relic()) $('relic-btn').append(img(relic().image, { cls: 'relic-float-pic', alt: relic().name }), relicLabel);
  $('relic-btn').addEventListener('click', async () => {
    const r = relic(); S.relicUsed = true;
    if (r.id === 'mingpan') { S.mingpanOn = true; save(); drawTalk(); }
    if (r.id === 'radio') { save(); await popup(rulesDiary(null, '收音機沙沙作響，傳來阿嬤的聲音……')); } // 跟違反規則時同一本規則日記
    if (r.id === 'amulet') { S.anger = Math.max(0, S.anger - (r.calm || 0)); save(); await popup(el('p', {}, '平安符微微發熱，四周的空氣好像緩和了一點。')); }
    await updateBar();
  });

  /* arrive：先出現阿嬤的痕跡（矩形）→ 文字框 → 往前走。打字機只用在對話 */
  async function drawArrive() {
    const box = el('div', { class: 'trace-pic trace-box pending', role: 'img', 'aria-label': '阿嬤留下的痕跡' }, el('span', {}, '阿嬤的痕跡'));
    const panel = el('div', { class: 'trace-text pending' }, el('h1', {}, '阿嬤留下的痕跡'), el('p', {}, text(Y.trace, 'trace')));
    const btn = el('button', { class: 'btn primary pending', onclick: () => { playIntro = true; go('talk'); } }, '往前走');
    const screen = el('div', { class: 'inner arrive' }, el('div', { class: 'trace' }, box, panel), btn);
    $('screen-arrive').replaceChildren(screen);
    await sleep(400);
    await reveal([box], 1000);
    await reveal([panel], 1000);
    if (screen.isConnected) await showStartAnger(); // 反反：抵達時怒氣條才漲到起始怒氣
    if (screen.isConnected) await reveal([btn], 0);
  }

  /* talk
     新的一題（playIntro）：場景字和立繪一起出現 → 妖怪對話框 → 妖怪的話（打字機）→「你的回應」→ 選項一列一列出現。
     重新整理時直接全部顯示。 */
  let playIntro = false;
  function drawTalk() {
    if (simple) return drawSimpleTalk();
    const qs = Y.dialogue || [], q = qs[S.q];
    if (!q) { calcPoints(); return go('review'); }
    const ans = S.answered ? S.answers[S.q] : null;
    const intro = playIntro && !ans;
    playIntro = false;
    const opts = (S.order[S.q] || []).map(i => ({ ...q.options[i], i }));
    const sceneP = q.scene ? el('p', { class: 'scene' }, text(q.scene, 'scene')) : null;
    const saysP = el('p', {}, text(q.says, 'says'));
    const stand = el('div', { class: 'stand' }, img(pic('full.webp'), { cls: 'full', alt: N, placeholder: `${N}立繪` }));
    const line = el('div', { class: 'line' }, el('span', { class: 'speaker' }, N), saysP);
    const label = el('h2', { class: 'response-label', id: 'response-label' }, '你的回應');
    const buttons = opts.map((o, k) => el('button', { class: `option ${S.mingpanOn && o.type === 'understand' && !ans ? 'lit' : ''} ${ans && ans.i === o.i ? 'picked' : ''}`,
      disabled: !!ans, onclick: () => answer(o) }, el('span', { class: 'abc' }, 'ABC'[k]), el('span', {}, text(isTodo(o.text) ? '……' : o.text))));
    $('screen-talk').replaceChildren(el('div', { class: 'talk-layout' }, stand,
      el('div', { class: 'talk' }, sceneP, line,
        el('div', { class: 'options', role: 'group', 'aria-labelledby': 'response-label' }, label, buttons),
        ans ? el('div', { class: 'reply', tabindex: '-1', 'aria-label': '妖怪的反應' },
          ans.reply ? el('p', { class: 'reply-text' }, text(ans.reply)) : null,
          el('button', { class: 'btn primary', onclick: nextQ }, S.q + 1 < qs.length ? '下一步' : '準備進入執念力場')) : null)));
    updateBar();
    if (intro) (async () => {
      hideAll([sceneP, stand, line, label, ...buttons]);
      saysP.replaceChildren();
      await sleep(600);
      await reveal([sceneP, stand], 0);                                 // 場景字和立繪同時出現
      await sleep(1800);
      await reveal([line], 900);                                        // 妖怪的對話框 → 打字機
      speak(); await typeText(saysP, q.says, 'says');
      await sleep(1200);
      label.classList.remove('pending'); label.classList.add('appear'); // 「你的回應」和第一個選項一起出現
      await reveal(buttons, 900);
    })();
  }
  function focusGameContent(target) {
    if (!target) return;
    target.focus({ preventScroll: true });
    keepInView(target);
  }
  /* 規則日記（違反規則、收音機）：標題（「日記上不是寫了嗎？」等）寫在日記本和遮罩外面、日記上方；
     日記、遮罩、規則一起出現 */
  function rulesDiary(mark, heading = settings.ruleBrokenHint) {
    const book = rulesSpread(settings.generalRules, `${N}的規則`, simple ? Y.ruleText : Y.rules || [], null, mark);
    return el('div', { class: 'rules-pop' }, heading ? el('h2', { class: 'rules-hint' }, heading) : null, book);
  }
  async function answer(o) {
    const t = settings.optionTypes[o.type] || { favor: 0, anger: 0 };
    let anger = t.anger, cancelled = 0;
    if (anger > 0 && rollEffect === 'cancelAnger' && !S.angerCancelled) { S.angerCancelled = true; cancelled = anger; anger = 0; } // 正反：第一次的怒氣抵銷
    S.favor += t.favor; S.anger += anger;
    S.answers[S.q] = { i: o.i, type: o.type, reply: o.reply || '' };
    S.answered = true; S.mingpanOn = false; save();
    /* 順序：我選 → 妖怪的反應（打字機）→（違反規則：跳規則日記）→ 好感／怒氣條變化 → 下一步 */
    holdMeters = true;
    drawTalk();
    const reply = document.querySelector('#screen-talk.on .reply');
    const replyP = reply?.querySelector('.reply-text');
    const btn = reply?.querySelector('.btn');
    hideAll([replyP, btn]);
    focusGameContent(reply);
    await sleep(800);
    if (replyP) { await reveal([replyP], 0); speak(); await typeText(replyP, o.reply); await sleep(1300); }
    if (o.type === 'break-general' || o.type === 'break-special') {
      sfx('wrong');
      await popup(rulesDiary({ side: o.type === 'break-general' ? 'general' : 'special', no: Number(o.ruleNo) || null }), { button: '我記住了' });
    }
    holdMeters = false;
    if (cancelled) {            // 正反：怒氣條先漲上去，再出現說明小字、退回來
      angerShown = cancelled; await updateBar('', true);
      angerShown = 0; await updateBar(rollNote);
    } else await updateBar();
    await reveal([btn], 0);
    focusGameContent(btn);
  }
  /* 好妖、中立：1 題。答對 → 妖怪回應 → 好妖再出現阿嬤的話 → 收服按鈕；中立：妖怪回應 → 收服按鈕。
     答錯 → 妖怪的反應 → 再選一次；第二次還錯 → 回地圖頁。 */
  function drawSimpleTalk(play = null) { // play：'intro' 新的一題、'wrong' 剛答錯、'right' 剛答對
    const q = (Y.dialogue || [])[0] || { options: [] };
    if (!play && playIntro && !S.wrong.length && !S.result) play = 'intro';
    playIntro = false;
    const failed = S.result === '失敗', won = S.result === '收服';
    const opts = (S.order[0] || []).map(i => ({ ...q.options[i], i }));
    const sceneP = q.scene ? el('p', { class: 'scene' }, text(q.scene, 'scene')) : null;
    const saysP = el('p', {}, text(q.says, 'says'));
    const stand = el('div', { class: 'stand' }, img(pic('full.webp'), { cls: 'full', alt: N, placeholder: `${N}立繪` }));
    const line = el('div', { class: 'line' }, el('span', { class: 'speaker' }, N), saysP);
    const label = el('h2', { class: 'response-label', id: 'response-label' }, '你的回應');
    const buttons = opts.map((o, k) => el('button', {
      class: `option ${S.mingpanOn && o.type === 'correct' && !S.result ? 'lit' : ''} ${S.wrong.includes(o.i) ? 'picked wrong' : ''} ${won && S.answers[0]?.i === o.i ? 'picked' : ''}`,
      disabled: !!S.result || S.wrong.includes(o.i), onclick: () => answerSimple(o)
    }, el('span', { class: 'abc' }, 'ABC'[k]), el('span', {}, text(isTodo(o.text) ? '……' : o.text))));
    let reply = null, replyP = null, after = [];
    const lastWrong = q.options[S.wrong.at(-1)];
    const said = won ? q.options[S.answers[0]?.i] : lastWrong; // 妖怪回應的是哪一個選項
    if (won) { // 答對：妖怪的回應 →（好妖）阿嬤的話 → 收服
      replyP = said?.reply ? el('p', { class: 'reply-text' }, text(said.reply)) : null;
      after = [Y.faction === 'good' ? diaryPage(el('h4', {}, '阿嬤的話'), el('p', {}, diaryText(Y.grandmaWords, 'grandmaWords'))) : null,
        el('button', { class: 'btn primary', onclick: () => go('capture') }, `成功找回${N}日記頁`)].filter(Boolean);
      reply = el('div', { class: 'reply grandma-words', tabindex: '-1', 'aria-label': '妖怪的反應' }, replyP, ...after);
    } else if (lastWrong) {
      replyP = lastWrong.reply ? el('p', { class: 'reply-text' }, text(lastWrong.reply)) : null;
      after = failed
        ? [el('p', { class: 'hint' }, `${N}不再理你了。這一趟只能先回地圖頁。`), el('button', { class: 'btn primary', onclick: () => leaveLevel(false) }, '回地圖頁')]
        : [el('p', { class: 'hint' }, '再想想，重新選一次。')];
      reply = el('div', { class: 'reply', tabindex: '-1', 'aria-label': '妖怪的反應' }, replyP, ...after);
    }
    $('screen-talk').replaceChildren(el('div', { class: 'talk-layout' }, stand,
      el('div', { class: 'talk' }, sceneP, line,
        el('div', { class: 'options', role: 'group', 'aria-labelledby': 'response-label' }, label, buttons), reply)));
    updateRelic();
    if (play === 'intro') (async () => {
      hideAll([sceneP, stand, line, label, ...buttons]);
      saysP.replaceChildren();
      await sleep(600);
      await reveal([sceneP, stand], 0);
      await sleep(1800);
      await reveal([line], 900);
      speak(); await typeText(saysP, q.says, 'says');
      await sleep(1200);
      label.classList.remove('pending'); label.classList.add('appear');
      await reveal(buttons, 900);
    })();
    if (play === 'wrong' || play === 'right') (async () => {
      hideAll([replyP, ...after]);
      if (replyP) replyP.replaceChildren();
      focusGameContent(reply);
      await sleep(800);
      if (replyP) { await reveal([replyP], 0); speak(); await typeText(replyP, said.reply); await sleep(1300); }
      await reveal(after, 1200);
      focusGameContent(after.at(-1));
    })();
  }
  function answerSimple(o) {
    if (S.result || S.wrong.includes(o.i)) return;
    S.mingpanOn = false;
    if (o.type === 'correct') {
      S.answers[0] = { i: o.i, type: o.type }; S.answered = true; S.result = '收服'; save();
      return drawSimpleTalk('right');
    }
    S.wrong.push(o.i);
    if (S.wrong.length >= 2) S.result = '失敗';
    save(); sfx('wrong');
    drawSimpleTalk('wrong');
  }
  function nextQ() {
    S.q++; S.answered = false; playIntro = true; save();
    if (S.q >= (Y.dialogue || []).length) { calcPoints(); go('review'); } else { setTalkBg(); drawTalk(); }
  }
  function calcPoints() {
    if (S.points !== null) return;
    const h = settings.hp;
    S.points = S.favor - S.anger;
    S.hp = Math.max(h.min, Math.min(h.max, h.base + S.points * h.perPoint));
    save();
  }

  /* review */
  /* 故事複習：日記、半透明白色遮罩和字一起出現 → 按鈕 */
  async function drawReview() {
    calcPoints();
    const mask = el('div', { class: 'diary-mask review-paper' }, el('p', {}, text(Y.review, 'review')));
    const book = el('div', { class: 'diary-box review-book pending' }, mask);
    const btn = el('button', { class: 'btn primary pending', onclick: () => go('shop') }, '去挑裝備');
    const screen = el('div', { class: 'inner narrow center review' }, el('h2', {}, `${N}的故事`), book, btn);
    $('screen-review').replaceChildren(screen);
    await sleep(600);
    await reveal([book], 1600); // 遮罩在日記裡，跟日記一起出現
    if (screen.isConnected) await reveal([btn], 0);
  }

  /* shop：不用點數，每個人都挑 settings.shop.slots 件放進背包（挑滿才能進執念力場）。
     對話答得好不好，只影響命數（calcPoints）。 */
  async function drawShop() {
    calcPoints();
    if (!S.shopItems) { S.shopItems = await buildShop(); S.cart = []; save(); }
    const items = S.shopItems;
    const max = settings.shop.slots, locked = !!S.bag, full = S.cart.length >= max;
    const slots = [];
    for (let i = 0; i < max; i++) {
      const k = S.cart[i];
      slots.push(el('div', { class: `slot ${k === undefined ? 'empty' : ''}` }, k === undefined ? '空格' :
        [img(items[k].image, { cls: 'slot-pic', placeholder: equipmentLabel(items[k]) }), el('b', {}, text(items[k].name))]));
    }
    const inventory = el('section', { class: 'inventory', 'aria-label': '背包', tabindex: '-1' },
      el('div', { class: 'inventory-label' },
        img('share-img/backpack.webp', { cls: 'backpack-pic', placeholder: '背包插圖' }),
        el('h3', {}, '背包')),
      el('div', { class: 'bag' }, slots));
    const shelf = el('div', { class: 'shelf' }, items.map((it, k) => {
      const on = S.cart.includes(k);
      return el('button', { class: `goods ${on ? 'picked' : ''}`, disabled: locked || (!on && full),
        onclick: async () => {
          S.cart = on ? S.cart.filter(x => x !== k) : S.cart.concat(k);
          save();
          await drawShop();
          if (!on && S.cart.length >= max) focusGameContent(document.querySelector('#screen-shop.on #enter-battle'));
        } },
        img(it.image, { cls: 'goods-pic', placeholder: equipmentLabel(it) }), el('b', {}, text(it.name, it.kind === 'useless' ? '' : it.kind === 'key' ? 'itemMain.name' : 'itemGood.name')), el('small', {}, on ? '放回去' : '放進背包'));
    }));
    $('screen-shop').replaceChildren(el('div', { class: 'inner center shop' },
      el('h2', {}, '挑選裝備'),
      el('p', { class: 'shop-hint' }, locked ? '背包已經帶進執念力場了。' : `從架上挑 ${max} 件東西放進背包。`),
      el('div', { class: 'shop-shelf' }, shelf),
      inventory,
      el('button', { class: 'btn primary', id: 'enter-battle', onclick: fight, disabled: !locked && !full }, locked ? '回到執念力場' : '進入執念力場')));
  }
  function fight() {
    if (!S.bag) {
      if (S.cart.length < settings.shop.slots) return;
      S.bag = S.cart.map(k => ({ item: k }));
      Object.assign(S, { playerHp: S.hp, yokaiHp: B.yokaiHp, round: 0, used: [], log: [], fighting: true }); save();
    }
    battleIntro = 'full';
    go('battle');
  }

  /* battle */
  const bagItem = b => S.shopItems[b.item];
  /* 命數條下的小字：為什麼是這個命數（看對話時的表現，settings.json battle.hpNote，不寫數字） */
  const hpNote = () => { const at = B.hpNoteAt || {}, n = B.hpNote || {}; return S.hp >= at.high ? n.high : S.hp >= at.mid ? n.mid : n.low; };
  const shownHp = {}; // 上次畫面上的血量，用來做「少掉」的動畫
  let battleIntro = null; // 'full'＝剛進決戰、'round'＝新的一回合：東西一個一個出現
  function drawBattle() {
    if (!S.bag) return go('shop');
    const bar = (label, value, max, kind, note) => {
      const remaining = Math.max(0, Math.min(max, value));
      const prev = shownHp[kind] ?? remaining, pct = n => `${n / max * 100}%`;
      shownHp[kind] = remaining;
      const num = el('b', { class: 'battle-meter-value', 'aria-hidden': 'true' }, prev);
      const lost = el('i', { class: 'battle-meter-lost', style: `width:${pct(prev)}` });
      const fill = el('i', { class: 'battle-meter-fill', style: `width:${pct(prev)}` });
      const meter = el('div', { class: `battle-meter ${kind}`, title: `${label} ${remaining} / ${max}` },
        el('span', { class: 'battle-meter-label' }, label), num,
        el('div', { class: 'battle-meter-track', role: 'meter', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': remaining },
          lost, fill));
      /* 命數減少時，底下一行小字說明為什麼（settings.json battle.hurtNote，不寫數字） */
      const noteP = prev !== remaining && note ? el('small', { class: 'battle-meter-note pending' }, note) : null;
      if (noteP) meter.append(noteP);
      /* 有變化就排進 hits，等妖怪的反應出現完再一條一條播 */
      if (prev !== remaining) hits.push(async () => {
        meter.classList.add('hit');                                        // 放大
        await sleep(700);
        if (noteP) { await reveal([noteP], 0); await sleep(1000); }        // 先出現說明小字
        fill.style.width = pct(remaining); num.textContent = remaining;   // 血量條往下掉
        await sleep(1100);
        lost.style.width = pct(remaining);                                 // 殘影慢慢跟上
        await sleep(1100);
        meter.classList.remove('hit');                                     // 縮回去
        await sleep(600);
      });
      return meter;
    };
    const hits = [];
    const talk = el('div', { class: 'talk' });
    const meters = el('div', { class: 'battle-meters' }, bar('你的命數', S.playerHp, settings.hp.max, 'player', S.log[S.round]?.note), bar(`${N}的執念`, S.yokaiHp, B.yokaiHp, 'yokai'));
    if (!S.result && S.round === 0 && !S.log[0] && hpNote()) // 第一回合還沒出手：命數條下面說明命數為什麼是這樣
      meters.firstChild.append(el('small', { class: 'battle-meter-note hp-why' }, hpNote()));
    const stand = el('div', { class: 'stand' }, img(pic('full.webp'), { cls: 'full', alt: N, placeholder: `${N}立繪` }));
    const layout = el('div', { class: 'battle' }, meters, el('div', { class: 'talk-layout' }, stand, talk));
    let roundP, rageLine, ragePs, hint, bagBox;
    if (S.result) {
      const win = S.result === '收服';
      const endText = win ? `${N}放下了執念。` : `${N}的執念還是比你的命數重，你收服不了他。`; // 輸贏 = 最後一回合後命數和執念比大小
      const endP = el('p', {}, endText), endLine = el('div', { class: 'line' }, endP);
      const after = win ? el('button', { class: 'btn primary', onclick: () => go('capture') }, `成功找回${N}日記頁`)
        : el('div', {}, el('p', {}, '回到地圖後可以再挑戰一次。'), el('button', { class: 'btn primary', onclick: () => leaveLevel(false) }, '回地圖頁'));
      talk.append(el('p', { class: 'step-no' }, '執念力場結束'), endLine, after);
      const endNo = talk.querySelector('.step-no');
      if (battleIntro) (async () => {           // 剛打完：「執念力場結束」和結果一起出現，再出現按鈕
        battleIntro = null;
        hideAll([endNo, endLine, after]);
        await sleep(800);
        await reveal([endNo, endLine], 0);
        await sleep(1800); await reveal([after], 0);
      })();
    } else {
      const log = S.log[S.round];
      roundP = el('p', { class: 'step-no' }, `第 ${S.round + 1} 回合 ／ ${B.rounds}`);
      ragePs = el('p', {}, text((Y.battle.lines || [])[S.round], 'battle.lines'));
      rageLine = el('div', { class: 'line rage' }, el('span', { class: 'speaker' }, N), ragePs);
      talk.append(roundP, rageLine);
      const left = S.bag.map((b, i) => ({ b, i })).filter(x => !S.used.includes(x.i));
      if (log) talk.append(el('div', { class: 'reply' }, el('p', { class: 'used' }, log.used),
        el('div', { class: 'line' }, el('span', { class: 'speaker' }, N), el('p', {}, text(log.reply, log.field))),
        el('button', { class: 'btn primary', onclick: nextRound }, S.round + 1 < B.rounds ? '下一回合' : '看結果')));
      else if (left.length) talk.append(hint = el('p', { class: 'hint' }, '從背包拿一樣東西回應他：'),
        bagBox = el('section', { class: 'inventory battle-bag', 'aria-label': '背包' },
          el('div', { class: 'inventory-label' }, img('share-img/backpack.webp', { cls: 'backpack-pic', placeholder: '背包插圖' }), el('h3', {}, '背包')),
          el('div', { class: 'bag' }, left.map(({ b, i }) => {
            const it = bagItem(b);
            return el('button', { class: 'slot pickable', onclick: () => use(i) },
              img(it.image, { cls: 'slot-pic', placeholder: equipmentLabel(it) }), el('b', {}, text(it.name)));
          }))));
      else talk.append(hint = el('p', { class: 'hint' }, '背包空了，你沒有東西可以拿出來。'), bagBox = el('button', { class: 'btn primary', onclick: () => use(null) }, '撐過這一回合'));
    }
    $('screen-battle').replaceChildren(layout);
    /* 剛進決戰：血量條 → 立繪 → 第幾回合 → 妖怪的話（打字機）→ 提示 → 背包。新的一回合：從「第幾回合」開始 */
    const intro = battleIntro; battleIntro = null;
    if (intro && roundP && !S.log[S.round]) (async () => {
      const lineText = (Y.battle.lines || [])[S.round];
      hideAll([...(intro === 'full' ? [meters, stand] : []), roundP, rageLine, hint, bagBox]);
      ragePs.replaceChildren();
      window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
      await sleep(600);
      if (intro === 'full') await reveal([meters], 1500);               // 先血量條
      await reveal([roundP, rageLine, ...(intro === 'full' ? [stand] : [])], 0); // 第幾回合、妖怪名字、立繪一起出現
      await sleep(1200);
      speak(); await typeText(ragePs, lineText, 'battle.lines');                 // 然後才打字
      await sleep(1300);
      await reveal([hint], 1000);
      await reveal([bagBox], 0);
    })();
    if (hits.length) playRound(layout, hits.reverse()); // 先播執念，再播你的命數
  }
  /* 順序：我拿出東西 → 一句一句出現妖怪的反應 → 畫面移到血量條 → 一條接一條變化 → 回到下面出現按鈕 */
  async function playRound(layout, hits) {
    const reply = layout.querySelector('.reply');
    const log = S.log[S.round];
    const usedP = reply.querySelector('.used'), line = reply.querySelector('.line'), lineP = line.querySelector('p');
    const btn = reply.querySelector('.btn');
    hideAll([usedP, line, btn]);
    lineP.replaceChildren();
    focusGameContent(reply);
    await sleep(800);
    await reveal([usedP], 1500);                                         // 你拿出了……（敘述，直接出現）
    await reveal([line], 600); speak(); await typeText(lineP, log.reply, log.field); // 妖怪的反應（打字機）
    await sleep(1600);
    await sleep(600); // 命數條一直黏在畫面上方，不用再捲過去
    layout.classList.add('dimming'); document.body.classList.add('dimmed');   // 血量條變化時，畫面其他地方變暗
    for (const hit of hits) { if (!layout.isConnected) break; await hit(); }
    layout.classList.remove('dimming'); document.body.classList.remove('dimmed');
    await sleep(600);
    if (!layout.isConnected) return;
    await reveal([btn], 0);
    focusGameContent(btn);
  }
  function use(i) {
    if (S.log[S.round]) return; // 這一回合已經拿過東西（連點兩下不會算兩次）
    S.playerHp -= B.attackDamage;
    let reply, used, field = '', hurt = 'empty';
    if (i === null) { reply = '……'; used = '你什麼也拿不出來。'; }
    else {
      S.used.push(i);
      const it = bagItem(S.bag[i]);
      used = `你拿出了「${isTodo(it.name) ? '手上的裝備' : it.name}」。`;
      const dmg = { key: B.keyDamage, useful: B.usefulDamage }[it.kind];
      if (dmg) { S.yokaiHp -= dmg; reply = it.reply; field = { key: 'itemMain.reply', useful: 'itemGood.reply' }[it.kind]; hurt = 'good'; }
      else { S.playerHp -= B.uselessPenalty; reply = Y.battle.uselessReply; field = 'uselessReply'; hurt = 'useless'; }
    }
    const note = (B.hurtNote || {})[hurt] || '';
    S.log[S.round] = { reply, used, field, note }; // 數值變化用血量條表現；命數減少只加一行說明小字，不寫數字
    save(); drawBattle();
  }
  function nextRound() {
    if (!S.log[S.round] || S.result) return; // 連點兩下不會跳過一回合
    S.round++;
    if (S.round >= B.rounds) S.result = S.playerHp > S.yokaiHp ? '收服' : '失敗';
    battleIntro = 'round';
    save(); drawBattle();
  }

  /* capture */
  async function drawCapture() {
    if (S.result !== '收服') return go('battle');
    let unlocked = [];
    if (!S.coinTaken && !preview) {
      const p = getProgress(), before = p.captured.length;
      if (!p.captured.includes(id)) p.captured.push(id);
      unlocked = grandma.stories.filter(s => before < s.coins && p.captured.length >= s.coins);
      saveProgress(p); S.coinTaken = true; save(); clearTrip(); sfx('capture');
    }
    const coins = getProgress().captured.length;
    $('coin-count').textContent = `${coins}/14`;
    $('screen-capture').replaceChildren(el('div', { class: 'inner capture' },
      el('h2', {}, `找回的日記頁：${N}`),
      el('div', { class: 'capture-cols' }, drawCard(Y, id),
        el('div', {},
          yokaiPage(Y, el('h4', {}, '阿嬤和妖怪們')),
          el('p', { class: 'got-coin' }, el('span', { class: 'coin big' }), `${N}交出了阿嬤留下的銅錢。你已經收回 ${coins} 枚。`),
          el('a', { class: 'btn primary back-hunt', href: 'map.html' }, coins >= 14 ? '回到地圖' : '回到地圖繼續尋妖')))));
    /* 收服的當下：彈窗左右對開，左邊圖卡、右邊這隻妖怪和阿嬤的故事；關掉後，湊滿 3／6／14 枚就接著跳阿嬤的故事 */
    if (!S.capturePopped) {
      S.capturePopped = true; save();
      await popup(el('div', { class: 'capture-pop' },
        el('h2', {}, `找回的日記頁：${N}`),
        el('div', { class: 'capture-spread' }, drawCard(Y, id),
          yokaiPage(Y, el('h4', {}, '阿嬤和妖怪們')))), { button: '收起來' });
    }
    for (const s of unlocked)
      await popup(grandmaPage(grandma, s), { button: '闔上日記' });
    /* 收回的銅錢達 settings.endAfter：右下角多一顆「回阿嬤房間」（「地圖頁」那顆也還在） */
    if (coins >= settings.endAfter && !document.querySelector('.return-home')) {
      const home = el('a', { class: 'btn small return-home pending', href: 'index.html#ending' }, '回阿嬤房間');
      $('corner').prepend(home);
      await sleep(reducedMotion() ? 0 : 600);
      home.classList.remove('pending'); home.classList.add('appear');
    }
  }

  show();
})();
