/* 付箋（38.23）：作中の書き置き・メモを、本文に貼った付箋の見た目で出す
   ［付箋 貼り方=横 色=黄 ペン=黒 傾き=左 動き=書く 速さ=ゆっくり］
   1行めの文字
   2行めの文字
   ［／付箋］
   文の中に書くと、小さい付箋になる（押すと開く）：本を返した［付箋 貼り方=小 色=ピンク］返すの、／来週でいいよ。［／付箋］。
   読む画面（index.html）と、演出ビュー（fx.js）の両方で使う */
(function (global) {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const COLORS = { '黄': ['#fff2a0', '#efc93a'], 'ピンク': ['#ffc4d3', '#f58aa8'], '水色': ['#bfe6f5', '#67b9dd'], '黄緑': ['#d7efa8', '#9dc952'], '白': ['#fffdf5', '#cfc6b2'] };
  const PENS = { '黒': '#3a3a40', '青': '#1f3fa8', '赤': '#b3122a', '鉛筆': '#5d5d66' };
  const TILT = { '左': -2, '右': 2, 'なし': 0 }, CLOSE = '［／付箋］';
  const OPEN_RE = /^［付箋([\s　][^］\n]*)?］$/;
  const oneRe = () => /［付箋([\s　][^］\n]*)?］((?:(?!［／?付箋)[^\n])*)［／付箋］/g;
  function attrs(s) {
    const a = {}; String(s || '').split(/[\s　]+/).filter(Boolean).forEach(x => { const j = x.search(/[=＝]/); if (j > 0) a[x.slice(0, j)] = x.slice(j + 1); else if (COLORS[x]) a.色 = x; else if (/^(横|小|小さい)$/.test(x)) a.貼り方 = x; });
    return a;
  }
  const form = a => /^小/.test((a && a.貼り方) || '') ? 'tab' : /^横/.test((a && a.貼り方) || '') ? 'side' : 'mid';
  const split = t => String(t || '').split(/\n|／/);
  /* 書き方をそろえる：1行ぜんぶが付箋 → 3行の形。「貼り方=小」の3行の形 → 1行の形 */
  function norm(text) {
    let t = String(text == null ? '' : text); if (t.indexOf('［付箋') < 0) return t;
    t = t.replace(/^[ \t　]*［付箋([\s　][^］\n]*)?］[ \t　]*\n((?:(?![ \t　]*［／?付箋)[^\n]*\n)*?)[ \t　]*［／付箋］[ \t　]*$/gm, (m, ps, body) => form(attrs(ps)) === 'tab' ? '［付箋' + (ps || '') + '］' + body.split('\n').map(x => x.trim()).filter(Boolean).join('／') + CLOSE : m);
    return t.split('\n').map(line => {
      if (line.indexOf('［付箋') < 0) return line;
      const m = line.trim().match(/^［付箋([\s　][^］\n]*)?］((?:(?!［／?付箋)[^\n])*)［／付箋］$/);
      return m && form(attrs(m[1])) !== 'tab' ? '［付箋' + (m[1] || '') + '］\n' + split(m[2]).join('\n') + '\n' + CLOSE : line;
    }).join('\n');
  }
  const vars = a => { const c = COLORS[a.色] || COLORS['黄'], k = PENS[a.ペン] || PENS['黒'], n = Number(a.傾き), r = TILT[a.傾き] != null ? TILT[a.傾き] : a.傾き && isFinite(n) ? Math.max(-12, Math.min(12, n)) : -2; return { c, k, r, st: '--c:' + c[0] + ';--d:' + c[1] + ';--k:' + k + ';--r:' + r + 'deg' }; };
  const trim = L => { L = (L || []).map(x => String(x).trim()); while (L.length && !L[0]) L.shift(); while (L.length && !L[L.length - 1]) L.pop(); return L; };
  /* o: { w(text)→html 文字の書き方, cls, extra } */
  function html(a, rows, o) {
    a = a || {}; o = o || {}; const v = vars(a), w = o.w || esc, L = trim(rows), mv = /^なし/.test(a.動き || '') ? 'none' : /書/.test(a.動き || '') ? 'write' : 'stick';
    return '<div class="' + (o.cls ? 'fxfsn ' + o.cls : 'fxfsn') + ' ' + (form(a) === 'side' ? 'side' : 'mid') + '" data-mv="' + mv + '" data-sp="' + esc(a.速さ || '') + '" data-r="' + v.r + '" style="' + v.st + '"' + (o.extra || '') + '><div class="fsn">' + (L.length ? L : ['']).map(l => '<div class="fl">' + (l ? w(l) : '') + '</div>').join('') + '</div></div>';
  }
  function tab(a, text) { const v = vars(a || {}); return '<button type="button" class="fxfst" data-fs="' + esc(split(text).map(x => x.trim()).join('\n')) + '" aria-label="付箋を開く" style="' + v.st + '"></button>'; }
  /* 小さい付箋を押したら、その近くに開く。外を押すと閉じる */
  let pop = null;
  function close() { if (!pop) return; const b = pop.btn; pop.el.remove(); pop = null; try { if (b.isConnected) b.focus({ preventScroll: true }); } catch (e) {} }
  function open(btn) {
    close(); const el = document.createElement('div'); el.className = 'fxfsp'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', '付箋');
    el.innerHTML = '<div class="fsn" tabindex="-1" style="' + esc(btn.getAttribute('style') || '') + '">' + btn.dataset.fs.split('\n').map(l => '<div class="fl">' + esc(l) + '</div>').join('') + '</div>';
    const host = btn.closest('#reader-content-text'); if (host) el.style.fontSize = getComputedStyle(host).fontSize;
    document.body.appendChild(el); pop = { el, btn };
    const n = el.firstChild, r = btn.getBoundingClientRect(), w = n.offsetWidth, h = n.offsetHeight, W = document.documentElement.clientWidth, H = global.innerHeight, up = r.bottom + 10 + h > H - 8 && r.top - 10 - h >= 8;
    n.style.left = Math.max(10, Math.min(W - w - 10, r.left + r.width / 2 - w / 2)) + 'px'; n.style.top = Math.max(8, Math.min(H - h - 8, up ? r.top - 10 - h : r.bottom + 10)) + 'px';
    try { if (!global.matchMedia('(prefers-reduced-motion: reduce)').matches) n.animate([{ opacity: 0, scale: '.4' }, { opacity: 1, scale: '1' }], { duration: 200, easing: 'cubic-bezier(.2,.9,.3,1.1)' }); } catch (e) {}
    try { n.focus({ preventScroll: true }); } catch (e) {}
    el.addEventListener('click', e => { e.stopPropagation(); if (e.target === el) close(); });
    ['wheel', 'touchmove'].forEach(t => el.addEventListener(t, e => { if (e.target === el) close(); }, { passive: true }));
  }
  if (global.document) {
    document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.fxfst'); if (!b) return; e.preventDefault(); e.stopPropagation(); open(b); }, true);
    document.addEventListener('keydown', e => { if (!pop) return; if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); } if (/^(Escape|Arrow|Page| )/.test(e.key)) close(); }, true);
    global.addEventListener('resize', close); global.addEventListener('popstate', close);
  }
  /* 貼られる動き。o: { wait(ms)→Promise<bool>, still, stick()音, pen()音 } */
  async function run(el, o) {
    o = o || {}; const p = el.querySelector('.fsn'), mv = el.dataset.mv; el.style.visibility = ''; if (!p || o.still || mv === 'none') return;
    const sp = ({ 'とてもゆっくり': 2.4, 'ゆっくり': 1.6, '速い': .55, 'とても速い': .3 })[el.dataset.sp] || 1, chs = [];
    if (mv === 'write') {
      const tw = document.createTreeWalker(p, 4), ns = []; while (tw.nextNode()) if (tw.currentNode.data.trim()) ns.push(tw.currentNode);
      ns.forEach(t => { const f = document.createDocumentFragment(); for (const ch of t.data) { const s = document.createElement('i'); s.className = 'fsc'; s.textContent = ch; f.appendChild(s); chs.push(s); } t.replaceWith(f); });
    }
    let stop = false; const done = () => { stop = true; if (!chs.length) return; const ps = new Set(chs.map(s => s.parentNode).filter(Boolean)); chs.splice(0).forEach(s => s.replaceWith(s.textContent)); ps.forEach(x => x.normalize()); };
    if (mv === 'write') el.addEventListener('click', done, { once: true });
    const r = Number(el.dataset.r) || 0;
    try { p.animate([{ opacity: 0, transform: 'translateY(-30px) rotate(' + (r + 7) + 'deg) scale(1.14)' }, { opacity: 1, transform: 'translateY(-4px) rotate(' + (r + 2) + 'deg) scale(1.04)', offset: .6 }, { opacity: 1, transform: 'rotate(' + r + 'deg) scale(.985)', offset: .8 }, { opacity: 1, transform: 'rotate(' + r + 'deg) scale(1)' }], { duration: 460, easing: 'ease-out' }); } catch (e) {}
    if (!await o.wait(290)) { done(); return; } if (o.stick) o.stick();
    if (mv !== 'write') return;
    if (!await o.wait(520)) { done(); return; }
    for (const s of [...chs]) { if (stop) return; s.classList.add('on'); if (o.pen && s.textContent.trim() && Math.random() < .6) o.pen(); if (!await o.wait((70 + Math.random() * 70) * sp)) { done(); return; } }
    done();
  }
  global.FxFusen = { OPEN_RE, CLOSE, COLORS, PENS, oneRe, attrs, form, split, norm, html, tab, open, close, run };
})(typeof window !== 'undefined' ? window : globalThis);
