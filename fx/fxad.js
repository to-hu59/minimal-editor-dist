/* 広告（38.26）：作中の広告・募集・公告を、貼り紙／画面の広告／公式の公告の見た目で出す
   ［広告枠 形=貼り紙 色=生成り 出した所=朝凪商会 動き=なし 札=なし］
   見習い募集のお知らせ        ← はじめの行が題
   いっしょに働く仲間を探しています。
   ［／広告枠］
   題と文が ［ ］ で囲まれた行なら、見た目では ［ ］ を出さない（元の文はそのまま）
   「広告」だけだと、本文に本当に出てくる ［広告］ の行とまざるので、印の名前は「広告枠」
   読む画面（index.html）と、演出ビュー（fx.js）の両方で使う */
(function (global) {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const CLOSE = '［／広告枠］', OPEN_RE = /^［広告枠([\s　][^］\n]*)?］$/;
  /* 形 → 色の名前 → [下地, 字, 飾り] */
  const FORMS = {
    '貼り紙': { '生成り': ['#f4e7c6', '#3b2a18', '#8a6334'], '白': ['#fbfaf4', '#2c2a28', '#77706a'], '古い紙': ['#dcc295', '#3a2510', '#6f4a20'] },
    '画面': { '紺': ['#173f63', '#26323d', '#bcd9f0'], '赤': ['#a3222f', '#33282a', '#ffd3d3'], '緑': ['#1d5b46', '#26332e', '#c4ead9'], '黒': ['#22242a', '#2b2d33', '#cfd2da'] },
    '公告': { '白': ['#fffdf8', '#22242b', '#2c2f38'], '新聞': ['#e7e3d8', '#26241f', '#3b3831'] }
  };
  const EDGE = { '貼り紙': ['#b98a4a', '#f4e7c666'], '画面': ['#4b7fae', '#cfe2f266'], '公告': ['#5b5f6b', '#e4e4e866'] };
  function attrs(s) {
    const a = {}; String(s || '').split(/[\s　]+/).filter(Boolean).forEach(x => { const j = x.search(/[=＝]/); if (j > 0) a[x.slice(0, j)] = x.slice(j + 1); else if (FORMS[x]) a.形 = x; });
    return a;
  }
  const form = a => { const f = (a && a.形) || ''; return /画面|ネット|スマホ/.test(f) ? '画面' : /公告|公式|新聞/.test(f) ? '公告' : '貼り紙'; };
  const color = a => { const C = FORMS[form(a)]; return C[a && a.色] ? a.色 : Object.keys(C)[0]; };
  /* 1行ぜんぶが広告 → 3行の形（改行は「／」） */
  function norm(text) {
    const t = String(text == null ? '' : text); if (t.indexOf('［広告枠') < 0) return t;
    return t.split('\n').map(l => { const m = l.trim().match(/^［広告枠([\s　][^］\n]*)?］((?:(?!［／?広告枠)[^\n])+)［／広告枠］$/); return m ? '［広告枠' + (m[1] || '') + '］\n' + m[2].split('／').join('\n') + '\n' + CLOSE : l; }).join('\n');
  }
  /* ［ ］ で囲まれた行（何行かにまたがってもよい）から、かっこだけを外す。文の中の演出の印は、さわらない */
  function bare(L) {
    L = L.slice(); const O = '［[', C = '］]';
    for (let i = 0; i < L.length; i++) {
      const k = L[i] ? O.indexOf(L[i][0]) : -1; if (k < 0) continue;
      for (let j = i, n = 0; j < L.length && n < 12; j++, n++) {
        const s = j === i ? L[j].slice(1) : L[j], e = s.search(/[［\[］\]]/); if (e < 0) continue;
        if (s[e] === C[k] && e === s.length - 1 && !(j === i && !s.slice(0, -1).trim()) && s[0] !== '／') { if (j === i) L[i] = s.slice(0, -1).trim(); else { L[i] = L[i].slice(1).trim(); L[j] = s.slice(0, -1).trim(); i = j; } }
        break;
      }
    }
    return L;
  }
  const WORD = /募集|公告|広告|告知|知らせ|案内|求人|採用|開催|発表|入荷|セール/;
  /* 中の行 → [{ k：by 出した所／h 題／p 文／gap 空き, t }]。読み上げの文も、この順にそろえる */
  function rows(a, src) {
    const L = bare((src || []).map(x => String(x).trim())); while (L.length && !L[0]) L.shift(); while (L.length && !L[L.length - 1]) L.pop();
    const out = []; let by = String((a && a.出した所) || '').trim(); if (!L.length) return by ? [{ k: 'by', t: by }] : [];
    const full = L.filter(Boolean); let h = L[0]; if (full.length === 1 && h.length > 34) return (by ? [{ k: 'by', t: by }] : []).concat({ k: 'p', t: h });
    if (!by) { const m = h.match(/^([^\s　｜《［]{1,14})[\s　]+(\S[\s\S]{2,})$/); if (m && WORD.test(m[2]) && !WORD.test(m[1])) { by = m[1]; h = m[2]; } }
    if (by) out.push({ k: 'by', t: by }); out.push({ k: 'h', t: h }); let i = 1; while (i < L.length && !L[i]) i++;
    for (; i < L.length; i++) out.push(L[i] ? { k: 'p', t: L[i] } : { k: 'gap', t: '' }); return out;
  }
  /* o: { w(text)→html 文字の書き方, cls, extra } */
  function html(a, src, o) {
    a = a || {}; o = o || {}; const f = form(a), c = FORMS[f][color(a)], w = o.w || esc, R = rows(a, src), cls = { '貼り紙': 'paper', '画面': 'net', '公告': 'pub' }[f];
    const one = r => r.k === 'gap' ? '<div class="ag"></div>' : '<div class="a' + r.k + (r.k === 'h' && r.t.length > 24 ? ' long' : '') + '">' + w(r.t) + '</div>', hd = R.filter(r => r.k === 'by' || r.k === 'h'), bd = R.filter(r => r.k === 'p' || r.k === 'gap');
    return '<div class="fxadk' + (o.cls ? ' ' + o.cls : '') + '" data-mv="' + (/^なし/.test(a.動き || '') ? 'none' : cls) + '" style="--b:' + c[0] + ';--k:' + c[1] + ';--d:' + c[2] + '"' + (o.extra || '') + '><div class="adk ' + cls + (f === '画面' && !/^なし/.test(a.札 || '') ? ' tagged' : '') + '">' + (hd.length ? '<div class="ahd">' + hd.map(one).join('') + '</div>' : '') + (bd.length || !hd.length ? '<div class="abd">' + bd.map(one).join('') + '</div>' : '') + '</div></div>';
  }
  /* 出てくる動き。o: { wait(ms)→Promise<bool>, still, stick()音 } */
  async function run(el, o) {
    o = o || {}; const p = el.querySelector('.adk'), mv = el.dataset.mv; el.style.visibility = ''; if (!p || o.still || mv === 'none') return;
    const K = mv === 'paper' ? [[{ opacity: 0, transform: 'translateY(-26px) rotate(3deg) scale(1.08)' }, { opacity: 1, transform: 'translateY(-3px) rotate(.6deg) scale(1.02)', offset: .6 }, { opacity: 1, transform: 'rotate(-.8deg) scale(.99)', offset: .8 }, { opacity: 1, transform: 'rotate(-.8deg) scale(1)' }], 460] : mv === 'net' ? [[{ opacity: 0, transform: 'translateY(26px)' }, { opacity: 1, transform: 'none' }], 380] : [[{ opacity: 0 }, { opacity: 1 }], 620];
    try { p.animate(K[0], { duration: K[1], easing: 'ease-out' }); } catch (e) {}
    if (!await o.wait(mv === 'paper' ? 290 : K[1])) return; if (mv === 'paper' && o.stick) o.stick();
  }
  global.FxAd = { OPEN_RE, CLOSE, FORMS, EDGE, attrs, form, color, norm, rows, html, run };
})(typeof window !== 'undefined' ? window : globalThis);
