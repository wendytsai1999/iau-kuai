/* map.js — yokai map → pick a relic → jiaobei → diary rules → go to iau-kuai.html?name=<id>
   Steps switch with #relic #jiaobei #rules so the browser back button works. */
(async function () {
  topBar();
  $('step-pick').classList.add('unroll-wait'); // 資料讀好、卷軸動畫開始前先藏著，免得地圖先整張閃出來
  const showError_ = e => { $('step-pick').classList.remove('unroll-wait'); return showError(e); };
  let shared;
  try { shared = await loadShared(); } catch (e) { return showError_(e); }
  const { settings, list } = shared;
  const progress = getProgress();
  if (progress.captured.length >= settings.endAfter) $('end-btn').classList.remove('hidden');

  /* Preload the data for each destination and its diary rules.
     loadPlayableYokai 一定會給資料（沒填的借同陣營示範的），所以地圖上每個點都點得動。 */
  let yokai;
  try { yokai = await Promise.all(list.map(async y => ({ ...y, data: await loadPlayableYokai(y.id) }))); }
  catch (e) { return showError_(e); }
  const caught = y => progress.captured.includes(y.id);

  /* Use the illustrated map when available. 銅錢用 share-img/coin-front.webp / coin-back.webp。 */
  const probe = (src, ok, bad) => { const i = new Image(); i.onload = ok; if (bad) i.onerror = bad; i.src = src; };
  probe('share-img/map.webp', () => { $('step-pick').style.backgroundImage = 'url("share-img/map.webp")'; $('step-pick').classList.add('has-bg'); });

  /* map: same projection as share-img/map.svg */
  const k = Math.cos(23.7 * Math.PI / 180);
  const project = ll => { const [lat, lng] = String(ll).split(',').map(Number); return [(lng - 119.3) * 100 * k, (25.4 - lat) * 100]; };
  try { $('map-box').innerHTML = await (await fetch('share-img/map.svg')).text(); } catch (e) {}
  const svg = $('map-box').querySelector('svg');
  const NS = 'http://www.w3.org/2000/svg';
  const s = (t, a) => { const e = document.createElementNS(NS, t); for (const x in a) e.setAttribute(x, a[x]); return e; };
  yokai.forEach(y => {
    const [x, yy] = project(y.latlng);
    const collected = caught(y);
    const state = collected ? 'caught' : 'ready';
    const g = s('g', {
      class: `marker ${state}`, transform: `translate(${x.toFixed(1)},${yy.toFixed(1)})`,
      role: collected ? 'img' : 'button', 'aria-label': `${y.name}（${collected ? '已收服' : y.place}）`
    });
    g.append(s('circle', { r: 8, class: 'glow' }), s('image', { href: 'share-img/coin-front.webp', x: -6.5, y: -6.5, width: 13, height: 13, class: 'coin-c' }));
    /* just a dot; the name shows on hover */
    const t = s('text', { y: -10.5, 'text-anchor': 'middle', class: 'name' }); t.textContent = y.name + (collected ? '（已收服）' : ''); g.append(t);
    if (!collected) {
      g.setAttribute('tabindex', '0');
      g.addEventListener('click', () => start(y));
      g.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        start(y);
      });
    }
    svg && svg.append(g);
  });


  let trip = null;
  function start(y) {
    if (getProgress().captured.includes(y.id)) return;
    trip = { id: y.id, relic: null, jiaobei: null };
    saveTrip(trip); tripStore.removeItem(KEY_LEVEL);
    location.hash = 'relic';
  }

  /* steps */
  function showStep() {
    trip = getTrip();
    /* no escaping: a trip that already entered the level goes straight back to it,
       and once the coins are thrown the result can't be re-rolled */
    if (trip && trip.started) { location.replace(`iau-kuai.html?name=${trip.id}`); return; }
    let want = (['relic', 'jiaobei', 'rules'].includes(hash()) && trip) ? hash() : 'pick';
    if (trip && trip.jiaobei && want !== 'rules' && want !== 'jiaobei') {
      want = 'jiaobei';
      history.replaceState(null, '', '#jiaobei');
    }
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
    /* 遺物由左到右一件一件出現 */
    const cards = [...$('relics').children];
    cards.forEach(c => c.classList.add('pending'));
    $('relic-next').classList.add('pending');
    (async () => {
      await sleep(reducedMotion() ? 0 : 500);
      for (const c of cards) { c.classList.remove('pending'); c.classList.add('appear'); await sleep(reducedMotion() ? 0 : 700); }
      $('relic-next').classList.remove('pending'); $('relic-next').classList.add('appear');
    })();
  }
  $('relic-next').addEventListener('click', () => { location.hash = 'jiaobei'; });

  let settleTimer;
  let continueTimer;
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
    clearTimeout(continueTimer);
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
    $('throw').classList.add('hidden');
    const animate = !reducedMotion();
    if (animate) coins.forEach(coin => coin.classList.add('spin'));
    settleTimer = setTimeout(() => {
      settleCoins(r.result);
      continueTimer = setTimeout(() => next.classList.remove('hidden'), 1500);
    }, animate ? 1000 : 0);
  });
  $('jiaobei-next').addEventListener('click', () => { location.hash = 'rules'; });

  function drawRules() {
    const y = yokai.find(x => x.id === trip.id);
    const d = y?.data || {};
    const book = rulesSpread(settings.generalRules, `${y?.name || ''}的規則`, d.faction === 'bad' ? d.rules || [] : d.ruleText); // 好妖、中立：右頁是一段話
    /* Reveal the rules on the open book once the page-turning loop finishes. */
    const go = $('go');
    go.classList.add('pending'); go.disabled = true;
    book.classList.add('appear', 'rules-waiting');
    $('rules-page').replaceChildren(book);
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
