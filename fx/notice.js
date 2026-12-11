/* ゲーム通知：ゲームのアップデート・更新中・運営からのお知らせ・緊急メンテナンス
   囲むだけ　［ゲーム通知］[アップデートがあります]［／ゲーム通知］　← 1行だけなら細い帯。種類は言葉から決まる
   何行も　　［ゲーム通知 形=アップデート 見た目=スマホ 版=1.0→2.0］
   　　　　　追加：新しいエリアが開きます
   　　　　　［／ゲーム通知］
   読む画面（index.html）と、演出ビュー（fx.js）の両方で使う。
   本文にある字は「字」として出し、本文にない字（ボタン・札の見出し・時間）は data-t（CSS の ::before）で出す。
   こうすると、選ぶ・読み上げ・ページの切れ目の字の数がずれない */
(function (global) {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NAME = 'ゲーム通知', OPEN_RE = /^［ゲーム通知([\s　][^］\n]*)?］$/, CLOSE = '［／ゲーム通知］';
  const P = {
    dl: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>', ok: '<path d="m5 12 5 5 9-10"/>', bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4"/>',
    warn: '<path d="M12 4 2.800 20h18.400zM12 10v5M12 17.600v.2"/>', spin: '<path d="M12 4a8 8 0 1 1-7.500 5.200"/>',
    coin: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/>', potion: '<path d="M9 3h6M10 3v6l-4.500 8a2.500 2.500 0 0 0 2.200 4h8.600a2.500 2.500 0 0 0 2.200-4L14 9V3M7.500 15h9"/>',
    ticket: '<path d="M3 8h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zM14 8v10"/>', gem: '<path d="M7 4h10l4 6-9 10L3 10zM3 10h18M9 10l3 10 3-10"/>', gift: '<path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7C8 7 8 3 10 3s2 4 2 4 0-4 2-4 2 4-2 4"/>'
  };
  const svg = k => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (P[k] || P.bell) + '</svg>';
  const ic = k => '<div class="gn-ic' + (k === 'spin' ? ' sp' : '') + '">' + svg(k) + '</div>';
  const giftIc = s => /金貨|コイン|ゴールド|お金|ポイント/.test(s) ? 'coin' : /薬|ポーション|エリクサー/.test(s) ? 'potion' : /札|券|チケット|スクロール|巻物/.test(s) ? 'ticket' : /石|ジェム|ダイヤ|結晶|宝石/.test(s) ? 'gem' : 'gift';

  /* ---- 言葉から種類を決める ---- */
  const KINDS = { 'アップデート': 'up', '更新': 'up', '更新中': 'run', 'ダウンロード': 'run', 'お知らせ': 'news', '運営': 'news', 'メンテナンス': 'mt', 'メンテ': 'mt', '緊急メンテナンス': 'mt' };
  function guess(t) {
    t = String(t || '');
    if (/メンテ|障害|サーバー?(?:が|を|の)?(?:停止|ダウン|落ち)/.test(t)) return 'mt';
    if (/(?:更新|アップデート|アプデ|ダウンロード|インストール|再起動|パッチ|適用|同期)(?:を|が)?(?:[^。\n]{0,8})?(?:しています|しております|中(?:です)?(?:[。．.…！!\s]|$)|を?開始し)|\d\s*[%％]/.test(t)) return 'run';
    if (/アップデート|アプデ|バージョン|更新|パッチ|ver\.?\s*\d/i.test(t)) return 'up';
    return 'news';
  }
  const toneOf = t => /失敗|エラー|中断|警告|緊急|危険|強制|メンテ|停止|障害/.test(t) ? 'red' : '';
  const COLS = { '青': '', '赤': 'red', '金': 'gold', '茶': 'gold', '黄土': 'gold', '緑': 'green', '紫': 'violet', '黒': 'black', '白': 'white' };
  const strip = l => { const m = String(l).trim().match(/^[\[［【]\s*([^\[\]［］【】]+?)\s*[\]］】]$/); return m ? m[1] : String(l).trim(); };
  const boxed = l => /^[\[［【][^\[\]［］【】]+[\]］】]$/.test(String(l).trim());

  /* ---- 1行の書き方を、3行の形にそろえる（［ゲーム通知 文=…］／［ゲーム通知］…［／ゲーム通知］）---- */
  function norm(src) {
    src = String(src == null ? '' : src); if (src.indexOf('［ゲーム通知') < 0) return src;
    return src.split('\n').map(line => {
      const l = line.trim(); let m;
      if ((m = l.match(/^［ゲーム通知([\s　][^］]*?)?[\s　]文[=＝]([\s\S]+)］$/)) && l.indexOf(CLOSE) < 0) return '［ゲーム通知' + (m[1] || '') + '］\n' + m[2].trim() + '\n' + CLOSE;
      if ((m = l.match(/^［ゲーム通知([\s　][^］]*)?］(.+?)［／ゲーム通知］$/))) return '［ゲーム通知' + (m[1] || '') + '］\n' + m[2].trim() + '\n' + CLOSE;
      return line;
    }).join('\n');
  }

  /* ---- 中身を読む ---- */
  const CH = { '追加': 'new', '新規': 'new', '解放': 'new', '強化': 'new', '変更': 'chg', '調整': 'chg', '修正': 'fix', '削除': 'del', '廃止': 'del', '終了': 'del', '弱体化': 'del' };
  const NW = { '重要': 'imp', '緊急': 'imp', 'イベント': 'ev', '不具合': 'bug', '障害': 'bug', 'お知らせ': 'inf', '更新': 'inf' };
  const BTN = /^(?:確認(?:する)?|はい|いいえ|(?:今すぐ)?(?:更新|再起動|アップデート|ダウンロード)(?:する)?|あとで(?:する)?|後で(?:する)?|閉じる|受け取る|OK|YES|NO|同意(?:する)?|拒否(?:する)?|キャンセル|スキップ|詳細(?:を見る)?)$/i;
  const TIME = /^(\d{1,3}):(\d{2})(?::(\d{2}))?$/;
  const secOf = v => { const m = String(v).trim().match(TIME); return !m ? null : m[3] != null ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2]; };
  const fmt = (s, long) => { const z = n => String(n).padStart(2, '0'); return long ? z(s / 3600 | 0) + ':' + z((s % 3600) / 60 | 0) + ':' + z(s % 60) : z(s / 60 | 0) + ':' + z(s % 60); };
  const gtag = t => { const m = t.match(/(追加|解放|開放|新しい|登場|変更|調整|修正|改善|削除|廃止|終了|使えなく)/); return !m ? '' : /追加|解放|開放|新しい|登場/.test(m[1]) ? '追加' : /変更|調整/.test(m[1]) ? '変更' : /修正|改善/.test(m[1]) ? '修正' : '削除'; };
  function parse(a, L) {
    a = a || {}; const rows = (L || []).map(x => String(x).trim()).filter(x => x && !/^[━─ー＝=─–\-]{3,}$/.test(x));
    const all = rows.join('\n'), kind = KINDS[a.形] || guess((a.題 || '') + '\n' + all);
    const o = { kind, title: a.題 || '', sub: a.説明 || '', ver: a.版 || a.バージョン || '', size: a.容量 || '', items: [], btns: null, steps: [], timer: null, pct: a.止まる ? Math.max(0, Math.min(100, parseInt(a.止まる) || 0)) : null, done: '', fail: '', later: '', titleRow: false };
    o.one = rows.length === 1 && !a.題 && !(kind === 'run' && a.形) && a.大きさ !== '窓' && !/^(?:追加|変更|修正|削除|ボタン|作業|品)[：:]/.test(rows[0]);
    if (o.one) { o.text = strip(rows[0]); const pm = o.text.match(/(\d{1,3})\s*[%％]/); if (pm) o.pct = Math.min(100, +pm[1]); return o; }
    rows.forEach((l, i) => {
      let m = l.match(/^([^：:「」『』。、｜\[\]［］【】]{1,14}?)\s*[：:]\s*(.+)$/); if (m && /^\d+$/.test(m[1])) m = null;
      const bs = l.match(/[\[［【][^\[\]［］【】]{1,14}[\]］】]/g);
      if (i > 0 && bs && l.replace(/[\[［【][^\[\]［］【】]{1,14}[\]］】]/g, '').replace(/[\s　\/／・]/g, '') === '' && bs.every(x => BTN.test(strip(x)))) { o.btns = (o.btns || []).concat(bs.map(strip)); return; }
      if (m) {
        const k = m[1].trim(), v = m[2].trim(), s = secOf(v);
        if (/^(?:題|タイトル)$/.test(k)) { o.title = v; o.titleRow = true; return; }
        if (k === '説明') { o.sub = v; o.subRow = true; return; }
        if (k === 'ボタン') { o.btns = v === 'なし' ? [] : v.split(/[／\/｜]/).map(x => x.trim()).filter(Boolean); return; }
        if (k === '作業') { v.split('｜').forEach(x => x.trim() && o.steps.push(x.trim())); return; }
        if (k === '完了') { o.done = v; return; } if (k === '失敗') { o.fail = v; return; }
        if (/^(?:あとで|後で|拒否)$/.test(k)) { o.later = v; return; }
        if (k === '止まる') { o.pct = Math.max(0, Math.min(100, parseInt(v) || 0)); return; }
        if (/^(?:版|バージョン)$/.test(k) && /[→＞>]/.test(v)) { o.ver = v; return; }
        if (/^(?:容量|サイズ)$/.test(k)) { o.size = v; return; }
        if (s != null && (/まで$|残り|自動|カウント/.test(k))) { o.timer = { k: /^自動/.test(k) ? '' : k, s, long: String(v).split(':').length > 2, auto: /自動/.test(k) }; return; }
        if (/^(?:品|報酬|補償|配布|プレゼント|お詫び|お詫びの品|お詫び品)$/.test(k)) { o.items.push({ t: 'gift', k, v: v.split(/[／｜、]/).map(x => x.trim()).filter(Boolean).map(x => { const q = x.match(/^(.+?)\s*([×xX✕]\s*[\d,]+|[\d,]+\s*(?:枚|個|本|冊|G|コイン))$/); return q ? [q[1].trim(), q[2].trim()] : [x, '']; }) }); return; }
        if (NW[k] && (v.indexOf('｜') >= 0 || kind === 'news')) {
          let ps = v.split('｜').map(x => x.trim()), neu = false, date = ''; if (ps.length > 1 && /^NEW$/i.test(ps[ps.length - 1])) { neu = true; ps.pop(); }
          if (ps.length > 1 && /^[\d０-９][\d０-９\/．.\-月日:：\s]*$/.test(ps[0])) date = ps.shift();
          o.items.push({ t: 'news', k, c: NW[k], date, title: ps[0] || '', body: ps.slice(1).join('／').split('／').map(x => x.trim()).filter(Boolean), neu }); return;
        }
        if (CH[k]) { o.items.push({ t: 'ch', k, c: CH[k], v }); return; }
        o.items.push({ t: 'kv', k, v }); return;
      }
      const bl = l.match(/^[・\-－*●▪•‣]\s*(.+)$/);
      if (bl) { const g = kind === 'news' ? '' : gtag(bl[1]); o.items.push({ t: 'ch', k: g, c: g ? CH[g] : '', v: bl[1], auto: true }); return; }
      if (kind === 'run') { const pm = l.match(/^([^。]{0,20}?)\s*[（(]?(\d{1,3})\s*[%％][)）]?[。…]*$/); if (pm) { o.pct = Math.min(100, +pm[2]); if (pm[1].trim()) o.items.push({ t: 'p', v: pm[1].trim() }); return; } }
      if (i === 0 && !o.title && rows.length > 1 && l.length <= 28) { o.title = strip(l); o.titleRow = true; return; }
      if (/^[◆■▼▶★☆◇]\s*\S/.test(l) && l.length < 24) { o.items.push({ t: 'h', v: l.replace(/^[◆■▼▶★☆◇]\s*/, '') }); return; }
      if (boxed(l) && l.length < 20 && /^[【]/.test(l)) { o.items.push({ t: 'h', v: strip(l) }); return; }
      o.items.push({ t: 'p', v: strip(l) });
    });
    if (o.btns == null) o.btns = kind === 'up' ? ['更新する', 'あとで'] : kind === 'mt' && o.items.some(x => x.t === 'gift') ? ['受け取る'] : [];
    return o;
  }

  /* ---- 絵にする。w(字, 番号) は、読む画面が、読み上げ用の span で包むため ---- */
  const DEF = { up: ['アップデートがあります', 'dl'], run: ['更新しています', 'spin'], news: ['運営からのお知らせ', 'bell'], mt: ['メンテナンスのお知らせ', 'warn'] };
  const dt = (cls, t, tag) => '<' + (tag || 'div') + ' class="' + cls + '" data-t="' + esc(t) + '"></' + (tag || 'div') + '>';
  function build(a, L, opt) {
    a = a || {}; opt = opt || {}; const o = parse(a, L), out = [], T = s => { out.push(String(s)); return opt.w ? opt.w(String(s), out.length - 1) : esc(s); };
    const app = /スマホ|アプリ|ゲーム/.test(a.見た目 || ''), own = a.色 != null && COLS[a.色] != null, tone = own ? COLS[a.色] : o.kind === 'mt' ? 'red' : toneOf(o.one ? o.text : o.title);
    const root = (cls, body, st) => '<div class="' + (opt.cls ? opt.cls + ' ' : '') + 'fxgn ' + cls + ' ' + (app ? 'app' : 'sys') + (tone ? ' ' + tone : '') + (/^(?:小|小さめ)$/.test(a.大きさ || '') || opt.small ? ' small' : '') + '" data-gk="' + o.kind + '"' + (st || '') + (opt.extra || '') + '>' + body + '<div class="gn-end"></div></div>';
    if (o.one) {
      const fin = /完了|成功|終わりました|終了しました|済みました/.test(o.text), bad = /失敗|エラー|中断/.test(o.text), run = o.kind === 'run' && !bad;
      const h = root('gn1', ic(bad || tone === 'red' ? 'warn' : fin ? 'ok' : DEF[o.kind][1]) + '<div class="gn-tx">' + T(o.text) + '</div>' + (run ? '<div class="gn-bar" data-p="' + (o.pct == null ? 100 : o.pct) + '"><u style="width:' + (o.pct == null ? 100 : o.pct) + '%"></u></div>' : ''));
      return { html: h, rows: out, o };
    }
    const D0 = DEF[o.kind], H = [];
    H.push('<div class="gn-h">' + ic(tone === 'red' && o.kind !== 'run' ? 'warn' : D0[1]) + '<div class="gn-ti">' + (o.title ? '<div class="gn-b1">' + T(o.title) + '</div>' : dt('gn-b1', D0[0])) + (o.sub ? '<div class="gn-sm">' + T(o.sub) + '</div>' : '') + '</div></div>');
    if (o.ver || (o.size && o.kind !== 'run')) { const v = String(o.ver).split(/\s*(?:→|＞|>)\s*/); H.push('<div class="gn-v">' + (v.length > 1 ? dt('v0', v[0]) + '<div class="ar"></div>' : '') + (o.ver ? dt('v1', v[v.length - 1]) : '') + (o.size ? dt('sz', o.size) : '') + '</div>'); }
    if (o.kind === 'run') {
      const p = o.pct == null ? 100 : o.pct;
      H.push('<div class="gn-p" data-p="' + p + '" data-size="' + esc(o.size) + '">' + dt('pc', p) + '<div class="gn-bar"><u style="width:' + p + '%"></u></div></div>');
      if (o.steps.length) H.push('<div class="gn-st">' + o.steps.map((s, i) => { const n = o.steps.length, st = p >= (i + 1) / n * 100 - .01 ? 'ok' : p >= i / n * 100 ? 'on' : ''; return '<div class="s ' + st + '"><div class="m">' + svg('ok') + '</div><div>' + T(s) + '</div></div>'; }).join('') + '</div>');
    }
    const timer = (big) => o.timer ? '<div class="' + (big ? 'gn-c' : 'gn-t') + '" data-s="' + o.timer.s + '"' + (o.timer.long ? ' data-long="1"' : '') + (o.timer.auto ? ' data-auto="1"' : '') + '>' + dt('k', o.timer.k || '自動で更新するまで') + dt('n', fmt(o.timer.s, o.timer.long)) + '</div>' : '';
    if (o.kind === 'mt') H.push(timer(true));
    const I = o.items; let headed = false;
    for (let i = 0; i < I.length;) {
      const t = I[i].t; let j = i; while (j < I.length && I[j].t === t) j++; const g = I.slice(i, j); i = j;
      if (t === 'p') H.push('<div class="gn-px">' + g.map(x => '<p>' + T(x.v) + '</p>').join('') + '</div>');
      else if (t === 'h') H.push(g.map(x => '<div class="gn-s">' + T(x.v) + '</div>').join(''));
      else if (t === 'ch') { if (!headed && o.kind === 'up' && !g[0].auto) H.push(dt('gn-s', '変わること')); H.push('<div class="gn-l">' + g.map(x => '<div class="r">' + (x.k ? (x.auto ? '<div class="gt gt-' + x.c + '" data-t="' + esc(x.k) + '"></div>' : '<div class="gt gt-' + x.c + '">' + T(x.k) + '</div>') : '<div class="dot"></div>') + '<div class="x">' + T(x.v) + '</div></div>').join('') + '</div>'); }
      else if (t === 'kv') H.push('<div class="gn-d">' + g.map(x => '<div class="k">' + T(x.k) + '</div><div class="x">' + T(x.v) + '</div>').join('') + '</div>');
      else if (t === 'gift') g.forEach(x => H.push((x.k === '品' ? dt('gn-s', o.kind === 'mt' ? 'お詫びの品' : '受け取れる品') : '<div class="gn-s">' + T(x.k) + '</div>') + '<div class="gn-g">' + x.v.map(y => '<div class="c"><div class="gi">' + svg(giftIc(y[0])) + '</div><div class="nm">' + T(y[0]) + '</div>' + (y[1] ? '<div class="q">' + T(y[1]) + '</div>' : '') + '</div>').join('') + '</div>'));
      else if (t === 'news') {
        const ks = [...new Set(g.map(x => x.k))];
        if (ks.length > 1) H.push('<div class="gn-tabs">' + ['すべて'].concat(ks).map((k, n) => '<button type="button" class="' + (n ? '' : 'on') + '" data-gn="tab" data-t="' + esc(k) + '" aria-label="' + esc(k) + '"></button>').join('') + '</div>');
        const op = g.findIndex(x => x.body.length);
        H.push('<div class="gn-n">' + g.map((x, n) => '<div class="it' + (n === op ? ' op' : '') + (x.body.length ? ' has' : '') + '" data-k="' + esc(x.k) + '"><div class="h"' + (x.body.length ? ' data-gn="item" role="button" tabindex="0"' : '') + '><div class="i1"><div class="gt gt-' + x.c + '">' + T(x.k) + '</div>' + (x.date ? '<div class="da">' + T(x.date) + '</div>' : '') + (x.neu ? dt('nw', 'NEW') : '') + '</div><div class="i2">' + T(x.title) + '</div></div>' + (x.body.length ? '<div class="bd">' + x.body.map(y => '<p>' + T(y) + '</p>').join('') + '</div>' : '') + '</div>').join('') + '</div>');
      }
      headed = t === 'h';
    }
    if (o.kind === 'run' && (o.done || o.fail)) H.push('<div class="gn-fin ' + (o.fail && o.pct != null && o.pct < 100 ? 'bad' : 'ok') + '">' + T(o.fail && o.pct != null && o.pct < 100 ? o.fail : o.done || o.fail) + '</div>');
    if (o.kind !== 'mt') H.push(timer(false));
    if (o.btns.length) H.push('<div class="gn-b">' + o.btns.map((b, n) => '<button type="button" class="' + (n ? '' : 'm') + '" data-gn="btn" data-n="' + n + '" data-t="' + esc(b) + '" aria-label="' + esc(b) + '"></button>').join('') + '</div>');
    if (!out.length) out.push('​');
    const meta = ' data-steps="' + esc(JSON.stringify(o.steps)) + '" data-size="' + esc(o.size) + '" data-done="' + esc(o.done) + '" data-fail="' + esc(o.fail) + '" data-later="' + esc(o.later) + '"' + (o.pct != null ? ' data-stop="' + o.pct + '"' : '');
    return { html: root('gnw', H.join(''), meta), rows: out, o };
  }
  const html = (a, L, opt) => build(a, L, opt).html, plain = (a, L) => build(a, L).rows;

  /* ---- 動き ----  env: { wait(ms)→Promise<bool>, sfx(name), vib(p), still, skip() } */
  const anim = (el, kf, o) => { try { return el.animate(kf, o); } catch (e) { return null; } };
  const E = env => Object.assign({ wait: ms => new Promise(r => setTimeout(() => r(true), ms)), sfx() {}, vib() {}, still: false, skip: () => false }, env || {});
  async function climb(box, to, sec, env, steps, size) {   // ％を、ためたり進んだりしながら上げる
    const pc = box.querySelector('.pc'), u = box.querySelector('u'), n = steps ? steps.length : 0, T0 = sec * 1000; let t = 0, v = 0, last = -1;
    const stops = [.18, .37, .64, .82, .93].map(x => x + Math.random() * .04);
    const put = x => { x = Math.round(x); if (pc) pc.dataset.t = x; if (u) u.style.width = x + '%'; for (let i = 0; i < n; i++) steps[i].className = 's ' + (x >= (i + 1) / n * 100 - .01 ? 'ok' : x >= i / n * 100 ? 'on' : ''); const k = n ? Math.floor(x / 100 * n) : Math.floor(x / 25); if (k !== last) { last = k; env.sfx('tick'); } };
    put(0);
    while (v < to) {
      if (env.skip()) break; if (!await env.wait(70)) return false;
      t += 70; const near = stops.some(s => Math.abs(v / to - s) < .012); v = Math.min(to, v + to * 70 / T0 * (near ? .22 : 1.25 + Math.random() * .5)); put(v); if (t > T0 * 2.5) break;
    }
    put(to); return true;
  }
  const timers = new WeakMap();
  function tick(el, env, onZero) {   // 残り時間を、1秒ずつ減らす
    const c = el.querySelector('.gn-c,.gn-t'); if (!c || timers.has(el)) return; let s = +c.dataset.s; const n = c.querySelector('.n'), long = !!c.dataset.long;
    const id = setInterval(() => { if (!el.isConnected || el.dataset.gstop) { clearInterval(id); timers.delete(el); return; } if (s <= 0) return; s--; n.dataset.t = fmt(s, long); if (!long && s <= 5) { c.classList.add('hot'); env.sfx(s ? 'tick' : 'warn'); } if (!s) { clearInterval(id); onZero && onZero(); } }, 1000);
    timers.set(el, id);
  }
  function finish(el, text, bad) {
    const b = el.querySelector('.gn-b'); if (!b) return; const d = document.createElement('div'); d.className = 'gn-done' + (bad ? ' bad' : ''); d.innerHTML = '<div class="gn-ic">' + svg(bad ? 'warn' : 'ok') + '</div>' + dt('x', text);
    b.querySelectorAll('button').forEach(x => { x.disabled = true; }); b.style.minHeight = b.offsetHeight + 'px'; b.replaceChildren(d);
  }
  /* 「更新する」：窓の上に更新中をかぶせ、終わったら元の窓にもどす（下の文がずれない） */
  async function update(el, env) {
    if (el.dataset.gstop) return; el.dataset.gstop = '1';
    const d = el.dataset; let steps = []; try { steps = JSON.parse(d.steps || '[]'); } catch (e) {} if (!steps.length) steps = ['データを受け取る', '書き換える', '再起動する'];
    const to = d.stop != null ? +d.stop : 100, bad = to < 100;
    if (!env.still) {
      const ov = document.createElement('div'); ov.className = 'gn-ov'; ov.setAttribute('aria-hidden', 'true');
      ov.innerHTML = '<div class="gn-h">' + ic('spin') + '<div class="gn-ti">' + dt('gn-b1', '更新しています') + '</div></div><div class="gn-p">' + dt('pc', 0) + '<div class="gn-bar"><u></u></div></div><div class="gn-st">' + steps.map(s => '<div class="s"><div class="m">' + svg('ok') + '</div>' + dt('x', s) + '</div>').join('') + '</div>';
      el.appendChild(ov); if (el.offsetHeight < 260) ov.classList.add('tight'); anim(ov, [{ opacity: 0 }, { opacity: 1 }], { duration: 260 });
      const ok = await climb(ov, to, 4.2, env, [...ov.querySelectorAll('.s')]); if (!ok || !el.isConnected) return;
      if (bad) { ov.classList.add('bad'); env.sfx('err'); env.vib([60, 40, 60, 40, 160]); anim(el, [{ transform: 'translateX(0)' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'none' }], { duration: 120, iterations: 3 }); ov.querySelector('.gn-b1').dataset.t = '更新が止まりました'; }
      if (!await env.wait(bad ? 1300 : 500)) return;
      if (!bad) { anim(ov, [{ filter: 'brightness(1)' }, { filter: 'brightness(6)', opacity: 1 }, { filter: 'brightness(1)', opacity: 0 }], { duration: 620, easing: 'ease-out' }); if (!await env.wait(560)) return; }
      ov.remove();
    }
    finish(el, bad ? d.fail || '更新に失敗しました' : d.done || '更新が終わりました', bad); if (!bad) { env.sfx('done'); env.vib([30, 60, 30]); }
  }
  function later(el, env) {   // 「あとで」に返事があれば、それを出して、ボタンは残す
    const t = el.dataset.later; env.vib([50, 30, 50]);
    if (!t) { el.dataset.gstop = '1'; env.sfx('tick'); finish(el, 'あとで更新します'); return Promise.resolve(); }
    env.sfx('warn'); const b = el.querySelector('[data-gn="btn"][data-n="1"]'); if (b) b.disabled = true;
    const n = document.createElement('div'); n.className = 'gn-say'; n.setAttribute('role', 'status'); n.dataset.t = t; el.appendChild(n); if (!env.still) anim(el, [{ transform: 'none' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: 110, iterations: 3 });
    return new Promise(r => setTimeout(() => { n.remove(); r(false); }, 2200));
  }
  function press(t, env) {   // ボタン・見出し・札。押したら true
    const b = t.closest && t.closest('[data-gn]'), el = b && b.closest('.fxgn'); if (!el || b.disabled) return false; env = E(env); const k = b.dataset.gn;
    if (k === 'item' || k === 'tab') {
      const list = el.querySelector('.gn-n'); if (!list.style.height) { list.style.height = getComputedStyle(list).height; list.style.overflowY = 'auto'; }   // 高さを止めて、下の文をずらさない
      env.sfx('tick');
      if (k === 'item') { const it = b.parentElement, on = it.classList.contains('op'); list.querySelectorAll('.it.op').forEach(x => x.classList.remove('op')); if (!on) { it.classList.add('op', 'read'); list.scrollTop = Math.max(0, it.offsetTop - list.offsetTop - 2); } }
      else { el.querySelectorAll('.gn-tabs button').forEach(x => x.classList.toggle('on', x === b)); const w = b.dataset.t, first = b === b.parentElement.firstElementChild; list.querySelectorAll('.it').forEach(x => { x.style.display = first || x.dataset.k === w ? '' : 'none'; }); list.scrollTop = 0; }
      return true;
    }
    const w = b.dataset.t, n = +b.dataset.n; env.vib(20); let r = null;
    if (el.dataset.gk === 'up' && n === 0 && !/閉じる|確認|キャンセル/.test(w)) r = update(el, env);
    else if (/あとで|後で|いいえ|拒否|NO|キャンセル|スキップ/i.test(w)) r = later(el, env);
    else if (/受け取/.test(w)) { el.dataset.got = '1'; el.querySelectorAll('.gn-g .c').forEach((x, i) => { if (!env.still) anim(x, [{ transform: 'scale(1)', filter: 'brightness(1)' }, { transform: 'scale(1.12)', filter: 'brightness(1.7)' }, { transform: 'none', filter: 'brightness(1)' }], { duration: 480, delay: i * 130 }); setTimeout(() => env.sfx('coin'), env.still ? 0 : i * 130); }); finish(el, '受け取りました'); }
    else { env.sfx('tick'); finish(el, /閉じる/.test(w) ? '読みました' : '確認しました'); }
    Promise.resolve(r).then(x => { if (x !== false && el._gnDone) el._gnDone(); });
    return true;
  }
  /* 出てくる動き。block=true なら、アップデートのボタンが押されるまで待つ（演出ビュー） */
  async function run(el, env, block) {
    env = E(env); el.style.visibility = ''; el.style.opacity = ''; const red = el.classList.contains('red'), one = el.classList.contains('gn1'), k = el.dataset.gk;
    if (env.still) return;
    env.sfx(red ? 'warn' : 'open'); env.vib(red ? [60, 40, 60] : [30, 50, 30]);
    if (one) {
      anim(el, el.classList.contains('app') ? [{ transform: 'translateY(-26px)', opacity: 0 }, { transform: 'translateY(3px)', opacity: 1, offset: .7 }, { transform: 'none' }] : [{ clipPath: 'inset(-12px 50% -12px 50%)', filter: 'brightness(2.600)' }, { clipPath: 'inset(-12px -12px -12px -12px)', filter: 'brightness(1)' }], { duration: 520, easing: 'cubic-bezier(.2,.8,.3,1)' });
      const bar = el.querySelector('.gn-bar'); if (bar) await climb(el, +bar.dataset.p, 2.6, env); else await env.wait(520); return;
    }
    const parts = [...el.children].filter(x => !x.matches('.gn-end')), kids = parts.flatMap(x => x.matches('.gn-l,.gn-d,.gn-n,.gn-g,.gn-st') ? [...x.children] : [x]), pb = el.querySelector('.gn-p'), st = [...el.querySelectorAll('.gn-st .s')], fin = el.querySelector('.gn-fin');
    anim(el, [{ transform: 'scaleY(.04)', opacity: 0, filter: 'brightness(3)' }, { transform: 'scaleY(.04)', opacity: 1, offset: .3 }, { transform: 'none', filter: 'none' }], { duration: 520, easing: 'cubic-bezier(.3,.7,.3,1)' });
    kids.forEach((x, i) => anim(x, [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 300, delay: 380 + Math.min(i, 14) * 70, fill: 'backwards', easing: 'ease-out' }));
    if (pb) { if (fin) fin.style.visibility = 'hidden'; pb.querySelector('.pc').dataset.t = 0; pb.querySelector('u').style.width = '0%'; }
    if (!await env.wait(420 + Math.min(kids.length, 14) * 70)) return;
    if (pb) { const to = +pb.dataset.p; if (!await climb(pb, to, 5, env, st)) return; if (fin) fin.style.visibility = ''; env.sfx(to < 100 ? 'err' : 'done'); env.vib(to < 100 ? [80, 40, 160] : [30, 60, 30]); if (to >= 100) { const si = el.querySelector('.gn-h .gn-ic'); if (si) { si.classList.remove('sp'); si.innerHTML = svg('ok'); } } else el.classList.add('halt'); }
    const auto = el.querySelector('.gn-t[data-auto]'), btn = el.querySelector('.gn-b button');
    tick(el, env, () => { if (auto && k === 'up') Promise.resolve(update(el, env)).then(() => el._gnDone && el._gnDone()); });
    if (block && k === 'up' && btn && !el.dataset.gstop) await Promise.race([new Promise(r => { el._gnDone = r; }), block]);
  }
  global.FxNotice = { NAME, OPEN_RE, CLOSE, norm, guess, parse, build, html, plain, run, press, looks: t => /アップデート|アプデ|メンテナンス|メンテ|運営|お知らせ|バージョン|パッチ|更新/.test(String(t || '')) };
})(typeof window !== 'undefined' ? window : this);
