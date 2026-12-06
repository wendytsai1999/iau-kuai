/* index.js — opening (grandma's room) and ending (#ending) */
(async function () {
  topBar();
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
     日記只有兩種樣子：不翻 = share-img/diary.webp、翻動（按「查看封底」）= share-img/diary-torn.gif（破爛的日記，不停重播，見 share.js）。 */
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
    o.player ? { action: '繼續', play: () => say(o.player) } : null,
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
      await Promise.all([flipDiary(sheet, 'diary-torn'), say(o.tornPages)]); // 破爛的日記翻頁，GIF 一直重播
    } },
    { play: async () => {
      await say('');
      stage.classList.add('hidden');
      $('opening').classList.remove('reading');
      await say(o.mapFalls);
    } }
  ].filter(Boolean);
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
  playBeat();

  function showEnding() {
    const on = hash() === 'ending';
    $('opening').classList.toggle('hidden', on);
    $('ending').classList.toggle('hidden', !on);
    if (!on) return;
    const coins = getProgress().captured.length;
    const box = $('ending-body'); box.replaceChildren(el('p', {}, `你收回了 ${coins} 枚銅錢。`));
    const open = grandma.stories.filter(s => coins >= s.coins);
    if (!open.length) box.append(el('p', {}, text(grandma.ending.notEnough)));
    open.forEach(s => box.append(diaryPage(el('h3', {}, s.title), el('p', {}, text(s.text)))));
    $('ending-last').replaceChildren(text(grandma.ending.last));
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', showEnding);
  showEnding();

  /* 重新開始 = 右上的「清除紀錄」（share.js clearRecord） */
  $('restart').addEventListener('click', clearRecord);
})();
