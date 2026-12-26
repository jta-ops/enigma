/*
 * Enigma: a one-player card game with two packs.
 * Card art handling and desktop styling are based on Solitaire by Akop Karapetyan
 * (https://github.com/0xe1f/solitaire), Apache License 2.0. The game rules here are new.
 */
'use strict';

// --- Cards. A card is a number 0-103: two packs of four suits of thirteen. ---
const SUITS = ['S', 'H', 'C', 'D'];              // also the row order of the card sheet
const suitOf = (id) => Math.floor(id / 13) % 4;
const rankOf = (id) => id % 13 + 1;
const isRed  = (id) => suitOf(id) % 2 === 1;
const COLS = 8, CARDS = 104;

// --- Rules ---
// `lower` may sit on `upper`: exactly one rank down, and the other colour
const fits = (lower, upper) => rankOf(lower) === rankOf(upper) - 1 && isRed(lower) !== isRed(upper);
const isRun = (cards) => cards.every((c, i) => i === 0 || fits(c, cards[i - 1]));

function canDropOnColumn(g, cards, col) {
    const pile = g.cols[col];
    return pile.length ? fits(cards[0], pile[pile.length - 1]) : rankOf(cards[0]) === 13;
}
function canDropOnPile(g, card, p) {
    const pile = g.piles[p];
    if (!pile.length) return rankOf(card) === 1;
    const top = pile[pile.length - 1];
    return suitOf(top) === suitOf(card) && rankOf(card) === rankOf(top) + 1;
}
const findPile = (g, card) => g.piles.findIndex((_, p) => canDropOnPile(g, card, p));

// 'piles' = all 8 ace piles reach the king; 'columns' = 8 full runs from king to ace
function winType(g) {
    if (g.piles.every((p) => p.length === 13)) return 'piles';
    if (g.cols.every((c) => c.length === 13 && rankOf(c[0]) === 13 && isRun(c))) return 'columns';
    return null;
}
// Any legal move left, not counting a king's column hopping into another empty one
function hasMove(g) {
    return g.cols.some((pile, c) => {
        if (!pile.length) return false;
        if (findPile(g, pile[pile.length - 1]) >= 0) return true;
        for (let i = pile.length - 1; i >= 0; i--) {
            const run = pile.slice(i);
            if (!isRun(run)) break;
            for (let t = 0; t < COLS; t++) {
                if (t !== c && canDropOnColumn(g, run, t) && (g.cols[t].length || i > 0)) return true;
            }
        }
        return false;
    });
}
function newGame() {
    const deck = Array.from({ length: CARDS }, (_, i) => i);
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    const g = { stock: deck, cols: Array.from({ length: COLS }, () => []), piles: Array.from({ length: 8 }, () => []) };
    dealInto(g);
    return g;
}
function dealInto(g) {
    for (let c = 0; c < COLS; c++) g.cols[c].push(g.stock.pop());
}

// --- State, saving, undo ---
const $ = (id) => document.getElementById(id);
const options = { timed: true, statusBar: true, autoAces: false, deck: 12 };
let game = null, history = [], elapsed = 0, started = false, won = null, stuck = false;

const store = {
    get(k) { try { return JSON.parse(localStorage.getItem('enigma2.' + k)); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('enigma2.' + k, JSON.stringify(v)); } catch (e) { /* play on unsaved */ } },
};
const save = () => store.set('game', { game, history: history.slice(-250), elapsed, started });
function validGame(g) {
    try {
        const all = [g.stock, ...g.cols, ...g.piles].flat();
        return g.cols.length === 8 && g.piles.length === 8 && all.length === CARDS && new Set(all).size === CARDS
            && all.every((c) => Number.isInteger(c) && c >= 0 && c < CARDS);
    } catch (e) { return false; }
}

function change(fn) {                             // every move goes through here
    const before = positions();
    history.push(JSON.stringify(game));
    fn();
    started = true;
    if (options.autoAces) sendAces();
    settle(before);
}
function sendAces() {
    for (let c = 0; c < COLS; c++) {
        const pile = game.cols[c];
        while (pile.length && rankOf(pile[pile.length - 1]) === 1) game.piles[findPile(game, pile[pile.length - 1])].push(pile.pop());
    }
}
function settle(before) {
    won   = winType(game);
    stuck = !won && !game.stock.length && !hasMove(game);
    save();
    updateStatus();
    animateFrom(before);
    if (won) setTimeout(() => { if (won && !reveal && !winning) startReveal('!WINNER!', startWin); }, 500);
}
// Giving up on a game: the cards spell it out, then a new game is dealt
function lose() {
    if (reveal || won) return;
    drag = null;
    flights = new Map();
    startReveal('YOU LOSE', startNewGame);
}
function startNewGame() {
    reveal = null;
    stopWin();
    game = newGame(); history = []; elapsed = 0; started = false; drag = null;
    if (options.autoAces) sendAces();
    settle(new Map());
    const from = [L.STOCK_X, L.TOP_Y];
    animateFrom(new Map(game.cols.flat().map((c) => [c, from])));
}
function dealRow() {
    if (won || reveal) return;
    if (!game.stock.length) { showDialog('dlg-restart'); $('restart-no').focus(); return; }
    change(() => dealInto(game));
}
function undo() {
    if (!history.length) return;
    reveal = null;
    stopWin();
    const before = positions();
    game = JSON.parse(history.pop());
    settle(before);
}

// --- Layout, in logical units ---
const LOGICAL_W = 720, CARD_W = 71, CARD_H = 96, SHEET_COLS = 13, SCALE = 3;
const STEP = 79;
const L = { STOCK_X: 9, TOP_Y: 7, COL_Y: 114, x: (i) => 9 + STEP * (i + 1) };
const canvas = $('board');
const ctx = canvas.getContext('2d');
const dpr = () => window.devicePixelRatio || 1;
const viewScale = () => canvas.width / LOGICAL_W;
const logicalH = () => canvas.height / viewScale();

function fan(col) {                               // spacing, squeezed when a column is long
    const n = game.cols[col].length;
    return n < 2 ? 20 : Math.max(9, Math.min(20, (logicalH() - L.COL_Y - CARD_H - 6) / (n - 1)));
}
function positions() {
    const m = new Map();
    if (!game) return m;
    game.cols.forEach((pile, c) => { const dy = fan(c); pile.forEach((id, i) => m.set(id, [L.x(c), L.COL_Y + i * dy])); });
    game.piles.forEach((pile, p) => pile.forEach((id) => m.set(id, [L.x(p), L.TOP_Y])));
    game.stock.forEach((id) => m.set(id, [L.STOCK_X, L.TOP_Y]));
    return m;
}

// --- Drawing ---
const sheet = new Image();
let sheetReady = false, deckFrame = 0;
// Sheet tile numbers of each card back; several tiles = animated
const DECKS = [[52], [53], [54], [55], [56], [57], [60, 59, 58, 59], [61], [62], [63, 64], [65, 66, 67, 66], [68, 69, 70, 69], [71, 72, 73, 74]];
const TILE_DONE = 76, TILE_SLOT = 77;

function tile(g, n, x, y) {
    if (!sheetReady) return;
    g.drawImage(sheet, n % SHEET_COLS * CARD_W * SCALE, Math.floor(n / SHEET_COLS) * CARD_H * SCALE, CARD_W * SCALE, CARD_H * SCALE, x, y, CARD_W, CARD_H);
}
const face = (id) => suitOf(id) * 13 + rankOf(id) - 1;
function drawCard(id, x, y, showing = 99) {
    tile(ctx, face(id), x, y);
    if (showing < 30 && sheetReady) {             // covered: whole rank and suit, side by side
        const n = face(id), s = SCALE, sx = n % 13 * CARD_W, sy = Math.floor(n / 13) * CARD_H;
        const h = Math.min(14, showing - 3), w = 10 * h / 14, cw = rankOf(id) > 10 ? 9 : 10; // courts have a frame beside the rank
        ctx.fillStyle = '#fff';
        ctx.fillRect(x + 1.5, y + 2, CARD_W - 3, showing);
        ctx.drawImage(sheet, (sx + 2) * s, (sy + 4) * s, cw * s, 14 * s, x + 4, y + 3, w * cw / 10, h);
        ctx.drawImage(sheet, (sx + 2) * s, (sy + 18) * s, cw * s, 11 * s, x + 7 + w, y + 3, w * cw / 10, h * 11 / 14);
    }
}

let flights = new Map();                          // card -> { from, t0 }
const FLIGHT_MS = 190;
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
function animateFrom(before) {
    flights = new Map();
    if (!calm.matches) {
        const now = performance.now(), after = positions();
        let i = 0;
        for (const [id, to] of after) {
            const from = before.get(id);
            if (!from || (Math.abs(from[0] - to[0]) < 1 && Math.abs(from[1] - to[1]) < 1)) continue;
            const dealt = from[0] === L.STOCK_X;
            flights.set(id, { from, t0: now + (dealt ? 45 * i++ : 0) });
        }
    }
    render();
    if (flights.size) requestAnimationFrame(flyLoop);
}
function flyLoop() {
    const now = performance.now();
    for (const [id, f] of flights) if (now >= f.t0 + FLIGHT_MS) flights.delete(id);
    render();
    if (flights.size) requestAnimationFrame(flyLoop);
}

function render() {
    if (!game || winning || !canvas.width) return;
    const k = viewScale();
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = '#008000';
    ctx.fillRect(0, 0, LOGICAL_W, logicalH());

    // Stock: one card of thickness for every three rows left
    const rows = game.stock.length / COLS;
    if (rows) {
        const thick = Math.ceil(rows / 3);
        for (let i = 0; i < thick; i++) tile(ctx, DECKS[options.deck][i === thick - 1 ? deckFrame % DECKS[options.deck].length : 0], L.STOCK_X - 3 + i * 1.5, L.TOP_Y - 2 + i);
    } else tile(ctx, TILE_DONE, L.STOCK_X, L.TOP_Y);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px Tahoma, Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(rows ? `${rows} row${rows === 1 ? '' : 's'}` : 'No more', L.STOCK_X + CARD_W / 2, 122);
    ctx.fillText(rows ? 'left' : 'rows', L.STOCK_X + CARD_W / 2, 137);

    const held = new Set(drag ? drag.cards : []);
    const flying = [];
    const now = performance.now();
    const put = (id, x, y, showing) => {
        if (held.has(id)) return;
        const f = flights.get(id);
        if (f) flying.push([id, f, x, y]); else drawCard(id, x, y, showing);
    };
    for (let p = 0; p < 8; p++) {
        const pile = game.piles[p];
        let i = pile.length - 1;                  // the card that is resting on top
        while (i >= 0 && (held.has(pile[i]) || flights.has(pile[i]))) i--;
        if (i >= 0) drawCard(pile[i], L.x(p), L.TOP_Y); else tile(ctx, TILE_SLOT, L.x(p), L.TOP_Y);
        for (let j = i + 1; j < pile.length; j++) put(pile[j], L.x(p), L.TOP_Y);
    }
    for (let c = 0; c < COLS; c++) {
        const pile = game.cols[c], dy = fan(c);
        if (!pile.length) tile(ctx, TILE_SLOT, L.x(c), L.COL_Y);
        pile.forEach((id, i) => put(id, L.x(c), L.COL_Y + i * dy, i < pile.length - 1 && !held.has(pile[i + 1]) ? dy : 99));
    }
    for (const [id, f, x, y] of flying.sort((a, b) => a[1].t0 - b[1].t0 || a[3] - b[3])) {
        if (now < f.t0) { if (f.from[0] !== L.STOCK_X) drawCard(id, ...f.from); continue; }
        const t = Math.min(1, (now - f.t0) / FLIGHT_MS), e = 1 - (1 - t) ** 3;
        drawCard(id, f.from[0] + (x - f.from[0]) * e, f.from[1] + (y - f.from[1]) * e);
    }
    if (drag) drag.cards.forEach((id, i) => drawCard(id, drag.x, drag.y + i * drag.dy, i < drag.cards.length - 1 ? drag.dy : 99));
    if (reveal) { drawReveal(now); return; }
    if (stuck && !drag) banner('No moves left', 'Undo to try another way, or click here to restart');
    if (won) banner('You win!', won === 'piles' ? 'All 8 ace piles are complete' : 'All 8 columns run from king to ace');
}
function banner(title, text) {
    const y = bannerY();
    ctx.fillStyle = 'rgba(0,0,0,.72)';
    ctx.fillRect(110, y, 500, 88);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 28px "Trebuchet MS", Tahoma, sans-serif';
    ctx.fillText(title, 360, y + 38);
    ctx.font = '15px Tahoma, Verdana, sans-serif';
    ctx.fillText(text, 360, y + 66);
}
const bannerY = () => won ? logicalH() / 2 - 44 : logicalH() - 94;
const onBanner = (x, y) => y > bannerY() && y < bannerY() + 88 && x > 110 && x < 610;

function resizeCanvas() {
    if (winning) stopWin();
    canvas.width  = Math.round(canvas.clientWidth * dpr());
    canvas.height = Math.round(canvas.clientHeight * dpr());
    render();
}

// --- The cipher ending: the 8 end cards flip over and decode into 8 letters ---
let reveal = null;                                // { text, done, t0, spots }
const FLIP = 160, SPIN = 700, STAGGER = 130, HOLD = 1100;
const CIPHER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ!?#';
function startReveal(text, done) {
    // the newest card of each column, or the kings if the columns are all empty
    const onPiles = won === 'piles';
    const spots = Array.from({ length: 8 }, (_, i) => {
        const pile = onPiles ? game.piles[i] : game.cols[i];
        return { card: pile.length ? pile[pile.length - 1] : -1, col: i, onPiles };
    });
    reveal = { text, done, spots, t0: performance.now() - (calm.matches ? 1e4 : 0) };
    const mine = reveal;
    const end = performance.now() + (calm.matches ? 1800 : STAGGER * 7 + FLIP * 2 + SPIN + HOLD);
    const loop = () => {
        if (reveal !== mine) return;
        if (performance.now() >= end) { finishReveal(); return; }
        render();
        requestAnimationFrame(loop);
    };
    loop();
}
function finishReveal() {
    const { done } = reveal;
    reveal = null;
    done();
}
function drawReveal(now) {
    const win = reveal.text[0] === '!';
    reveal.spots.forEach(({ card, col, onPiles }, i) => {
        const t = now - reveal.t0 - i * STAGGER;
        const x = L.x(col), y = onPiles ? L.TOP_Y : L.COL_Y + Math.max(0, game.cols[col].length - 1) * fan(col);
        if (t < 0) return;                        // still showing its own face
        const wide = t < FLIP ? 1 - t / FLIP : Math.min(1, (t - FLIP) / FLIP);
        ctx.fillStyle = '#008000';                // hide the card while it is edge-on
        if (card >= 0) ctx.fillRect(x, y + (game.cols[col].length > 1 && !onPiles ? 3 : 0), CARD_W, CARD_H);
        ctx.save();
        ctx.translate(x + CARD_W / 2, y);
        ctx.scale(Math.max(.02, wide), 1);
        if (t < FLIP) {
            tile(ctx, card >= 0 ? face(card) : DECKS[options.deck][0], -CARD_W / 2, 0);
        } else {
            const locked = t >= FLIP * 2 + SPIN;
            const letter = locked ? reveal.text[i] : CIPHER[Math.floor(t / 55 + i * 7) % CIPHER.length];
            ctx.fillStyle = '#000';
            ctx.beginPath(); ctx.roundRect(-CARD_W / 2, 0, CARD_W, CARD_H, 4); ctx.fill();
            ctx.fillStyle = !locked ? '#fff' : win ? '#ffd34d' : '#c8141e';
            ctx.beginPath(); ctx.roundRect(-CARD_W / 2 + 1, 1, CARD_W - 2, CARD_H - 2, 3); ctx.fill();
            ctx.fillStyle = !locked ? '#8a8a8a' : win ? '#000' : '#fff';
            ctx.font = 'bold 58px "Courier New", Courier, monospace';
            ctx.textAlign = 'center';
            ctx.fillText(letter, 0, CARD_H / 2 + 19);
        }
        ctx.restore();
    });
}

// --- Winning: the classic bouncing cards ---
let winning = false, winFrame = 0;
function startWin() {
    if (!won || winning) return;
    if (calm.matches) { render(); return; }
    render();
    winning = true;
    const piles = (won === 'piles' ? game.piles : game.cols).map((p) => [...p]);
    const queue = [];
    for (let r = 0; r < 13; r++) piles.forEach((p, i) => queue.push([p.pop(), L.x(i), won === 'piles' ? L.TOP_Y : L.COL_Y]));
    let live = [], last = 0, wait = 0;
    const loop = (now) => {
        const dt = last ? Math.min(2, (now - last) / 16.7) : 1;
        last = now;
        wait -= dt;
        if (queue.length && wait <= 0 && live.length < 4) {
            const [id, x, y] = queue.shift();
            live.push({ id, x, y, vx: (Math.random() < .5 ? -1 : 1) * (2 + Math.random() * 4), vy: -Math.random() * 4 });
            wait = 14;
        }
        const floor = logicalH() - CARD_H;
        for (const p of live) {
            p.vy += .55 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
            if (p.y > floor) { p.y = floor; p.vy *= -.82; }
            drawCard(p.id, p.x, p.y);
        }
        live = live.filter((p) => p.x > -CARD_W && p.x < LOGICAL_W);
        if (live.length || queue.length) winFrame = requestAnimationFrame(loop); else stopWin();
    };
    winFrame = requestAnimationFrame(loop);
}
function stopWin() {
    cancelAnimationFrame(winFrame);
    winning = false;
    render();
}

// --- Mouse and touch ---
let drag = null, lastTap = { t: 0, card: -1 };
function toLogical(e) {
    const r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left) * LOGICAL_W / r.width, (e.clientY - r.top) * LOGICAL_W / r.width];
}
const colAt = (x) => { const i = Math.floor((x - 5) / STEP) - 1; return i >= 0 && i < COLS ? i : -1; };

canvas.addEventListener('pointerdown', (e) => {
    if (e.button || drag) return;
    const [x, y] = toLogical(e);
    if (reveal) { finishReveal(); return; }       // a click skips the ending
    if (winning) { stopWin(); return; }
    if ((won || stuck) && onBanner(x, y)) { if (won) startNewGame(); else lose(); return; }
    if (won) return;
    flights = new Map();
    if (x < L.STOCK_X + CARD_W + 4 && y < L.TOP_Y + CARD_H + 4) { dealRow(); return; }
    const c = colAt(x);
    if (c < 0 || y < L.COL_Y) return;             // cards on the ace piles stay there
    const pile = game.cols[c], dy = fan(c);
    if (!pile.length || y > L.COL_Y + (pile.length - 1) * dy + CARD_H) return;
    const i = Math.min(pile.length - 1, Math.floor((y - L.COL_Y) / dy));
    const cards = pile.slice(i);
    if (!isRun(cards)) return;                    // the cards on top don't follow on
    const py = L.COL_Y + i * dy;
    drag = { cards, from: c, i, dy, x: L.x(c), y: py, ox: x - L.x(c), oy: y - py, sx: x, sy: y, moved: false };
    canvas.setPointerCapture(e.pointerId);
    render();
});
canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [x, y] = toLogical(e);
    if (Math.hypot(x - drag.sx, y - drag.sy) > 4) drag.moved = true;
    drag.x = x - drag.ox; drag.y = y - drag.oy;
    render();
});
canvas.addEventListener('pointerup', () => {
    if (!drag) return;
    const d = drag, now = performance.now(), card = d.cards[0];
    if (!d.moved) {
        const twice = now - lastTap.t < 400 && lastTap.card === card;
        lastTap = { t: now, card };
        const p = d.cards.length === 1 ? findPile(game, card) : -1;
        drag = null;
        if (twice && p >= 0) change(() => game.piles[p].push(game.cols[d.from].pop())); else render();
        return;
    }
    const drop = findDrop(d);
    const held = d.cards.map((id, i) => [id, [d.x, d.y + i * d.dy]]);
    drag = null;
    if (!drop) { const m = positions(); held.forEach(([id, at]) => m.set(id, at)); animateFrom(m); return; }
    const move = () => {
        const cards = game.cols[d.from].splice(d.i);
        (drop.pile ? game.piles : game.cols)[drop.i].push(...cards);
    };
    change(move);
    // glide from where the cards were let go
    if (!calm.matches && !won) { const m = positions(); held.forEach(([id, at]) => m.set(id, at)); animateFrom(m); }
});
canvas.addEventListener('pointercancel', () => { drag = null; render(); });

function findDrop(d) {                            // the legal spot the held card overlaps most
    let best = null, most = 0;
    const consider = (x, y, spot) => {
        const a = Math.max(0, CARD_W - Math.abs(d.x - x)) * Math.max(0, CARD_H - Math.abs(d.y - y));
        if (a > most) { most = a; best = spot; }
    };
    for (let i = 0; i < 8; i++) {
        if (d.cards.length === 1 && canDropOnPile(game, d.cards[0], i)) consider(L.x(i), L.TOP_Y, { pile: true, i });
        if (i !== d.from && canDropOnColumn(game, d.cards, i)) consider(L.x(i), L.COL_Y + Math.max(0, game.cols[i].length - 1) * fan(i), { pile: false, i });
    }
    return best;
}

// --- Status bar and clock ---
function updateStatus() {
    const home = game.piles.reduce((n, p) => n + p.length, 0);
    $('st-score').textContent = options.statusBar ? `On ace piles: ${home} of ${CARDS}` : '';
    $('st-time').textContent = options.statusBar && options.timed ? `Time: ${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}` : '';
}
setInterval(() => {
    if (!game || !started || won || reveal || document.hidden || $('win-frame').classList.contains('min')) return;
    elapsed++;
    updateStatus();
    if (elapsed % 5 === 0) save();
}, 1000);
setInterval(() => {
    if (calm.matches || winning || !game || !game.stock.length || DECKS[options.deck].length < 2) return;
    deckFrame++;
    if (!drag && !flights.size) render();
}, 700);

// --- Menus and dialogs ---
let activeMenu = null;
function openMenu(id, btn) {
    closeMenu();
    const dd = $(id), r = btn.getBoundingClientRect();
    dd.style.left = r.left + 'px';
    dd.style.top = r.bottom + 'px';
    dd.hidden = false;
    btn.classList.add('active');
    activeMenu = { dd, btn };
}
function closeMenu() {
    if (!activeMenu) return;
    activeMenu.dd.hidden = true;
    activeMenu.btn.classList.remove('active');
    activeMenu = null;
}
document.addEventListener('pointerdown', (e) => {
    if (activeMenu && !activeMenu.dd.contains(e.target) && !activeMenu.btn.contains(e.target)) closeMenu();
});
for (const [b, m] of [['mb-game', 'dd-game'], ['mb-help', 'dd-help']]) {
    $(b).addEventListener('click', (e) => { if (activeMenu && activeMenu.dd.id === m) closeMenu(); else openMenu(m, e.currentTarget); });
}
function showDialog(id) { hideDialogs(); $('overlay').hidden = false; $(id).hidden = false; }
function hideDialogs() { $('overlay').hidden = true; document.querySelectorAll('.dialog').forEach((d) => { d.hidden = true; }); }

function handleMenuAction(action) {
    closeMenu();
    if (action === 'new') startNewGame();
    if (action === 'deal') dealRow();
    if (action === 'undo') undo();
    if (action === 'rules') showDialog('dlg-rules');
    if (action === 'about') showDialog('dlg-about');
    if (action === 'deck') { pendingBack = options.deck; showDialog('dlg-deck'); renderDeckChooser(); }
    if (action === 'options') {
        $('opt-timed').checked = options.timed;
        $('opt-statusbar').checked = options.statusBar;
        $('opt-aces').checked = options.autoAces;
        showDialog('dlg-options');
    }
}
document.querySelectorAll('.dd-item').forEach((el) => el.addEventListener('click', () => handleMenuAction(el.dataset.act)));
document.querySelectorAll('.dlg-close, #opts-cancel, #deck-cancel, #about-ok, #rules-ok, #restart-no').forEach((el) => el.addEventListener('click', hideDialogs));
$('opts-ok').addEventListener('click', () => {
    options.timed = $('opt-timed').checked;
    options.statusBar = $('opt-statusbar').checked;
    options.autoAces = $('opt-aces').checked;
    store.set('options', options);
    hideDialogs();
    updateStatus();
});
$('restart-yes').addEventListener('click', () => { hideDialogs(); lose(); });
let pendingBack = 12;
const PER_ROW = 5, PAD = 4;
function renderDeckChooser() {
    const dc = $('deck-chooser'), g = dc.getContext('2d');
    dc.width = PER_ROW * (CARD_W + PAD) + PAD;
    dc.height = Math.ceil(DECKS.length / PER_ROW) * (CARD_H + PAD) + PAD;
    DECKS.forEach((d, i) => {
        const x = PAD + i % PER_ROW * (CARD_W + PAD), y = PAD + Math.floor(i / PER_ROW) * (CARD_H + PAD);
        tile(g, d[0], x, y);
        if (i === pendingBack) { g.strokeStyle = '#e07000'; g.lineWidth = 3; g.strokeRect(x - 1, y - 1, CARD_W + 2, CARD_H + 2); }
    });
}
$('deck-chooser').addEventListener('click', (e) => {
    const dc = $('deck-chooser'), r = dc.getBoundingClientRect();
    const x = (e.clientX - r.left) * dc.width / r.width - PAD, y = (e.clientY - r.top) * dc.height / r.height - PAD;
    const i = Math.floor(y / (CARD_H + PAD)) * PER_ROW + Math.min(PER_ROW - 1, Math.floor(x / (CARD_W + PAD)));
    if (i >= 0 && i < DECKS.length) { pendingBack = i; renderDeckChooser(); }
});
$('deck-ok').addEventListener('click', () => { options.deck = pendingBack; deckFrame = 0; store.set('options', options); hideDialogs(); render(); });
document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    if (e.key === 'Escape') { closeMenu(); hideDialogs(); }
});

// --- Start ---
{
    const o = store.get('options');
    if (o) {
        for (const k of ['timed', 'statusBar', 'autoAces']) if (typeof o[k] === 'boolean') options[k] = o[k];
        if (DECKS[o.deck]) options.deck = o.deck;
    }
    sheet.onload = () => { sheetReady = true; render(); };
    sheet.src = 'cards-enigma.png';
    resizeCanvas();
    const s = store.get('game');
    if (s && validGame(s.game)) {
        game = s.game; history = Array.isArray(s.history) ? s.history : []; elapsed = s.elapsed | 0; started = !!s.started;
        won = winType(game); stuck = !won && !game.stock.length && !hasMove(game);
        updateStatus(); render();
    } else startNewGame();
    window.addEventListener('resize', resizeCanvas);
}
