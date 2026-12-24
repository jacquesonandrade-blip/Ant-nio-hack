'use strict';
/* DECK MASTER · lógica do app
   Os dados das cartas ficam em cards.js (CARD_ROWS). Este arquivo cuida de:
   1. preparar o catálogo   2. estado e armazenamento   3. análise do deck
   4. desenhar a tela        5. eventos                  6. efeitos 3D           */

/* ───────── 1. Catálogo ───────── */
const TYPE = { T: 'Tropa', F: 'Feitiço', C: 'Construção' };
const RARITY = { c: 'Comum', r: 'Rara', e: 'Épica', l: 'Lendária', h: 'Campeão' };
const RARITY_ORDER = 'crelh';
const DECK_SIZE = 8;

// Tira acentos, pontos e espaços: "Mago Elétrico" e "mago eletrico" viram "magoeletrico".
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

const CARDS = CARD_ROWS.map(([key, name, en, t, cost, rar, emoji, flags = '', alias = '']) => ({
  key, name, en, type: TYPE[t], cost, rar, emoji, flags,
  search: norm(name) + '|' + norm(en) + '|' + alias.split(' ').map(norm).join('|') + '|' + norm(alias)
}));
const BY_KEY = Object.fromEntries(CARDS.map(c => [c.key, c]));
const has = (c, flag) => c.flags.includes(flag);

/* ───────── 2. Estado e armazenamento ───────── */
let deck = [];            // lista de chaves, na ordem em que entraram
let kind = 'Todas', rarity = '', query = '', sortBy = 'cost';
let lastAdded = null;     // para animar só a carta que acabou de entrar

const el = id => document.getElementById(id);
const cardsOf = keys => keys.map(k => BY_KEY[k]).filter(Boolean);

// localStorage pode falhar (modo privado, armazenamento cheio); o app segue funcionando.
const store = {
  get(k, fallback) { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }
};

// Decks salvos pela versão antiga guardavam o objeto inteiro da carta. Aqui convertemos
// para a chave nova procurando pelo nome, sem perder nada do que já estava salvo.
function loadSaved() {
  const list = store.get('dm_saved', []);
  if (!Array.isArray(list)) return [];
  return list.map(d => {
    const keys = (d.cards || []).map(c => {
      if (typeof c === 'string') return BY_KEY[c] ? c : null;
      const n = norm(c.name || '');
      const found = CARDS.find(x => x.search.split('|').includes(n));
      return found ? found.key : null;
    }).filter(Boolean);
    return { name: String(d.name || 'Deck'), cards: keys };
  }).filter(d => d.cards.length);
}

let toastTimer;
function notify(msg) {
  const t = el('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ───────── 3. Análise ───────── */
const average = cards => cards.length ? cards.reduce((a, c) => a + c.cost, 0) / cards.length : 0;
const fmt = n => n.toFixed(1).replace('.', ',');

function analyse(cards) {
  const count = flag => cards.filter(c => has(c, flag)).length;
  const spells = cards.filter(c => c.type === 'Feitiço').length;
  const buildings = cards.filter(c => c.type === 'Construção').length;
  const win = count('w'), air = count('a'), small = count('s'), big = count('b'), splash = count('p');
  const avg = average(cards);
  const checks = [];
  let score = 100;
  const add = (level, text, penalty = 0) => { checks.push({ level, text }); score -= penalty; };

  if (!win) add('bad', 'Sem condição de vitória: falta uma carta que chegue na torre (Corredor, Balão, Gigante…).', 25);
  else if (win > 3) add('warn', `${win} condições de vitória é muito. O deck fica sem defesa e sem suporte.`, 8);
  else add('ok', win === 1 ? '1 condição de vitória.' : `${win} condições de vitória.`);

  if (!air) add('bad', 'Nenhuma carta ataca unidades aéreas. Um Balão ou Lava Hound passa direto.', 25);
  else if (air < 2) add('warn', 'Só 1 carta ataca aéreo. O ideal é ter pelo menos 2.', 12);
  else add('ok', `${air} cartas atacam unidades aéreas.`);

  if (!spells) add('bad', 'Nenhum feitiço. Fica difícil lidar com enxames e finalizar torres.', 20);
  else {
    if (!small) add('warn', 'Falta um feitiço pequeno (Zap, O Tronco, Flechas…) para limpar enxames.', 8);
    if (!big) add('warn', 'Falta um feitiço grande (Bola de Fogo, Veneno, Foguete…).', 6);
    if (small && big) add('ok', 'Feitiço pequeno e grande: boa cobertura.');
    if (spells > 3) add('warn', `${spells} feitiços é demais: sobra pouca tropa na arena.`, 8);
  }

  if (!splash) add('warn', 'Nenhuma tropa com dano em área para segurar enxames.', 8);
  if (buildings > 2) add('warn', `${buildings} construções deixam o deck passivo.`, 6);

  if (avg > 4.5) add('bad', `Elixir médio ${fmt(avg)}: deck muito pesado, você vai ficar sem elixir para defender.`, 15);
  else if (avg > 4.1) add('warn', `Elixir médio ${fmt(avg)}: deck pesado, exige paciência.`, 6);
  else if (avg < 2.5) add('warn', `Elixir médio ${fmt(avg)}: ciclo muito leve, pouca força para defender ataques grandes.`, 8);
  else add('ok', `Elixir médio ${fmt(avg)}: custo equilibrado.`);

  return { score: Math.max(0, Math.round(score)), checks };
}

/* ───────── 4. Desenho da tela ───────── */
const costLabel = c => c.key === 'mirror' ? '?' : c.cost;
const faceHTML = c =>
  `<span class="drop"><b>${costLabel(c)}</b></span><span class="emoji">${c.emoji}</span>` +
  `<strong>${c.name}</strong><small>${c.type} · ${RARITY[c.rar]}</small>`;

function drawDeck() {
  const cards = cardsOf(deck);
  const box = el('deck');
  box.innerHTML = '';
  for (let i = 0; i < DECK_SIZE; i++) {
    const c = cards[i];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'slot' + (c ? ' filled rar-' + c.rar : '') + (c && c.key === lastAdded ? ' enter' : '');
    if (c) {
      b.dataset.key = c.key;
      b.setAttribute('aria-label', `Remover ${c.name} do deck`);
      b.innerHTML = `<span class="pad"></span><span class="face">${faceHTML(c)}<i class="x">×</i></span>`;
    } else {
      b.disabled = true;
      b.setAttribute('aria-label', `Espaço ${i + 1} vazio`);
      b.innerHTML = `<span class="pad"><span class="plus">＋</span></span>`;
    }
    box.append(b);
  }
  lastAdded = null;

  const avg = average(cards);
  const cycle = [...cards].sort((a, b) => a.cost - b.cost).slice(0, 4).reduce((a, c) => a + c.cost, 0);
  el('count').textContent = `${cards.length}/${DECK_SIZE}`;
  el('avg').textContent = cards.length ? fmt(avg) : '—';
  el('cycle').textContent = cards.length >= 4 ? cycle : '—';
  el('progress').style.width = (cards.length / DECK_SIZE * 100) + '%';
  el('status').textContent = cards.length === DECK_SIZE ? 'Completo' : cards.length >= 4 ? 'Em progresso' : 'Incompleto';

  // Mini-deck flutuante
  el('dock-cards').innerHTML = Array.from({ length: DECK_SIZE }, (_, i) =>
    `<i class="${cards[i] ? 'on' : ''}">${cards[i] ? cards[i].emoji : ''}</i>`).join('');
  el('dock-avg').textContent = cards.length ? fmt(avg) : '—';

  drawFan(cards);
  drawAnalysis(cards);
}

// Leque de cartas do topo: mostra as primeiras cartas do deck atual.
function drawFan(cards) {
  const icons = ['♛', '⚔', '♜', '✦', '♞'];
  el('fan').innerHTML = icons.map((ic, i) =>
    `<div class="fan-card f${i}${cards[i] ? ' rar-' + cards[i].rar : ''}"><span>${cards[i] ? cards[i].emoji : ic}</span></div>`).join('');
}

function drawAnalysis(cards) {
  // Curva de elixir: colunas 1 a 7+ em 3D
  const buckets = [0, 0, 0, 0, 0, 0, 0];
  cards.forEach(c => buckets[Math.min(c.cost, 7) - 1]++);
  const max = Math.max(3, ...buckets);
  el('bars').innerHTML = buckets.map((n, i) =>
    `<div class="col"><div class="bar${n ? '' : ' zero'}" style="--h:${n / max * 100}"><b>${n || ''}</b></div><span>${i === 6 ? '7+' : i + 1}</span></div>`).join('');

  const medal = el('medal'), list = el('checks');
  if (cards.length < DECK_SIZE) {
    const left = DECK_SIZE - cards.length;
    el('score').textContent = '—';
    medal.style.setProperty('--p', 0);
    medal.dataset.grade = '';
    list.innerHTML = `<li class="info">Faltam ${left} ${left === 1 ? 'carta' : 'cartas'} para a análise completa.</li>` +
      (cards.length >= 4 ? analyse(cards).checks.filter(c => c.level !== 'ok').slice(0, 2)
        .map(c => `<li class="${c.level}">${c.text}</li>`).join('') : '');
    return;
  }
  const { score, checks } = analyse(cards);
  const changed = el('score').textContent !== String(score);
  el('score').textContent = score;
  medal.style.setProperty('--p', score);
  medal.dataset.grade = score >= 80 ? 'good' : score >= 55 ? 'mid' : 'low';
  if (changed) { medal.classList.remove('flip'); void medal.offsetWidth; medal.classList.add('flip'); }
  const order = { bad: 0, warn: 1, ok: 2 };
  list.innerHTML = checks.sort((a, b) => order[a.level] - order[b.level])
    .map(c => `<li class="${c.level}">${c.text}</li>`).join('');
}

function drawLibrary() {
  const q = norm(query);
  const list = CARDS.filter(c =>
    (kind === 'Todas' || c.type === kind) && (!rarity || c.rar === rarity) && (!q || c.search.includes(q)));
  const sorters = {
    cost: (a, b) => a.cost - b.cost || a.name.localeCompare(b.name, 'pt'),
    'cost-desc': (a, b) => b.cost - a.cost || a.name.localeCompare(b.name, 'pt'),
    name: (a, b) => a.name.localeCompare(b.name, 'pt'),
    rar: (a, b) => RARITY_ORDER.indexOf(b.rar) - RARITY_ORDER.indexOf(a.rar) || a.cost - b.cost
  };
  list.sort(sorters[sortBy]);

  el('total').textContent = list.length === CARDS.length ? `${CARDS.length} cartas` : `${list.length} de ${CARDS.length}`;
  el('library').innerHTML = list.length
    ? list.map(c =>
        `<button type="button" class="card rar-${c.rar}" data-key="${c.key}" aria-pressed="false"><span class="face">${faceHTML(c)}</span></button>`).join('')
    : '<div class="empty">Nenhuma carta encontrada. Tente outro nome ou limpe os filtros.</div>';
  markSelected();
}

// Só troca a classe das cartas escolhidas, sem redesenhar a biblioteca inteira.
function markSelected() {
  el('library').querySelectorAll('.card').forEach(b => {
    const on = deck.includes(b.dataset.key);
    b.classList.toggle('selected', on);
    b.setAttribute('aria-pressed', on);
  });
}

function drawSaved() {
  const saved = loadSaved(), box = el('saved');
  if (!saved.length) { box.innerHTML = '<div class="empty">Seus decks salvos aparecerão aqui.</div>'; return; }
  box.innerHTML = '';
  saved.forEach((d, i) => {
    const cards = cardsOf(d.cards);
    const item = document.createElement('div');
    item.className = 'saved-item';
    item.innerHTML =
      `<div class="stack">${cards.map((c, n) => `<i style="--n:${n}">${c.emoji}</i>`).join('')}</div>` +
      `<div class="saved-info"><strong></strong><small>${cards.length} cartas · ${fmt(average(cards))} de elixir</small></div>` +
      `<button type="button" data-open="${i}">Abrir</button><button type="button" data-delete="${i}" aria-label="Excluir deck">Excluir</button>`;
    item.querySelector('strong').textContent = d.name;   // textContent: o nome digitado nunca vira HTML
    box.append(item);
  });
}

function refresh() { drawDeck(); markSelected(); store.set('dm_draft', deck); }

/* ───────── 5. Ações e eventos ───────── */
function addCard(key) {
  const c = BY_KEY[key];
  if (!c) return;
  if (deck.includes(key)) return removeCard(key);
  if (deck.length === DECK_SIZE) return notify('Seu deck já tem 8 cartas. Tire uma para trocar.');
  if (c.rar === 'h' && cardsOf(deck).some(x => x.rar === 'h')) return notify('O jogo permite só 1 Campeão por deck.');
  deck.push(key);
  lastAdded = key;
  refresh();
  notify(`${c.name} entrou no deck`);
}

function removeCard(key) {
  deck = deck.filter(k => k !== key);
  refresh();
  notify(`${BY_KEY[key].name} saiu do deck`);
}

// Completa os espaços vazios garantindo o básico: vitória, feitiços e defesa aérea.
function completeDeck() {
  if (deck.length === DECK_SIZE) return notify('O deck já está completo.');
  const pick = test => {
    const pool = CARDS.filter(c => !deck.includes(c.key) && test(c) &&
      !(c.rar === 'h' && cardsOf(deck).some(x => x.rar === 'h')));
    if (pool.length && deck.length < DECK_SIZE) deck.push(pool[Math.floor(Math.random() * pool.length)].key);
  };
  const cur = () => cardsOf(deck);
  if (!cur().some(c => has(c, 'w'))) pick(c => has(c, 'w') && c.cost <= 5);
  if (!cur().some(c => has(c, 's'))) pick(c => has(c, 's'));
  if (!cur().some(c => has(c, 'b'))) pick(c => has(c, 'b'));
  while (cur().filter(c => has(c, 'a')).length < 2 && deck.length < DECK_SIZE) pick(c => has(c, 'a') && c.cost <= 4);
  if (!cur().some(c => has(c, 't'))) pick(c => has(c, 't') && c.cost <= 5);
  while (deck.length < DECK_SIZE) pick(c => c.type === 'Tropa' && c.cost <= 4);
  refresh();
  notify('Deck completado. Ajuste como quiser.');
}

function shareURL() { return location.href.split('#')[0] + '#d=' + deck.join('.'); }

function loadFromHash() {
  const m = location.hash.match(/^#d=([a-z0-9.\-]+)$/);
  if (!m) return false;
  const keys = [...new Set(m[1].split('.'))].filter(k => BY_KEY[k]).slice(0, DECK_SIZE);
  if (!keys.length) return false;
  deck = keys;
  history.replaceState(null, '', location.pathname + location.search);
  return true;
}

el('library').addEventListener('click', e => {
  const b = e.target.closest('.card');
  if (b) addCard(b.dataset.key);
});
el('deck').addEventListener('click', e => {
  const b = e.target.closest('.slot.filled');
  if (b) removeCard(b.dataset.key);
});

el('search').addEventListener('input', e => { query = e.target.value; drawLibrary(); });
el('sort').addEventListener('change', e => { sortBy = e.target.value; drawLibrary(); });

function chipGroup(id, attr, apply) {
  el(id).addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    el(id).querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
    apply(b.dataset[attr]);
    drawLibrary();
  });
}
chipGroup('filters', 'kind', v => kind = v);
chipGroup('rarities', 'rar', v => rarity = v);

el('clear').addEventListener('click', () => {
  if (!deck.length) return;
  deck = [];
  refresh();
  notify('Deck limpo');
});
el('random').addEventListener('click', completeDeck);

el('save').addEventListener('click', () => {
  if (deck.length !== DECK_SIZE) return notify('Adicione 8 cartas antes de salvar');
  const dlg = el('dlg-save');
  if (!dlg.showModal) return saveDeck(prompt('Nome do deck:', 'Meu deck'));
  dlg.returnValue = '';
  dlg.showModal();
  el('deck-name').select();
});
el('dlg-save').addEventListener('close', e => {
  if (e.target.returnValue === 'ok') saveDeck(el('deck-name').value);
});
function saveDeck(name) {
  name = (name || '').trim();
  if (!name) return;
  const saved = loadSaved();
  saved.unshift({ name, cards: [...deck] });
  notify(store.set('dm_saved', saved) ? 'Deck salvo neste aparelho' : 'Não foi possível salvar neste navegador');
  drawSaved();
}

el('saved').addEventListener('click', e => {
  const open = e.target.closest('[data-open]'), del = e.target.closest('[data-delete]');
  const saved = loadSaved();
  if (open) {
    deck = [...saved[+open.dataset.open].cards];
    refresh();
    el('builder').scrollIntoView({ behavior: 'smooth', block: 'center' });
    notify('Deck carregado');
  } else if (del) {
    const d = saved[+del.dataset.delete];
    if (!confirm(`Excluir o deck "${d.name}"?`)) return;
    saved.splice(+del.dataset.delete, 1);
    store.set('dm_saved', saved);
    drawSaved();
    notify('Deck excluído');
  }
});

el('share').addEventListener('click', async () => {
  if (!deck.length) return notify('Adicione cartas primeiro');
  const cards = cardsOf(deck);
  const text = 'Meu deck no DECK MASTER:\n' + cards.map(c => `${c.emoji} ${c.name} (${costLabel(c)})`).join('\n') +
    `\nElixir médio: ${fmt(average(cards))}`;
  const url = shareURL();
  try {
    if (navigator.share) await navigator.share({ title: 'Meu deck · Deck Master', text, url });
    else { await navigator.clipboard.writeText(text + '\n' + url); notify('Deck e link copiados'); }
  } catch (err) {
    if (err && err.name !== 'AbortError') notify('Não foi possível compartilhar');
  }
});

el('help').addEventListener('click', () => {
  const dlg = el('dlg-help');
  dlg.showModal ? dlg.showModal() : notify('Safari: Compartilhar → Adicionar à Tela de Início');
});

el('dock').addEventListener('click', () => el('builder').scrollIntoView({ behavior: 'smooth', block: 'center' }));
addEventListener('hashchange', () => { if (loadFromHash()) { refresh(); notify('Deck carregado pelo link'); } });

/* ───────── 6. Efeitos 3D ───────── */
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Mini-deck aparece quando o construtor não está visível.
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => el('dock').classList.toggle('show', !entry.isIntersecting && deck.length > 0),
    { threshold: 0.15 }).observe(el('builder'));
}

if (!calm) {
  // Carta inclina na direção do dedo ou do mouse e ganha um brilho que acompanha.
  const tilt = e => {
    const card = e.target.closest && e.target.closest('.card');
    if (!card) return;
    const r = card.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    card.style.setProperty('--ry', (x * 26).toFixed(1) + 'deg');
    card.style.setProperty('--rx', (-y * 22).toFixed(1) + 'deg');
    card.style.setProperty('--gx', ((x + .5) * 100).toFixed(0) + '%');
    card.style.setProperty('--gy', ((y + .5) * 100).toFixed(0) + '%');
    card.classList.add('tilting');
  };
  const untilt = e => {
    const card = e.target.closest && e.target.closest('.card');
    if (!card) return;
    card.classList.remove('tilting');
    ['--rx', '--ry'].forEach(p => card.style.removeProperty(p));
  };
  const lib = el('library');
  lib.addEventListener('pointermove', tilt);
  lib.addEventListener('pointerdown', tilt);
  ['pointerleave', 'pointerup', 'pointercancel', 'pointerout'].forEach(t => lib.addEventListener(t, untilt, true));

  // A mesa do deck e o leque do topo giram de leve com a rolagem e com o ponteiro.
  let ticking = false, px = 0, py = 0;
  const update = () => {
    ticking = false;
    const root = document.documentElement.style;
    root.setProperty('--scroll', Math.min(scrollY / 500, 1).toFixed(3));
    root.setProperty('--px', px.toFixed(3));
    root.setProperty('--py', py.toFixed(3));
  };
  const ask = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
  addEventListener('scroll', ask, { passive: true });
  addEventListener('pointermove', e => {
    px = e.clientX / innerWidth - .5; py = e.clientY / innerHeight - .5; ask();
  }, { passive: true });
}

/* ───────── Início ───────── */
if (!loadFromHash()) deck = store.get('dm_draft', []).filter(k => BY_KEY[k]).slice(0, DECK_SIZE);
drawDeck();
drawLibrary();
drawSaved();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
