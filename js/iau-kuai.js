/* iau-kuai.js — 妖怪關卡，所有妖怪共用；網址的 ?name=<資料夾名> 決定是哪一隻。
   壞妖：arrive → talk（3 題）→ review → shop（2 件）→ battle（2 回合）→ capture
   好妖：arrive（阿嬤的痕跡）→ talk（1 題）→ 阿嬤的話 → capture
   中立：talk（1 題）→ capture
   好妖、中立答錯可以再選一次，第二次還錯就回地圖頁（這一趟作廢） */
(async function () {
  /* 右下「地圖頁」「回阿嬤房間」= 離開這一趟；收服的妖怪、銅錢、圖卡和日記都還在。
     這一趟還沒結束就先跳彈窗問（資料還在讀、S 還沒有時也問）；已經收下銅錢或失敗了就直接走 */
  let S = null, preview = false;
  const HOME = 'index.html#ending';
  async function leaveLevel(to = 'map.html') {
    const ended = S && (S.coinTaken || S.result === '失敗');
    if (!ended && !(await askLeave(!S || !preview, to === HOME ? '阿嬤房間' : '地圖頁'))) return;
    if (!preview) { tripStore.removeItem(KEY_LEVEL); clearTrip(); }
    location.href = to;
  }
  topBar({ inLevel: true, onLeave: () => leaveLevel() });
  /* 收回的銅錢達 settings.endAfter：右下「地圖頁」左邊多一顆「回阿嬤房間」，整個關卡都在 */
  function homeButton(appear = false) {
    if ($('return-home')) return;
    $('return-map').before(el('button', { class: `btn small${appear ? ' appear' : ''}`, id: 'return-home', onclick: () => leaveLevel(HOME) }, '回阿嬤房間'));
  }
  const id = param('name');
  if (!id) { location.href = 'map.html'; return; }

  let settings, grandma, list, Y;
  try { ({ settings, grandma, list } = await loadShared()); Y = await loadPlayableYokai(id); }
  catch (e) { return showError(e, $('stage')); }
  document.title = `尋妖，嬤？｜${Y.name}`;
  if (getProgress().captured.length >= settings.endAfter) homeButton();
  const B = settings.battle;
  const pic = f => yokaiImage(id, f);
  const N = Y.name;
  const simple = Y.faction === 'good' || Y.faction === 'neutral'; // 好妖、中立：只有 1 題，沒有好感／反感、沒有執念力場

  /* 這一趟的資料來自地圖頁；直接打開這個網址 = 預覽模式（不存檔，遺物、擲筊、從第幾題開始可以用網址參數指定：
     &relic=mingpan、&jiaobei=反反、&q=2；q 只有壞妖有用，直接打開第 q 題） */
  let trip = getTrip();
  preview = !trip || trip.id !== id;
  if (preview) {
    trip = { id, relic: param('relic') || null, jiaobei: param('jiaobei') || '正正' };
  }
  const firstQ = preview ? Math.max(0, Math.min((Y.dialogue || []).length - 1, (Number(param('q')) || 1) - 1)) : 0;
  const rollEffect = settings.jiaobei.find(roll => roll.result === trip.jiaobei)?.id;
  const startAnger = settings.jiaobei.find(roll => roll.id === 'startAnger')?.anger || 0; // 反反：一開始的反感

  /* 關卡進度：每一步做完就存，重新整理會回到同一步。
     選項一按下去就算數，重新整理也不能反悔；只有離開這一趟（右下「地圖頁」「回阿嬤房間」）會把它作廢。 */
  const fresh = () => ({
    id, faction: Y.faction, favor: 0, anger: rollEffect === 'startAnger' && !simple ? startAnger : 0, q: firstQ, answered: false, answers: [], wrong: [],
    order: (Y.dialogue || []).map(q => shuffle((q.options || []).map((_, i) => i))),
    relicUsed: false, mingpanOn: false, angerCancelled: false,
    points: null, hp: null, shopItems: null, cart: [], bag: null, fighting: false,
    round: 0, playerHp: 0, yokaiHp: B.yokaiHp, used: [], log: [], result: null, coinTaken: false,
    replay: getProgress().captured.includes(id) // 再玩一次：之前就收服過，這趟純玩，紀錄不變
  });
  S = (() => {
    try {
      const s = JSON.parse(tripStore.getItem(KEY_LEVEL));
      if (s && s.id === id && s.faction === Y.faction && !preview && !s.coinTaken) return s;
    } catch (e) {}
    return fresh();
  })();
  const save = () => { if (!preview) tripStore.setItem(KEY_LEVEL, JSON.stringify(S)); };
  replayNote(S.replay);

  /* 背景：每一題各有一張（bg-q1／2／3.webp），決戰用 bg-battle.webp。
     其他畫面用哪一張寫在 data/settings.json 的 backgrounds */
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
  const equipmentLabel = item => !blank(item.name) ? `${item.name}插圖` : '裝備插圖';

  /* 商店的貨架：自己的本命裝備、有效裝備，加上從其他妖怪隨機拿的 settings.shop.uselessCount 件沒用的裝備 */
  async function buildShop() {
    const own = [{ ...Y.battle.itemMain, kind: 'key', image: pic('item-main.webp') }, { ...Y.battle.itemGood, kind: 'useful', image: pic('item-good.webp') }];
    const others = (await Promise.all(list.filter(y => y.id !== id).map(async y => {
      try { const d = await loadYokai(y.id); return [['itemMain', 'item-main.webp'], ['itemGood', 'item-good.webp']]
        .map(([k, f]) => ({ name: (d.battle || {})[k] && d.battle[k].name, kind: 'useless', image: `${yokaiDir(y.id)}img/${f}`, from: y.name })); }
      catch (e) { return []; }
    }))).flat().filter(x => !blank(x.name));
    const pool = shuffle(others).slice(0, settings.shop.uselessCount);
    while (pool.length < settings.shop.uselessCount) pool.push({ name: '陌生的物件', kind: 'useless', image: '' });
    return shuffle(own.concat(pool));
  }

  /* 畫面切換 */
  let screenNow = null;
  const ORDER = ['arrive', 'talk', 'review', 'shop', 'battle', 'capture'];
  const furthest = () => S.result === '收服' ? 'capture' : S.bag ? 'battle' : S.points !== null ? 'shop' : 'talk';
  function show() {
    let want = ORDER.includes(hash()) ? hash() : (S.answers.length || S.q || S.points !== null ? furthest() : 'arrive');
    if (want === 'arrive' && Y.faction === 'neutral') { want = 'talk'; if (!S.wrong.length) playIntro = true; } // 中立沒有阿嬤的痕跡，直接進題目
    if (ORDER.indexOf(want) > ORDER.indexOf(furthest())) want = furthest();
    if (S.fighting && ORDER.indexOf(want) < ORDER.indexOf('battle')) want = S.result === '收服' ? 'capture' : 'battle';
    screenNow = want; // 實際顯示的畫面（網址的 # 不一定是它：中立直接進題目、重新整理時網址沒有 #）
    document.querySelectorAll('.screen').forEach(e => e.classList.toggle('on', e.id === `screen-${want}`));
    if (want === 'talk' && S.q < (Y.dialogue || []).length) setTalkBg();
    else if (simple) setBg(settings.backgrounds.captureSimple || 'bg-q1.webp', '收服背景'); // 好妖、中立沒有執念力場的背景
    else setBg(settings.backgrounds[want] || 'bg-battle.webp', want === 'arrive' ? '抵達場景背景' : '執念力場背景');
    setBgm(!simple && !['arrive', 'talk'].includes(want) ? 'battle' : 'yokai'); // 壞妖進執念力場（結算、商店、戰鬥、收服）換音樂；好妖、中立一直是遇妖音樂
    if (want !== 'arrive' && angerShown < 0) { angerShown = 0; S.startShown = true; save(); } // 沒經過抵達畫面就不播
    ({ arrive: drawArrive, talk: drawTalk, review: drawReview, shop: drawShop, battle: drawBattle, capture: drawCapture })[want]();
    $('bottombar').classList.toggle('hidden', simple || !['arrive', 'talk'].includes(want)); // 好妖、中立不顯示好感／反感和擲筊
    updateBar();
    toTop();
  }
  const go = s => { if (hash() === s) show(); else location.hash = s; };
  window.addEventListener('hashchange', show);

  /* 下方列：好感／反感條、擲筊結果、遺物 */
  const relic = () => settings.relics.find(r => r.id === trip.relic);
  const questionCount = (Y.dialogue || []).length;
  const optionTypes = Object.values(settings.optionTypes);
  const maxFavor = Math.max(1, questionCount * Math.max(0, ...optionTypes.map(type => type.favor)));
  const maxAnger = Math.max(1, questionCount * Math.max(0, ...optionTypes.map(type => type.anger)) + startAnger);
  const meters = [
    { key: 'favor', label: '好感', max: maxFavor, read: () => S.favor },
    { key: 'anger', label: '反感', max: maxAnger, read: () => S.anger + angerShown }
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
  /* 擲筊的效果也用反感條動畫表現（不寫數字，條下面出現 settings.json jiaobei 的 note）：
     反反＝條先停在沒有反感，抵達時再漲到起始反感；正反＝第一次的反感先漲上去，再退回來。
     angerShown 只影響畫面上的條，存檔裡的 S.anger 一直是真正的值。 */
  const rollNote = settings.jiaobei.find(roll => roll.id === rollEffect)?.note || '';
  if (S.answers.length || S.points !== null) S.startShown = true;
  let angerShown = rollEffect === 'startAnger' && !S.startShown ? -S.anger : 0;
  async function showStartAnger() {
    if (angerShown >= 0) return;
    angerShown = 0; S.startShown = true; save();
    await updateBar(rollNote);
  }
  /* 左下的擲筊銅錢：一開始就擺著這趟的結果，不做投擲動畫（免得以為又擲了一次）。
     旁邊一直留著效果的小字（settings.json jiaobei 的 hint；正反用掉之後換成 hintUsed） */
  const roll = $('roll-status'), coinFaces = [...roll.querySelectorAll('i')];
  const rollInfo = settings.jiaobei.find(x => x.result === trip.jiaobei) || {};
  const setFaces = () => coinFaces.forEach((coin, i) => coin.classList.toggle('reverse', trip.jiaobei[i] === '反'));
  function updateRollHint() {
    const hint = (S.angerCancelled && rollInfo.hintUsed) || rollInfo.hint || '';
    $('roll-hint').textContent = hint;
    roll.setAttribute('aria-label', `擲筊結果：${trip.jiaobei}${hint ? `。${hint}` : ''}`);
  }
  if (/^[正反]{2}$/.test(trip.jiaobei)) {
    roll.title = `擲筊：${trip.jiaobei}`;
    setFaces();
    updateRollHint();
    roll.classList.remove('hidden');
  }

  /* 妖怪開口：立繪抖一下 */
  function speak() {
    const s = document.querySelector('.screen.on .stand .full');
    if (!s || reducedMotion()) return;
    s.classList.remove('speaking'); void s.offsetWidth; s.classList.add('speaking');
  }
  /* 立繪：預設 full.webp；json 的「立繪」可以指定別張（寫檔名不含 .webp，例如 full-1）：
     寫在某一題 = 這一題用那張；寫在選項 = 選了它、妖怪反應出現時換成那張；寫在決戰 = 執念力場用那張 */
  const standFile = v => `${blank(v) ? 'full' : String(v).trim().replace(/\.webp$/, '')}.webp`;
  let standShown = 'full.webp'; // 畫面上現在是哪一張
  const standImg = file => img(pic(file), { cls: 'full', alt: N, placeholder: `${N}立繪` });
  const standPic = v => { standShown = standFile(v); return el('div', { class: 'stand' }, standImg(standShown)); };
  function setStand(v) {
    const file = standFile(v), box = document.querySelector('.screen.on .stand');
    if (!box || file === standShown) return;
    standShown = file; box.replaceChildren(standImg(file));
  }
  /* 這一關後面會用到的圖先在背景載好（等眼前這個畫面的圖先開始載），換畫面、換立繪時不用等 */
  setTimeout(() => {
    const stands = [...(Y.dialogue || []).flatMap(q => [q?.stand, ...(q?.options || []).map(o => o?.stand)]), Y.battle?.stand]
      .filter(v => !blank(v)).map(standFile);
    const later = simple ? ['full.webp', 'q.webp']
      : ['full.webp', 'bg-q2.webp', 'bg-q3.webp', 'bg-battle.webp', 'item-main.webp', 'item-good.webp', 'q.webp'];
    [...new Set([...later, ...stands])].forEach(f => { new Image().src = pic(f); });
  }, 1500);
  /* 一句一句出現：先把要出現的東西藏起來，再照順序一個一個淡入 */
  const hideAll = nodes => nodes.forEach(n => n && n.classList.add('pending'));
  /* 每進一段新的（換畫面、下一題、下一回合、看結果）先回到最上面 */
  const toTop = () => window.scrollTo(0, 0);
  /* 剛出現的東西如果在畫面下面看不到（或被下方的好感／反感列、右下按鈕擋住），就自動往下捲到它（手機尤其需要）。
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
  /* 好感／反感有變化時：整條放大變成畫面重點 → 變化的那格「一格接一格」往上或往下跑 → 縮回去。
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
    if (!roll.classList.contains('hidden')) updateRollHint();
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
      if (r.id === 'mingpan') can = screenNow === 'talk' && !S.answered && !S.result;
      if (r.id === 'radio') can = !S.result;
      if (r.id === 'amulet') can = !simple && S.anger > 0; // 好妖、中立沒有反感，平安符沒有作用
    }
    b.disabled = !can;
    b.classList.toggle('ready', can);
    b.classList.toggle('glow', !!r && !S.relicUsed);
    b.classList.toggle('hidden', !r || S.relicUsed || screenNow !== 'talk'); // 用掉就從畫面上消失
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

  /* arrive：先出現阿嬤的痕跡（img/trace.webp；沒有這張就是寫著「阿嬤的痕跡」的框）→ 文字框和「往前走」。打字機只用在對話。
     還有 img/trace-back.webp 的話，痕跡可以點一下翻到背面（跟圖卡一樣） */
  async function drawArrive() {
    const box = el('div', { class: 'trace-pic trace-box pending', role: 'img', 'aria-label': '阿嬤留下的痕跡' }, el('span', {}, '阿嬤的痕跡'));
    /* 正面、背面一起讀（不借範例妖怪的圖：每隻的痕跡都不一樣）；讀完才把痕跡放上去，框不會先閃一下才換成圖。
       讀太久（4 秒）就先出現框，圖讀好再換上 */
    const loadPic = src => new Promise(done => { const i = new Image(); i.alt = ''; i.onload = () => done(i); i.onerror = () => done(null); i.src = src; });
    const pics = Promise.all([loadPic(pic('trace.webp')), loadPic(pic('trace-back.webp'))]);
    pics.then(([tracePic, backPic]) => {
      if (!tracePic) return;                          // 沒有痕跡圖：留著寫「阿嬤的痕跡」的框
      box.classList.add('has-pic');
      if (!backPic) return box.replaceChildren(tracePic);
      tracePic.classList.add('front'); backPic.classList.add('back');
      box.tabIndex = 0; box.setAttribute('role', 'button');
      box.setAttribute('aria-label', '阿嬤留下的痕跡，點一下翻面');
      box.classList.add('flippable');
      box.replaceChildren(el('div', { class: 'trace-flip-body' }, tracePic, backPic), el('p', { class: 'flip-hint' }, '點一下翻面'));
      const flip = () => box.classList.toggle('flipped');
      box.addEventListener('click', flip);
      box.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } });
    });
    const panel = el('div', { class: 'trace-text pending' }, el('h1', {}, '阿嬤留下的痕跡'), el('p', {}, text(Y.trace, 'trace')));
    const btn = el('button', { class: 'btn primary pending', onclick: () => { playIntro = true; go('talk'); } }, '往前走');
    const screen = el('div', { class: 'inner arrive' }, el('div', { class: 'trace' }, box, panel), btn);
    $('screen-arrive').replaceChildren(screen);
    await Promise.race([Promise.all([pics, sleep(400)]), sleep(4000)]);
    await reveal([box], 1000);
    if (angerShown < 0) {                            // 反反：抵達時反感條才漲到起始反感，漲完馬上出現按鈕
      await reveal([panel], 1000);
      if (screen.isConnected) await showStartAnger();
      if (screen.isConnected) await reveal([btn], 0);
    } else await reveal([panel, btn], 0);           // 按鈕跟文字框一起出現
  }

  /* talk：新的一題（playIntro）播出場動畫（talkScreen），重新整理時直接全部顯示 */
  let playIntro = false;
  function drawTalk(keepStand = false) { // keepStand：剛選完，立繪等妖怪反應出現才換
    if (simple) return drawSimpleTalk();
    const qs = Y.dialogue || [], q = qs[S.q];
    if (!q) { calcPoints(); return go('review'); }
    const ans = S.answered ? S.answers[S.q] : null;
    const stand = keepStand ? standShown : (ans && q.options[ans.i]?.stand) || q.stand;
    const intro = playIntro && !ans;
    playIntro = false;
    const talk = talkScreen(q, S.q, o => ({
      lit: S.mingpanOn && o.type === 'understand' && !ans, picked: ans && ans.i === o.i, off: !!ans, pick: () => answer(o) }), stand);
    talk.render(ans ? el('div', { class: 'reply', tabindex: '-1', 'aria-label': '妖怪的反應' },
      ans.reply ? el('p', { class: 'reply-text' }, text(ans.reply)) : null,
      el('button', { class: 'btn primary', onclick: nextQ }, S.q + 1 < qs.length ? '下一步' : '準備進入執念力場')) : null);
    updateBar();
    if (intro) talk.intro();
  }
  /* 一題的畫面（壞妖、好妖、中立共用）：立繪、場景字、妖怪的話、「你的回應」和選項。
     look(o) 給每個選項：lit 命盤亮起、picked 選過、wrong 選錯、off 不能按、pick 按下去做的事。
     render(reply) 把畫面放上去（reply 是下面妖怪的反應那一塊）；intro() 播新一題的出場：
     場景字和立繪一起出現 → 妖怪對話框 → 妖怪的話（打字機）→「你的回應」→ 選項一列一列出現 */
  function talkScreen(q, qi, look, stand) { // stand：這個畫面先放哪一張立繪
    const sceneP = q.scene ? el('p', { class: 'scene' }, text(q.scene, 'scene')) : null;
    const saysP = el('p', {}, text(q.says, 'says'));
    const standBox = standPic(stand);
    const line = el('div', { class: 'line' }, el('span', { class: 'speaker' }, N), saysP);
    const label = el('h2', { class: 'response-label', id: 'response-label' }, '你的回應');
    const buttons = (S.order[qi] || []).map((i, k) => {
      const o = { ...q.options[i], i }, s = look(o);
      return el('button', { class: ['option', s.lit && 'lit', (s.picked || s.wrong) && 'picked', s.wrong && 'wrong'].filter(Boolean).join(' '),
        disabled: !!s.off, onclick: s.pick }, el('span', { class: 'abc' }, 'ABC'[k]), el('span', {}, text(blank(o.text) ? '……' : o.text)));
    });
    return {
      render: reply => $('screen-talk').replaceChildren(el('div', { class: 'talk-layout' }, standBox,
        el('div', { class: 'talk' }, sceneP, line,
          el('div', { class: 'options', role: 'group', 'aria-labelledby': 'response-label' }, label, buttons), reply))),
      intro: async () => {
        hideAll([sceneP, standBox, line, label, ...buttons]);
        saysP.replaceChildren();
        await sleep(600);
        await reveal([sceneP, standBox], 0);                              // 場景字和立繪同時出現
        await sleep(1800);
        await reveal([line], 900);                                        // 妖怪的對話框 → 打字機
        speak(); await typeText(saysP, q.says, 'says');
        await sleep(1200);
        label.classList.remove('pending'); label.classList.add('appear'); // 「你的回應」和第一個選項一起出現
        await reveal(buttons, 900);
      }
    };
  }
  /* 鍵盤、讀屏的焦點移到剛出現的東西上，看不到就往下捲到它 */
  function focusGameContent(target) {
    if (!target) return;
    target.focus({ preventScroll: true });
    keepInView(target);
  }
  /* 規則日記（違反規則、收音機）：標題（「日記上不是寫了嗎？」等）寫在日記本和遮罩外面、日記上方；
     日記、遮罩、規則一起出現。彈窗的按鈕（我記住了、知道了）跟地圖頁的「出發」一樣接在左頁通則下面；
     手機兩頁上下疊，按鈕放在整本日記下面 */
  const narrow = matchMedia('(max-width: 640px)'); // 跟 css/share.css 手機版規則日記同一個寬度
  function rulesDiary(mark, heading = settings.ruleBrokenHint) {
    const book = rulesSpread(settings.generalRules, `${N}的規則`, simple ? Y.ruleText : Y.rules || [], null, mark);
    if (!narrow.matches) book.querySelector('.rules-page').append(el('span', { class: 'popup-ok-slot' }));
    return el('div', { class: 'rules-pop' }, heading ? el('h2', { class: 'rules-hint' }, heading) : null, book);
  }
  async function answer(o) {
    const t = settings.optionTypes[o.type] || { favor: 0, anger: 0 };
    let anger = t.anger, cancelled = 0;
    if (anger > 0 && rollEffect === 'cancelAnger' && !S.angerCancelled) { S.angerCancelled = true; cancelled = anger; anger = 0; } // 正反：第一次的反感抵銷
    S.favor += t.favor; S.anger += anger;
    S.answers[S.q] = { i: o.i, type: o.type, reply: o.reply || '' };
    S.answered = true; S.mingpanOn = false; save();
    /* 順序：我選 → 妖怪的反應（打字機）→（違反規則：跳規則日記）→ 好感／反感條變化 → 下一步 */
    holdMeters = true;
    const standAfter = o.stand || (Y.dialogue || [])[S.q]?.stand;
    drawTalk(true);
    const reply = document.querySelector('#screen-talk.on .reply');
    const replyP = reply?.querySelector('.reply-text');
    const btn = reply?.querySelector('.btn');
    hideAll([replyP, btn]);
    focusGameContent(reply);
    await sleep(800);
    if (replyP) { await reveal([replyP], 0); setStand(standAfter); speak(); await typeText(replyP, o.reply); await sleep(1300); }
    else setStand(standAfter);
    if (o.type === 'break-general' || o.type === 'break-special') {
      sfx('wrong');
      await popup(rulesDiary({ side: o.type === 'break-general' ? 'general' : 'special', no: Number(o.ruleNo) || null }), { button: '我記住了' });
    }
    holdMeters = false;
    if (cancelled) {            // 正反：反感條先漲上去，再出現說明小字、退回來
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
    const lastWrong = q.options[S.wrong.at(-1)];
    const said = won ? q.options[S.answers[0]?.i] : lastWrong; // 妖怪回應的是哪一個選項
    const standAfter = said?.stand || q.stand;
    const playing = play === 'wrong' || play === 'right';      // 剛選完：立繪等妖怪反應出現才換
    const talk = talkScreen(q, 0, o => ({
      lit: S.mingpanOn && o.type === 'correct' && !S.result, wrong: S.wrong.includes(o.i), picked: won && S.answers[0]?.i === o.i,
      off: !!S.result || S.wrong.includes(o.i), pick: () => answerSimple(o) }), playing ? standShown : standAfter);
    let reply = null, replyP = null, after = [];
    if (won) { // 答對：妖怪的回應 →（好妖）阿嬤的話 → 收服
      replyP = said?.reply ? el('p', { class: 'reply-text' }, text(said.reply)) : null;
      after = [Y.faction === 'good' ? diaryPage(el('h4', {}, '阿嬤的話'), el('p', {}, diaryText(Y.grandmaWords, 'grandmaWords'))) : null,
        el('button', { class: 'btn primary', onclick: findPage }, `成功找回${N}日記頁`)].filter(Boolean);
      reply = el('div', { class: 'reply grandma-words', tabindex: '-1', 'aria-label': '妖怪的反應' }, replyP, ...after);
    } else if (lastWrong) {
      replyP = lastWrong.reply ? el('p', { class: 'reply-text' }, text(lastWrong.reply)) : null;
      after = failed
        ? [el('p', { class: 'hint' }, `${N}跟你的緣分還沒到。這一趟只能先回地圖頁。`), el('button', { class: 'btn primary', onclick: () => leaveLevel() }, '回地圖頁')]
        : [el('p', { class: 'hint' }, '再想想，重新選一次。')];
      reply = el('div', { class: 'reply', tabindex: '-1', 'aria-label': '妖怪的反應' }, replyP, ...after);
    }
    talk.render(reply);
    updateRelic();
    if (play === 'intro') talk.intro();
    if (playing) (async () => {
      hideAll([replyP, ...after]);
      if (replyP) replyP.replaceChildren();
      focusGameContent(reply);
      await sleep(800);
      if (replyP) { await reveal([replyP], 0); setStand(standAfter); speak(); await typeText(replyP, said.reply); }
      else setStand(standAfter);
      if (after.length > 1) await sleep(1300);          // 只有一顆按鈕：打完字馬上出現
      await reveal(after.slice(0, -2), 1200);
      await reveal(after.slice(-2), 0);                 // 按鈕跟它前面那個（阿嬤的話、提示）一起出現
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
    if (S.q >= (Y.dialogue || []).length) { calcPoints(); go('review'); } else { setTalkBg(); drawTalk(); toTop(); }
  }
  function calcPoints() {
    if (S.points !== null) return;
    const h = settings.hp;
    S.points = S.favor - S.anger;
    S.hp = Math.max(h.min, Math.min(h.max, h.base + S.points * h.perPoint));
    save();
  }

  /* 故事複習：日記、半透明白色遮罩、字和按鈕一起出現 */
  async function drawReview() {
    calcPoints();
    const mask = el('div', { class: 'diary-mask review-paper' }, el('p', {}, text(Y.review, 'review')));
    const book = el('div', { class: 'diary-box review-book pending' }, mask);
    const btn = el('button', { class: 'btn primary pending', onclick: () => go('shop') }, '去挑裝備');
    const screen = el('div', { class: 'inner narrow center review' }, el('h2', {}, `${N}的故事`), book, btn);
    $('screen-review').replaceChildren(screen);
    await sleep(600);
    await reveal([book, btn], 0); // 遮罩在日記裡，跟日記一起出現；按鈕也一起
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

  /* 執念力場（決戰） */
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
    const stand = standPic(Y.battle?.stand);
    const layout = el('div', { class: 'battle' }, meters, el('div', { class: 'talk-layout' }, stand, talk));
    let roundP, rageLine, ragePs, hint, bagBox;
    if (S.result) {
      const win = S.result === '收服';
      const endText = win ? `你的命數比${N}的執念還重，你收服了${N}。` : `${N}的執念還是比你的命數重，你收服不了${N}。`; // 輸贏 = 最後一回合後命數和執念比大小
      const endP = el('p', {}, endText), endLine = el('div', { class: 'line' }, endP);
      const after = win ? el('button', { class: 'btn primary', onclick: findPage }, `成功找回${N}日記頁`)
        : el('div', {}, el('p', {}, '回到地圖後可以再挑戰一次。'), el('button', { class: 'btn primary', onclick: () => leaveLevel() }, '回地圖頁'));
      talk.append(el('p', { class: 'step-no' }, '執念力場結束'), endLine, after);
      const endNo = talk.querySelector('.step-no');
      if (battleIntro) (async () => {           // 剛打完：「執念力場結束」、結果和按鈕一起出現
        battleIntro = null;
        hideAll([endNo, endLine, after]);
        await sleep(800);
        await reveal([endNo, endLine, after], 0);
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
      else if (left.length) talk.append(hint = el('p', { class: 'hint' }, `從背包拿一樣東西回應${N}：`),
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
    /* 剛進決戰：血量條 → 立繪 → 第幾回合 → 妖怪的話（打字機）→ 提示和背包。新的一回合：從「第幾回合」開始 */
    const intro = battleIntro; battleIntro = null;
    if (intro && roundP && !S.log[S.round]) (async () => {
      const lineText = (Y.battle.lines || [])[S.round];
      hideAll([...(intro === 'full' ? [meters, stand] : []), roundP, rageLine, hint, bagBox]);
      ragePs.replaceChildren();
      await sleep(600);
      if (intro === 'full') await reveal([meters], 1500);               // 先血量條
      await reveal([roundP, rageLine, ...(intro === 'full' ? [stand] : [])], 0); // 第幾回合、妖怪名字、立繪一起出現
      await sleep(1200);
      speak(); await typeText(ragePs, lineText, 'battle.lines');                 // 然後才打字
      await sleep(1300);
      await reveal([hint, bagBox], 0); // 提示和背包一起出現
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
    await sleep(2200);
    layout.classList.add('dimming'); document.body.classList.add('dimmed');   // 血量條變化時，畫面其他地方變暗
    for (const hit of hits) { if (!layout.isConnected) break; await hit(); }
    layout.classList.remove('dimming'); document.body.classList.remove('dimmed');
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
      used = `你拿出了「${blank(it.name) ? '手上的裝備' : it.name}」。`;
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
    save(); drawBattle(); toTop();
  }

  /* 收服：收下這隻的銅錢（只收一次）；回傳這次剛好湊滿枚數、解鎖的阿嬤故事 */
  function takeCoin() {
    if (S.coinTaken) return [];
    S.coinTaken = true; save(); // 預覽模式也記著（離開時不用再問），只是不寫進紀錄
    if (preview) return [];
    const p = getProgress(), before = p.captured.length;
    if (!p.captured.includes(id)) p.captured.push(id);
    saveProgress(p); clearTrip(); sfx('capture');
    $('coin-count').textContent = `${p.captured.length}/14`;
    return grandma.stories.filter(s => before < s.coins && p.captured.length >= s.coins);
  }
  /* 按「成功找回」：收下銅錢 → 湊滿 3／6／14 枚就先在這個畫面跳出阿嬤那頁 → 進「找回的日記頁」 */
  let finding = false;
  async function findPage() {
    if (finding) return; finding = true; // 連點兩下不會跳兩次
    for (const s of takeCoin()) await popup(grandmaPage(grandma, s), { button: '闔上日記' });
    go('capture');
  }
  async function drawCapture() {
    if (S.result !== '收服') return go('battle');
    takeCoin(); // 直接打開收服畫面（重新整理）時也要收到銅錢
    const coins = getProgress().captured.length;
    $('coin-count').textContent = `${coins}/14`;
    $('screen-capture').replaceChildren(el('div', { class: 'inner capture' },
      el('h2', {}, `找回的日記頁：${N}`),
      el('div', { class: 'capture-cols' }, drawCard(Y, id),
        el('div', {},
          yokaiPage(Y, el('h4', {}, '阿嬤和妖怪們')),
          el('p', { class: 'got-coin' }, el('span', { class: 'coin big' }), S.replay
            ? `${N}的銅錢你之前就收回了，這次是再見一面。你已經收回 ${coins} 枚。`
            : `${N}交出了阿嬤留下的銅錢。你已經收回 ${coins} 枚。`),
          /* 銅錢夠了：「回阿嬤房間」和「回到地圖」兩顆並排（跟右下角那兩顆一樣，收服後都直接走） */
          el('div', { class: 'row end-btns' },
            coins >= settings.endAfter ? el('a', { class: 'btn primary', href: HOME }, '回阿嬤房間') : null,
            el('a', { class: 'btn primary', href: 'map.html' }, coins >= list.length ? '回到地圖' : '回到地圖繼續尋妖'))))));
    if (coins >= settings.endAfter) homeButton(true); // 這次剛好湊滿：右下角那顆淡入出現
  }

  show();
})();
