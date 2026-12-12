/* map.js — 地圖選妖 → 挑遺物 → 擲筊 → 看規則日記 → 進 iau-kuai.html?name=<id>
   每一步用網址的 #relic #jiaobei #rules 切換，瀏覽器的上一頁按鈕也能用。 */
(async function () {
  topBar({ map: () => leaveTrip(), skip: () => skipStep() }); // 右下 SKIP：遺物頁＝不帶遺物、擲筊頁＝不擲筊（沒有運氣效果），直接到下一步
  $('step-pick').classList.add('unroll-wait'); // 資料讀好、卷軸動畫開始前先藏著，免得地圖先整張閃出來
  const failMap = e => { $('step-pick').classList.remove('unroll-wait'); return showError(e); };
  let shared;
  try { shared = await loadShared(); } catch (e) { return failMap(e); }
  const { settings, list } = shared;
  const progress = getProgress();
  if (progress.captured.length >= settings.endAfter) $('end-btn').classList.remove('hidden');

  /* 先把每隻妖怪的資料和規則讀好。
     loadPlayableYokai 一定會給資料（沒填的借同陣營示範的），所以地圖上每個點都點得動。 */
  let yokai;
  try { yokai = await Promise.all(list.map(async y => ({ ...y, data: await loadPlayableYokai(y.id) }))); }
  catch (e) { return failMap(e); }
  const caught = y => progress.captured.includes(y.id);

  /* 有 share-img/map.webp 就用手繪地圖當底。銅錢用 share-img/coin-front.webp / coin-back.webp。 */
  const mapPic = new Image();
  mapPic.onload = () => { $('step-pick').style.backgroundImage = `url("${mapPic.src}")`; $('step-pick').classList.add('has-bg'); };
  mapPic.src = 'share-img/map.webp';

  /* 經緯度換成地圖座標，跟 share-img/map.svg 用同一種投影 */
  const k = Math.cos(23.7 * Math.PI / 180);
  const project = ll => { const [lat, lng] = String(ll).split(',').map(Number); return [(lng - 119.3) * 100 * k, (25.4 - lat) * 100]; };
  try { $('map-box').innerHTML = await (await fetch('share-img/map.svg')).text(); } catch (e) {}
  const svg = $('map-box').querySelector('svg');
  const NS = 'http://www.w3.org/2000/svg';
  const s = (t, a) => { const e = document.createElementNS(NS, t); for (const x in a) e.setAttribute(x, a[x]); return e; };
  /* 名字放在最上面一層，不會被後面畫的銅錢蓋住；滑過或選到那個銅錢才出現 */
  const labels = s('g', { class: 'marker-labels' });
  /* 已收服的銅錢：滑過（手機點一下、鍵盤選到）在銅錢下面出現「再玩一次」，也放在最上面一層。
     離開銅錢後稍等一下才收起來，滑鼠來得及移到按鈕上 */
  const replays = s('g', { class: 'marker-replays' });
  yokai.forEach(y => {
    const [x, yy] = project(y.latlng);
    const collected = caught(y);
    const state = collected ? 'caught' : 'ready';
    const g = s('g', {
      class: `marker ${state}`, transform: `translate(${x.toFixed(1)},${yy.toFixed(1)})`,
      role: collected ? 'img' : 'button', 'aria-label': `${y.name}（${collected ? '已收服' : y.place}）`
    });
    g.append(s('circle', { r: 8, class: 'glow' }), s('image', { href: 'share-img/coin-front.webp', x: -6.5, y: -6.5, width: 13, height: 13, class: 'coin-c' }));
    const t = s('text', { x: x.toFixed(1), y: (yy - 10.5).toFixed(1), 'text-anchor': 'middle', class: 'name' }); t.textContent = y.name + (collected ? '（已收服）' : '');
    labels.append(t);
    const showName = on => () => t.classList.toggle('on', on);
    g.addEventListener('mouseenter', showName(true)); g.addEventListener('mouseleave', showName(false));
    g.addEventListener('focus', showName(true)); g.addEventListener('blur', showName(false));
    g.setAttribute('tabindex', '0');
    g.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      start(y);
    });
    if (!collected) g.addEventListener('click', () => start(y));
    else {
      g.setAttribute('role', 'button');
      g.setAttribute('aria-label', `${y.name}（已收服，再玩一次）`);
      const btn = s('g', { class: 'replay', transform: `translate(${x.toFixed(1)},${(yy + 9).toFixed(1)})` });
      const label = s('text', { x: 0, y: 5.3, 'text-anchor': 'middle' }); label.textContent = '再玩一次';
      btn.append(s('rect', { x: -17, y: 0, width: 34, height: 8, rx: 2 }), label);
      replays.append(btn);
      let timer = null;
      const show = () => { clearTimeout(timer); btn.classList.add('on'); };
      const hide = () => { clearTimeout(timer); timer = setTimeout(() => btn.classList.remove('on'), 300); };
      [g, btn].forEach(n => { n.addEventListener('mouseenter', show); n.addEventListener('mouseleave', hide); });
      g.addEventListener('focus', show); g.addEventListener('blur', hide);
      g.addEventListener('click', show);
      btn.addEventListener('click', () => start(y));
    }
    svg && svg.append(g);
  });
  svg && svg.append(labels, replays);

  let trip = null;
  /* 開始一趟；已收服的也可以再玩一次：純玩，紀錄不變（replay 記在這一趟，畫面上會標註） */
  function start(y) {
    trip = { id: y.id, relic: null, jiaobei: null, replay: getProgress().captured.includes(y.id) };
    saveTrip(trip); tripStore.removeItem(KEY_LEVEL);
    location.hash = 'relic';
  }

  /* 遺物、擲筊、規則頁按右下「地圖頁」：先跳彈窗，確定就把這一趟作廢、回到選妖怪 */
  async function leaveTrip() {
    if (!(await askLeave())) return;
    clearTrip(); tripStore.removeItem(KEY_LEVEL);
    history.replaceState(null, '', location.pathname + location.search);
    showStep();
  }

  /* 擲筊頁按 SKIP：這一趟記成「沒擲」（關卡裡找不到這個結果，就沒有擲筊效果、左下也不擺銅錢） */
  const NO_THROW = '沒擲';
  function skipStep() {
    if (hash() === 'relic') { trip.relic = null; saveTrip(trip); location.hash = 'jiaobei'; }
    else if (hash() === 'jiaobei' && !trip.jiaobei) { trip.jiaobei = NO_THROW; saveTrip(trip); location.hash = 'rules'; }
  }

  /* 步驟切換 */
  function showStep() {
    trip = getTrip();
    /* 不能反悔：已經進過關卡的這一趟直接回到關卡；擲過筊（或按 SKIP 沒擲）就不能重擲 */
    if (trip && trip.started) { location.replace(`iau-kuai.html?name=${trip.id}`); return; }
    let want = (['relic', 'jiaobei', 'rules'].includes(hash()) && trip) ? hash() : 'pick';
    let forced = null;
    if (trip && trip.jiaobei && want !== 'rules' && want !== 'jiaobei') forced = 'jiaobei';
    if ((forced || want) === 'jiaobei' && trip.jiaobei === NO_THROW) forced = 'rules'; // 沒擲的那頁不用再看
    if (forced) { want = forced; history.replaceState(null, '', `#${forced}`); }
    $('return-map').classList.toggle('hidden', want === 'pick'); // 地圖頁本身不用這顆
    replayNote(!!trip?.replay && want !== 'pick');
    $('skip').classList.toggle('hidden', !(want === 'relic' || (want === 'jiaobei' && !trip.jiaobei)));
    document.querySelectorAll('.step').forEach(e => e.classList.toggle('hidden', e.id !== `step-${want}`));
    $('step-pick').classList.remove('unroll-wait');
    ({ relic: drawRelics, jiaobei: drawJiaobei, rules: drawRules, pick: unrollMap })[want]();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', showStep);

  /* 打開地圖的卷軸動畫（css/map.css .unroll）：進地圖頁時播一次，從別的步驟按上一頁回來不再播 */
  let unrolled = false;
  function unrollMap() {
    if (unrolled || reducedMotion()) return;
    unrolled = true;
    const pick = $('step-pick');
    const rollers = [el('i', { class: 'scroll-roller left', 'aria-hidden': 'true' }), el('i', { class: 'scroll-roller right', 'aria-hidden': 'true' })];
    pick.append(...rollers); pick.classList.add('unroll');
    setTimeout(() => { rollers.forEach(r => r.remove()); pick.classList.remove('unroll'); }, 3600);
  }

  function drawRelics() {
    $('relics').replaceChildren();
    $('relic-next').disabled = !trip.relic;
    settings.relics.forEach(r => {
      const b = el('button', { class: `relic ${trip.relic === r.id ? 'chosen' : ''}`, 'aria-pressed': trip.relic === r.id ? 'true' : 'false', onclick: () => {
        trip.relic = r.id; saveTrip(trip);
        document.querySelectorAll('.relic').forEach(x => {
          x.classList.toggle('chosen', x === b);
          x.setAttribute('aria-pressed', x === b ? 'true' : 'false');
        });
        $('relic-next').disabled = false;
      } }, img(r.image, { cls: 'relic-pic', placeholder: r.name }), el('b', {}, r.name), el('small', {}, r.intro)); // effect 是內部機制，不顯示
      $('relics').append(b);
    });
    /* 遺物由左到右一件一件出現；「帶上遺物」跟最後一件一起出現 */
    const cards = [...$('relics').children];
    cards.forEach(c => c.classList.add('pending'));
    $('relic-next').classList.add('pending');
    (async () => {
      await sleep(reducedMotion() ? 0 : 500);
      for (const c of cards) {
        if (c === cards.at(-1)) { $('relic-next').classList.remove('pending'); $('relic-next').classList.add('appear'); }
        c.classList.remove('pending'); c.classList.add('appear');
        if (c !== cards.at(-1)) await sleep(reducedMotion() ? 0 : 700);
      }
      if (!cards.length) { $('relic-next').classList.remove('pending'); $('relic-next').classList.add('appear'); }
    })();
  }
  $('relic-next').addEventListener('click', () => { location.hash = 'jiaobei'; });

  let settleTimer;
  const coins = [...document.querySelectorAll('.jiao')];
  const next = $('jiaobei-next');
  const resultBox = $('throw-result');
  function settleCoins(result) {
    coins.forEach((coin, i) => { coin.className = result[i] === '反' ? 'jiao down' : 'jiao up'; });
    const line = settings.jiaobei.find(x => x.result === result)?.text; // effect 是內部機制說明，不顯示
    resultBox.replaceChildren(el('h3', {}, result), line ? el('p', {}, line) : null);
  }
  function drawJiaobei() {
    clearTimeout(settleTimer);
    $('throw').classList.toggle('hidden', !!trip.jiaobei);
    next.classList.toggle('hidden', !trip.jiaobei);
    if (trip.jiaobei) settleCoins(trip.jiaobei);
    else {
      resultBox.replaceChildren();
      coins.forEach(coin => { coin.className = 'jiao'; });
    }
  }
  $('throw').addEventListener('click', () => {
    if (trip.jiaobei) return;
    const total = settings.jiaobei.reduce((a, x) => a + (x.weight || 1), 0);
    let n = Math.random() * total, r = settings.jiaobei[0];
    for (const x of settings.jiaobei) { n -= (x.weight || 1); if (n < 0) { r = x; break; } }
    trip.jiaobei = r.result; saveTrip(trip); sfx('jiaobei');
    $('throw').classList.add('hidden'); $('skip').classList.add('hidden');
    const animate = !reducedMotion();
    if (animate) coins.forEach(coin => coin.classList.add('spin'));
    settleTimer = setTimeout(() => {
      settleCoins(r.result);
      next.classList.remove('hidden'); next.classList.add('appear'); // 「翻開日記」跟結果一起出現
    }, animate ? 1000 : 0);
  });
  $('jiaobei-next').addEventListener('click', () => { location.hash = 'rules'; });

  const narrow = matchMedia('(max-width: 640px)'); // 跟 css/share.css 手機版規則日記同一個寬度
  function drawRules() {
    const y = yokai.find(x => x.id === trip.id);
    const d = y?.data || {};
    const book = rulesSpread(settings.generalRules, `${y?.name || ''}的規則`, d.faction === 'bad' ? d.rules || [] : d.ruleText); // 好妖、中立：右頁是一段話
    /* 翻頁動畫播完，規則才出現在攤開的日記上 */
    const go = $('go');
    go.classList.add('pending'); go.disabled = true;
    book.classList.add('appear', 'rules-waiting');
    $('rules-page').replaceChildren(book);
    /* 「出發」接在左頁通則的文字下面；手機兩頁上下疊，改放在整本日記下面 */
    const placeGo = () => { if (narrow.matches) book.after(go); else book.querySelector('.rules-page').append(go); };
    placeGo(); narrow.onchange = placeGo;
    (async () => {
      await flipDiary(book);
      if (!book.isConnected) return;
      book.classList.remove('flipping', 'rules-waiting');
      go.classList.remove('pending'); go.classList.add('appear'); go.disabled = false;
    })();
  }
  $('go').addEventListener('click', () => { trip.started = true; saveTrip(trip); location.href = `iau-kuai.html?name=${trip.id}`; });

  showStep();
})();
