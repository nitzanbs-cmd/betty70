// מאהג'ונג: ערימת אריחים, מורידים זוגות של תמונות קשורות.
// Every picture has exactly one partner, so taking a pair never spoils the pile: no dead ends, no undo needed.
{
const { $, pairOf, page, shuffle, store, vars, badge, cardImg, pic, show, openMatch, openZoom } = B70;

/* ---------- piles: [columns, rows, x, y] for each floor, bottom to top ---------- */
const PILES = {
  19: [[[5, 5, 0, 0], [3, 3, 1, 1], [2, 2, 1.5, 1.5]], [[6, 4, 0, 0], [4, 2, 1, 1], [2, 2, 2, 1], [2, 1, 2, 1.5]], [[8, 3, 0, 0], [5, 2, 1.5, .5], [2, 2, 3, .5]]],
  10: [[[4, 4, 0, 0], [2, 2, 1, 1]], [[5, 3, 0, 0], [3, 1, 1, 1], [2, 1, 1.5, 1]]],
};
const RATIO = 1.592, LIFT = .07;
let M = null, sel = -1, timer = 0;

const spots = floors => floors.flatMap(([c, r, x, y], z) => Array.from({ length: c * r }, (_, i) => ({ x: x + i % c, y: y + Math.floor(i / c), z })));
const meet = (a, b) => Math.abs(a - b) < .99;
function free(T, i) {
  const t = T[i];
  let left = true, right = true;
  for (const o of T) {
    if (o === t || o.gone) continue;
    if (o.z > t.z && meet(o.x, t.x) && meet(o.y, t.y)) return false;
    if (o.z === t.z && meet(o.y, t.y)) { if (Math.abs(o.x - t.x + 1) < .01) left = false; if (Math.abs(o.x - t.x - 1) < .01) right = false; }
  }
  return left || right;
}
function width(floors) {
  const b = $('mjb'), [c, r] = floors[0], up = (floors.length - 1) * LIFT + .06;
  return Math.floor(Math.min((b.clientWidth - 8) / (c + up), (b.clientHeight - 8) / (r * RATIO + up), 170));
}
// Deal by taking the pile apart two free tiles at a time, so it can always be solved
function deal(n) {
  const floors = [...PILES[n]].sort((a, b) => width(b) - width(a))[0];   // the shape that gives the biggest tiles here
  for (;;) {
    const T = spots(floors), order = shuffle([...PAIRS.keys()]).slice(0, n);
    let ok = true;
    for (const p of order) {
      const f = shuffle(T.map((_, i) => i).filter(i => !T[i].gone && free(T, i)));
      if (f.length < 2) { ok = false; break; }
      const side = Math.random() < .5 ? 0 : 1;
      T[f[0]].c = p * 2 + side; T[f[1]].c = p * 2 + 1 - side;
      T[f[0]].gone = T[f[1]].gone = true;
    }
    if (ok) { T.forEach(t => t.gone = false); return { T, floors }; }
  }
}

function start(players, n, easy) {
  show('mj');
  M = { ...deal(n), n, easy, players: players.map(name => ({ name, score: 0 })), turn: 0, left: n, hints: 0, t0: Date.now(), over: false };
  sel = -1;
  preview(-1); build(); draw();
  say(players.length > 1 ? '' : 'בוחרים שתי תמונות שקשורות זו לזו');
}

/* ---------- drawing ---------- */
function build() {
  $('mjb').innerHTML = M.T.map((t, i) => `<button class="tile ${M.easy ? 'ez' : ''}" id="t${i}" style="${vars(pairOf(t.c))};z-index:${t.z * 100 + t.y * 10 + t.x | 0}">${cardImg(page(t.c))}${M.easy ? badge(pairOf(t.c)) : ''}</button>`).join('');
  M.T.forEach((t, i) => $('t' + i).onclick = () => tap(i));
  layout();
}
function layout() {
  if (!M || $('mj').hidden) return;
  const b = $('mjb'), [c, r] = M.floors[0], w = width(M.floors), h = Math.round(w * RATIO), d = w * LIFT;
  const x0 = (b.clientWidth - w * c + d * (M.floors.length - 1)) / 2, y0 = (b.clientHeight - h * r + d * (M.floors.length - 1)) / 2;
  b.style.setProperty('--e', Math.max(3, Math.round(d * .8)) + 'px');
  M.T.forEach((t, i) => {
    const s = $('t' + i).style;
    s.left = Math.round(x0 + t.x * w - t.z * d) + 'px'; s.top = Math.round(y0 + t.y * h - t.z * d) + 'px';
    s.width = w - 1 + 'px'; s.height = h - 1 + 'px';
    $('t' + i).querySelector('img').sizes = w + 'px';
  });
}
function draw() {
  M.T.forEach((t, i) => {
    const e = $('t' + i), f = !t.gone && free(M.T, i);
    e.classList.toggle('gone', t.gone); e.classList.toggle('stuck', !t.gone && !f); e.classList.toggle('sel', i === sel);
    e.disabled = t.gone; e.setAttribute('aria-label', `תמונה ${page(t.c)}${f ? '' : ', חסומה'}`);
    e.setAttribute('aria-pressed', i === sel);
  });
  const many = M.players.length > 1;
  $('mjs').replaceChildren(...(many ? M.players.map((p, k) => [p.name, p.score, k === M.turn && !M.over]) : [['נשארו', M.left, false]]).map(([a, b, on]) => {
    const e = document.createElement('div'), x = document.createElement('span'), y = document.createElement('b');
    e.className = 'pl' + (on ? ' on' : ''); x.textContent = a; y.textContent = b; e.append(x, y); return e;
  }));
  const on = $('mjs').querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function say(t) {
  clearTimeout(timer);
  const rest = () => { if (M) $('mjt').textContent = M.players.length > 1 ? `התור של ${M.players[M.turn].name}` : `אפשר לקחת עכשיו ${moves().length === 1 ? 'זוג אחד' : moves().length + ' זוגות'}`; };
  if (!t) return rest();
  $('mjt').textContent = t; timer = setTimeout(rest, 3000);
}
function preview(c) {
  const none = c < 0;
  $('mjp').hidden = none; $('mjn').hidden = !none;
  if (none) return;
  const i = $('mjp').firstElementChild, wide = WIDE_PAGES.includes(page(c));
  i.width = wide ? 1760 : 1100; i.height = wide ? 1100 : 1760; i.src = pic('m', c);
  $('mjp').onclick = () => openZoom(c, true);
}
function moves() {
  const seen = new Map(), out = [];
  M.T.forEach((t, i) => { if (t.gone || !free(M.T, i)) return; const p = pairOf(t.c); seen.has(p) ? out.push([seen.get(p), i]) : seen.set(p, i); });
  return out;
}

/* ---------- playing ---------- */
function tap(i) {
  if (!M || M.over || M.T[i].gone) return;
  document.querySelectorAll('.tile.hint').forEach(e => e.classList.remove('hint'));
  const t = M.T[i];
  if (!free(M.T, i)) { preview(t.c); $('t' + i).animate({ translate: ['0', '-4px', '4px', '0'] }, 200); return say('התמונה הזאת עוד חסומה'); }
  if (sel === i) { sel = -1; preview(-1); draw(); return; }
  if (sel < 0) { sel = i; preview(t.c); draw(); return; }
  const a = M.T[sel];
  if (pairOf(a.c) === pairOf(t.c)) {
    a.gone = t.gone = true; sel = -1; M.left--; M.players[M.turn].score++;
    if (!M.left) { M.over = true; M.time = Math.round((Date.now() - M.t0) / 1000); }
    preview(-1); draw(); say('');
    const m = M; setTimeout(() => { if (M === m && !$('mj').hidden) openMatch(pairOf(t.c)); }, 350);
    return;
  }
  if (M.players.length > 1) { sel = -1; M.turn = (M.turn + 1) % M.players.length; preview(t.c); draw(); return say(`לא זוג, התור עובר אל ${M.players[M.turn].name}`); }
  sel = i; preview(t.c); draw(); say('לא זוג. אפשר לחפש זוג לתמונה הזאת');
}
$('mjh').onclick = () => {
  if (!M || M.over) return;
  const L = moves(), mine = L.find(m => m.includes(sel)) || L[Math.floor(Math.random() * L.length)];
  if (!mine) return;
  M.hints++; mine.forEach(i => $('t' + i).classList.add('hint')); say('שתי התמונות המסומנות הן זוג');
};

function finish() {
  if (!M || !M.over || $('match').open || $('mjend').open || $('mj').hidden) return;
  const many = M.players.length > 1, rank = [...M.players].sort((a, b) => b.score - a.score), top = rank.filter(p => p.score === rank[0].score);
  const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  let rows;
  if (many) rows = rank.map(p => [p.name, p.score === 1 ? 'זוג אחד' : `${p.score} זוגות`]);
  else {
    const k = 'mj' + M.n + (M.easy ? 'e' : ''), old = store.get(k);
    if (!old || M.time < old) store.set(k, M.time);
    rows = [['זמן', clock(M.time)], ['רמזים', M.hints], ['הזמן הכי טוב', clock(Math.min(old || M.time, M.time))]];
  }
  $('mjw').textContent = !many ? 'הערימה פורקה!' : top.length > 1 ? 'תיקו מלכותי!' : `הכתר עובר אל ${top[0].name}!`;
  $('mjr').replaceChildren(...rows.map(r => { const li = document.createElement('li'); r.forEach(t => { const s = document.createElement('span'); s.textContent = t; li.append(s); }); return li; }));
  $('mjend').showModal();
}
$('match').addEventListener('close', finish);
$('mclose').addEventListener('click', finish);
$('mjend').oncancel = e => e.preventDefault();
$('mja').onclick = () => { $('mjend').close(); start(M.players.map(p => p.name), M.n, M.easy); };
new ResizeObserver(() => layout()).observe($('mjb'));
B70.mahjong = start;
}
