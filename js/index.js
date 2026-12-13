/* index.js — 開場（阿嬤的房間）和結局（#ending） */
(async function () {
  topBar({ map: () => { location.href = 'map.html'; } }); // 右下「地圖頁」：重新進來的人不用再看一次開場
  let shared;
  try { shared = await loadShared(); } catch (e) { return showError(e); }
  const { grandma } = shared;
  const o = grandma.opening;

  const [winter, discovery] = o.invite.split(/\n\s*\n/);
  const narration = $('narration');
  const advance = $('advance');
  const stage = $('diary-stage');
  const sheet = stage.querySelector('.diary-sheet');
  const note = $('diary-note');
  const [leftPage, ...rightPage] = o.lastLine.split('\n');
  note.replaceChildren(el('span', {}, leftPage), el('span', {}, text(rightPage.join('\n'))));

  /* 每一步是一串「一個接一個」的動作，做完才出現按鈕。
     日記只有兩種樣子：不翻 = share-img/diary-upright.webp、翻動（按「查看封底」）= share-img/diary-torn.webp（破爛的日記，不停重播，見 share.js）。 */
  const say = async line => {
    narration.classList.toggle('hidden', !line);
    $('narration-announcement').textContent = line || '';
    await typeText(narration, line);
  };
  const show = async (node, ms = 900) => {
    node.classList.remove('hidden'); node.classList.add('appear');
    await sleep(reducedMotion() ? 0 : ms);
  };
  const beats = [
    o.player ? { action: '繼續', play: async () => { await say(o.player); await floatPhoto(); } } : null, // 「你是林文嘉……」→ 阿嬤的照片飄出來
    { action: '查看抽屜', play: () => say(winter) },
    { action: '往前翻', play: async () => {          // 日記、遮罩和上面的字、旁白一起出現；銅錢跟著掉出來
      await say('');
      $('opening').classList.add('reading');
      show(stage, 0); show(note, 0);
      stage.classList.add('opening-diary');           // 兩枚銅錢掉出來
      await say(discovery);
    } },
    { action: '查看封底', play: async () => {          // 翻動和旁白同時開始，兩個都完成才出現按鈕
      await say('');
      note.classList.add('hidden');
      stage.classList.remove('opening-diary');
      await Promise.all([flipDiary(sheet, 'diary-torn'), say(o.tornPages)]); // 破爛的日記翻頁，動畫一直重播
    } },
    { play: async () => {
      await say('');
      stage.classList.add('hidden');
      openingPhoto?.classList.add('gone');             // 照片跟日記一起收起來
      $('opening').classList.remove('reading');
      await say(o.mapFalls);
    } }
  ].filter(Boolean);
  /* 開場的阿嬤照片：先在畫面中間放大浮出來，停一下，再飄到日記旁邊放著（老年那張 share-img/grandma-old.webp，沒有時是空框） */
  let openingPhoto = null;
  async function floatPhoto() {
    openingPhoto = grandmaPhoto();
    openingPhoto.classList.add('opening-photo');
    $('opening').append(openingPhoto);
    if (reducedMotion()) { openingPhoto.classList.add('settled'); return; }
    openingPhoto.style.opacity = '0';                    // 字打完、停一下才飛出來
    await sleep(700);
    openingPhoto.style.opacity = '';
    const r = openingPhoto.getBoundingClientRect();
    /* 放大時只用工具列和下面旁白框之間的空間，不要壓到文字框 */
    const top = document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0;
    const bottom = document.querySelector('.story-panel')?.getBoundingClientRect().top || innerHeight;
    const room = Math.max(bottom - top - 32, r.height);
    const k = Math.max(1, Math.min(3.2, room / r.height, innerWidth * .7 / r.width));
    const center = `translate(${innerWidth / 2 - (r.left + r.width / 2)}px, ${(top + bottom) / 2 - (r.top + r.height / 2)}px) scale(${k}) rotate(0deg)`;
    const home = 'translate(0, 0) scale(1) rotate(-6deg)';
    await openingPhoto.animate([
      { transform: center.replace('rotate(0deg)', 'rotate(0deg) translateY(1.5rem)'), opacity: 0 },
      { transform: center, opacity: 1 }
    ], { duration: pace(1400), easing: 'ease-out', fill: 'forwards' }).finished;
    await sleep(1600);                                   // 停在中間讓玩家看清楚
    await openingPhoto.animate([{ transform: center, opacity: 1 }, { transform: home, opacity: 1 }],
      { duration: pace(1300), easing: 'ease-in-out', fill: 'forwards' }).finished;
    openingPhoto.getAnimations().forEach(a => a.cancel()); // 已經停在 CSS 的位置；拿掉動畫，之後才能淡掉
    openingPhoto.classList.add('settled');               // 放在日記旁邊時，偶爾抖一下
  }
  let beat = 0;
  async function playBeat() {
    const scene = beats[beat];
    advance.classList.add('hidden');
    $('open-map').classList.add('hidden');
    await scene.play();
    if (scene.action) {
      advance.textContent = scene.action;
      advance.disabled = false;
      advance.classList.remove('hidden');
      advance.focus();
    } else {
      $('open-map').classList.remove('hidden');
      $('open-map').focus();
    }
  }
  advance.addEventListener('click', () => { beat += 1; playBeat(); });
  /* 開場第一次顯示時才開始播（直接進結局時不在背後播） */
  let openingStarted = false;
  const startOpening = () => { if (!openingStarted) { openingStarted = true; playBeat(); } };

  /* 結局：內容（日記頁）都準備好才整個顯示，不會先出現空的再跳出字 */
  async function showEnding() {
    stopPhoto(); // 離開或重新進結局：上一次還在等、還在飛的照片都收掉
    const on = hash() === 'ending';
    document.documentElement.classList.toggle('at-ending', on);
    $('opening').classList.toggle('hidden', on);
    if (!on) { $('ending').classList.add('hidden'); startOpening(); return; }
    const coins = getProgress().captured.length;
    $('ending-map').textContent = coins >= shared.list.length ? '回到地圖' : '回到地圖繼續尋妖'; // 還沒尋完就提醒還能繼續
    const pages = await capturedPages(shared.list);
    if (hash() !== 'ending') return;
    /* 左右對開：左邊阿嬤自己的故事，右邊收服的妖怪們（share.js diarySpread） */
    const spread = diarySpread(grandma, coins, pages, { emptyRight: '還沒有收服任何妖怪。' });
    $('ending-body').replaceChildren(el('p', {}, `你收回了 ${coins} 枚銅錢。`), spread);
    $('ending-last').replaceChildren(text(grandma.ending.last));
    $('ending').classList.remove('hidden');
    window.scrollTo(0, 0);
    watchPhoto(spread.querySelector('.grandma-photos'));
  }

  /* 阿嬤的照片（年輕、老年兩張一起）：讀到最後那封信時，先從信裡滑出來、放大停在畫面中間，再夾回信上（每次進結局一次） */
  let shown = null, watcher = null, flying = null; // 這次結局的照片、等它進畫面的觀察器、正在飛的那組複製品
  function stopPhoto() {
    watcher?.disconnect(); flying?.remove(); shown = watcher = flying = null;
    document.body.classList.remove('photo-dim');
  }
  function watchPhoto(photo) {
    if (!photo || reducedMotion()) return;
    photo.classList.add('waiting'); shown = photo;
    watcher = new IntersectionObserver(entries => {
      if (!entries[0].isIntersecting) return;
      watcher.disconnect(); watcher = null; slidePhoto(photo);
    }, { threshold: .9 });
    watcher.observe(photo);                         // 照片差不多整組進到畫面才開始
  }
  async function slidePhoto(photo) {
    await Promise.all([...photo.querySelectorAll('.grandma-photo')].map(p => p.ready)); // 兩張圖都讀好才複製來飛
    if (shown !== photo) return;                         // 等圖的時候離開了結局
    const r = photo.getBoundingClientRect();
    const fly = photo.cloneNode(true);
    fly.classList.remove('waiting'); fly.classList.add('photo-fly'); fly.setAttribute('aria-hidden', 'true');
    const w = photo.offsetWidth, h = photo.offsetHeight;
    Object.assign(fly.style, { left: r.left + 'px', top: r.top + 'px', width: w + 'px', height: h + 'px' });
    document.body.append(fly); document.body.classList.add('photo-dim'); flying = fly;
    const k = Math.min(3, innerHeight * .62 / h, innerWidth * .9 / w);
    const center = `translate(${innerWidth / 2 - (r.left + r.width / 2)}px, ${innerHeight / 2 - (r.top + r.height / 2)}px) scale(${k})`;
    const home = 'translate(0, 0) scale(1)';
    await fly.animate([
      { transform: 'translate(0, 2.5rem) scale(.92)', opacity: 0 },
      { transform: home, opacity: 1, offset: .3 },
      { transform: center, opacity: 1 }
    ], { duration: pace(1800), easing: 'ease-in-out', fill: 'forwards' }).finished;
    await sleep(2400);                                   // 停在中間讓玩家看清楚
    if (flying !== fly) return;                          // 中途離開結局：已經收掉了
    document.body.classList.remove('photo-dim');
    const r2 = photo.getBoundingClientRect();            // 這段時間可能捲動過，重新對準信上的位置
    const back = `translate(${r2.left - r.left}px, ${r2.top - r.top}px) scale(1)`;
    await fly.animate([{ transform: center }, { transform: back }], { duration: pace(1100), easing: 'ease-in-out', fill: 'forwards' }).finished;
    if (flying !== fly) return;
    photo.classList.remove('waiting'); stopPhoto();
  }
  window.addEventListener('hashchange', showEnding);
  showEnding();

  /* 重新開始 = 右上的「清除紀錄」（share.js clearRecord） */
  $('restart').addEventListener('click', clearRecord);
})();
