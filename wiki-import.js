// 外で作ったWikiを、読書リーダーの項目の形にそろえる（文章・Markdown・JSON・Word(.docx)・HTML）。
// 画面は index.html がつくる。ここは、読み取りと、項目への入れ方だけ。
// 時点：はじめて入る説明や関係は、いつでも見える形で入れる。あとの時点で変わった説明・関係は「{{N話から}}」の印つきで足す
//（読書リーダーの Wiki は、読んだ所までのいちばん新しいものを出し、前のものは「前の説明」「過去」で見せる）
(function (global) {
  'use strict';

  // 逆から見たときの呼び方（矢印が一方向のときだけ使う）
  const REL_REVERSE = {
    父: '子', 母: '子', 父親: '子', 母親: '子', 親: '子', 息子: '親', 娘: '親', 子: '親', 子ども: '親', 子供: '親',
    夫: '妻', 妻: '夫', 兄: 'きょうだい', 姉: 'きょうだい', 弟: 'きょうだい', 妹: 'きょうだい',
    兄弟: 'きょうだい', 姉妹: 'きょうだい', きょうだい: 'きょうだい', 師匠: '弟子', 弟子: '師匠',
    上司: '部下', 部下: '上司', 先輩: '後輩', 後輩: '先輩', 主人: '従者', 従者: '主人', 敵: '敵',
  };
  const ARROW = /^(.+?)\s*(↔|⇔|<->|<=>|→|->|⇒)\s*(.+?)\s*(?:[：:]\s*(.*))?$/;
  const KIND_CAT = { people: '人物', groups: '組織', world: '場所', items: 'アイテム' };
  // 見出しの種類から決める項目の種類。世界観・家門の中は、名前でも見当をつける（「〜戦争」は用語など）
  // 世界観の中は、見出しの言葉で「用語」か「場所」かの見当を変える（「社会・法律・文化」の下は用語、「国家・地理」の下は場所）
  let worldFallback = '場所';
  const worldFallbackOf = t => /社会|法律|文化|制度|用語|設定|慣習|習慣/.test(t) ? '用語' : /国家|地理|地名|場所|地図/.test(t) ? '場所' : null;
  const catFor = (kind, name) => kind === 'world' ? guessCategory(name, worldFallback) : kind === 'groups' ? guessCategory(name, '組織') : (KIND_CAT[kind] || null);
  const BLOCK_KINDS = ['people', 'groups', 'world', 'items', 'wikitext', 'none'];
  const PRI = { wikitext: 3, card: 2, block: 2, line: 1, table: 1 };

  // 見出しの言葉 → 中身の種類（Markdown の「#」の見出しや、HTML の見出しに使う）
  function kindOf(title) {
    const t = String(title || '');
    if (!t) return null;
    if (/Wiki更新|更新判断|翻訳ログ|読書進捗/.test(t)) return 'skip';
    if (/[Ww]iki|判明情報/.test(t)) return 'wikitext';
    if (/伏線/.test(t)) return 'foreshadow';
    if (/あらすじ/.test(t)) return 'story';
    if (/注目ポイント|注目点|見どころ/.test(t)) return 'highlights';
    if (/相関|関係/.test(t)) return 'relations';
    if (/登場人物|人物紹介|主要人物|キャラ/.test(t)) return 'people';
    if (/家系|家門|勢力|所属|組織/.test(t)) return 'groups';
    if (/アイテム|能力|スキル|装備/.test(t)) return 'items';
    if (/世界観|国家|地理|地名|場所/.test(t)) return 'world';
    if (/進み具合|進捗|進行|時系列|年表/.test(t)) return 'progress';
    return null;
  }
  // 記号のない1行だけの見出しは、決まった言葉と同じときだけ（説明の文を見出しとまちがえないように）
  const BARE_HEAD = /^(登場人物|人物紹介|主要人物|キャラクター(紹介)?|家門・勢力|家系・所属・勢力|家門|勢力|関係性|人間関係|人物相関|相関図|関係|伏線|伏線・謎|伏線として残るもの|ジャンル別の進み具合|進み具合|あらすじ|詳しめあらすじ|注目ポイント|世界観|世界観・設定|アイテム|能力・アイテム|時系列|進捗|Wiki用テキスト)$/;

  // 名前から、種類の見当をつける（確認の画面で選び直せる）
  function guessCategory(name, fallback) {
    const n = String(name || '').trim();
    if (/(家|家門|一族|商会|商団|騎士団|ギルド|教団|神殿|魔塔|学院|学園|組織|派閥|軍|団)$/.test(n)) return '組織';
    if (/(戦争|戦役|事件|条約|革命|法|制度|文化|祭|儀式|作戦|計画|賞|勲章|事業)$/.test(n)) return '用語';
    if (/(国|王国|帝国|公国|大陸|海|川|山|湖|都|首都|町|村|城|邸|領|島|森|地方)$/.test(n) || /^(首都|王都|帝都)/.test(n)) return '場所';
    return fallback || '人物';
  }

  function cleanHead(s) {
    return String(s || '')
      .replace(/^\s*(#{1,6}\s*|[■◆◇▼▲★☆]\s*|【|\[)/, '')
      .replace(/^[\p{Extended_Pictographic}\u{FE0F}\u{200D}\s]+/u, '')
      .replace(/^(\d{1,2}|[①-⑳])\s*[.．、)）]?\s+/, '')   // 見出しの頭の番号（「10 事業」「① …」）
      .replace(/(】|\])\s*$/, '')
      .replace(/\*\*/g, '')
      .replace(/\s*[：:]\s*$/, '')
      .trim();
  }
  function stripLinks(s) { return String(s || '').replace(/\[\[|\]\]/g, '').trim(); }
  // 「マリエンヌ・ドレイク｜마리엔느 드레이크」→ 名前と、別の呼び方
  function splitName(raw) {
    const ps = stripLinks(raw).split(/\s*[｜|]\s*/).map(x => x.trim()).filter(Boolean);
    return { name: ps[0] || '', aliases: ps.slice(1) };
  }
  // 項目の名前らしいか（まとめの見出し・文・「第2章｜…」・「A × B」などは、項目にしない）
  const GENERIC = /その他|追記|一覧|概略|概要|関係|相関|知っている|知らない|総括|構造|分析|まとめ|メモ|考察|推移|変化|心理|状況|経緯|背景|詳細|功績|疑問|判明|記録|観察|主要|区間|目標|情報差|問題|凡例/;
  const GENERIC_JOIN = /^(社会|法律|文化|制度|政治|経済|宗教|歴史|地理|戦争|国家|事業|施設|重要|家門|勢力|能力|技能)(・(社会|法律|文化|制度|政治|経済|宗教|歴史|地理|戦争|国家|事業|施設|重要|家門|勢力|能力|技能))+$/;
  function looksLikeEntity(name) {
    const n = String(name || '').trim();
    if (!n || n.length > 24) return false;
    if (/[。、？！?!：:×⇔↔→]/.test(n)) return false;
    if (/^第\s*[0-9０-９]+\s*[章話巻部]/.test(n)) return false;
    return !GENERIC.test(n) && !GENERIC_JOIN.test(n);
  }
  function bulletOff(s) { return String(s || '').replace(/^\s*([*\-・●•]|\d+[.)、])\s*/, '').trim(); }

  // 「夫婦。表向きは…」→ 関係の名前「夫婦」、補足「表向きは…」。名前が長すぎるときは、全部を補足にする
  function splitLabel(rest) {
    const r = String(rest || '').trim();
    if (!r) return { label: '関連', note: '' };
    const cut = r.search(/[。（(]/);
    const head = cut >= 0 ? r.slice(0, cut).trim() : r;
    if (head && head.length <= 16) return { label: head, note: cut >= 0 ? r.slice(cut).replace(/^。/, '').trim() : '' };
    return { label: '関連', note: r };
  }
  function parseRelation(item) {
    const m = String(item || '').match(ARROW);
    if (!m) return null;
    const a = stripLinks(m[1]), b = stripLinks(m[3]);
    if (!a || !b || a.length > 30 || b.length > 30) return null;
    const directed = m[2] === '→' || m[2] === '->' || m[2] === '⇒';
    const { label, note } = splitLabel(m[4] || '');
    return { a, b, label, bLabel: directed ? (REL_REVERSE[label] || label) : label, note };
  }

  // 時点：「1-1-1 ～ 1-1-4」（最後の巻・章）、「第1巻 第1章」、「第12話」
  function detectTimepoint(text) {
    const t = String(text || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    // 「第1巻 第2章」と書いてあれば、それを先に使う（「2-1-1」のような番号の書き方より、はっきりしているので）
    let m = t.match(/第\s*(\d{1,3})\s*巻\s*[・ 　]?\s*第?\s*(\d{1,3})\s*章/);
    if (m) return { vol: Number(m[1]), chap: Number(m[2]), text: m[0] };
    m = t.match(/(\d{1,3})-(\d{1,3})-\d{1,3}\s*[～〜~\-－]\s*(\d{1,3})-(\d{1,3})-\d{1,3}/);
    if (m) return { vol: Number(m[3]), chap: Number(m[4]), text: m[0] };
    m = t.match(/第\s*(\d{1,4})\s*話/);
    if (m) return { ep: Number(m[1]), text: m[0] };
    return null;
  }

  function emptyParsed() {
    return { items: [], relations: [], foreshadow: [], progress: [], memo: [], synopsis: { sub: '', story: [], points: [] }, timepoint: null, figures: [] };
  }

  // 文章（.txt・.md・貼り付け・HTML から作った行）を読む
  function parseText(text, opt) {
    opt = opt || {};
    const out = emptyParsed();
    worldFallback = '場所';
    const src = String(text || '').replace(/^﻿/, '').replace(/\r/g, '');
    out.timepoint = detectTimepoint(opt.headText || src.slice(0, 2000));
    const byName = new Map();
    const itemOf = (name, cat) => {
      let it = byName.get(name);
      if (!it) { it = { name, category: cat || null, lines: [], aliases: [], pri: 0 }; byName.set(name, it); out.items.push(it); }
      else if (!it.category && cat) it.category = cat;
      return it;
    };
    const addLine = (it, line, pri) => {
      const l = String(line || '').trim(); if (!l) return;
      const am = l.match(/^別の呼び方\s*[：:]\s*(.+)$/);
      if (am) { for (const a of am[1].split(/[、,，|｜\/／]/).map(x => x.trim()).filter(Boolean)) if (a !== it.name && !it.aliases.includes(a)) it.aliases.push(a); return; }
      if (pri > it.pri) { it.lines = []; it.pri = pri; }
      if (!it.lines.includes(l)) it.lines.push(l);
    };
    let kind = opt.html ? 'pre' : 'none', title = null, block = null, blockPri = 0, memoTop = null;
    const memoPush = (t, line) => {
      let last = out.memo[out.memo.length - 1];
      if (!last || last.title !== t) { last = { title: t, lines: [] }; out.memo.push(last); }
      last.lines.push(line);
    };
    const setKind = (k, t) => { kind = k; title = t; block = null; };
    const lines = src.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      if (line.startsWith('@@LEAD ')) { out.synopsis.sub = line.slice(7).trim(); continue; }
      const mh = line.match(/^(#{1,6})\s+(.*)$/);
      const isBullet = /^([*\-・●•]|\d+[.)、])\s*/.test(line);
      const bare = !mh && !isBullet && line.length <= 30 ? cleanHead(line) : '';
      if (mh || (bare && BARE_HEAD.test(bare))) {
        const t = mh ? cleanHead(mh[2]) : bare, lv = mh ? mh[1].length : 2, k = kindOf(t);
        if (kind === 'pre' && !k) continue;   // HTML の表紙の部分は、読まない
        if (k) { setKind(k, t); memoTop = null; if (k === 'world') worldFallback = worldFallbackOf(t) || '場所'; continue; }
        if (kind === 'world') { const wf = worldFallbackOf(t); if (wf) worldFallback = wf; }
        // 決まった言葉でない見出し
        if (lv >= 3 && BLOCK_KINDS.includes(kind)) {
          // HTML のカードの外の見出し（人物の欄の「その他の新規人物」など）や、項目の名前らしくない見出しは、まとまりの見出しとして扱う
          const sp = splitName(t);
          if ((opt.html && kind === 'people') || !looksLikeEntity(sp.name)) { block = null; if (kind === 'none') title = t; continue; }
          block = itemOf(sp.name, catFor(kind, sp.name)); for (const a of sp.aliases) if (!block.aliases.includes(a)) block.aliases.push(a);
          blockPri = opt.html ? PRI.card : PRI.block; if (blockPri > block.pri) { block.lines = []; block.pri = blockPri; } continue;
        }
        if (lv >= 3 && kind === 'story') { out.synopsis.story.push('#### ' + t); continue; }
        if (lv >= 3 && kind === 'progress') { out.progress.push('**' + t + '**'); continue; }
        if (lv >= 3 && (kind === 'foreshadow' || kind === 'highlights' || kind === 'skip')) continue;
        if (lv >= 3 && kind === 'memo' && memoTop) { title = memoTop + '・' + t; block = null; continue; }   // 「感情変化・グロリア」のように、上の見出しを付ける
        setKind('memo', t); if (lv <= 2) memoTop = t; continue;
      }
      if (kind === 'pre' || kind === 'skip') continue;
      const bm = line.match(/^【([^】]{1,40})】\s*(.*)$/);
      if (bm && !bm[2] && kind !== 'story' && kind !== 'foreshadow' && kind !== 'progress' && kind !== 'highlights') {
        const sp = splitName(bm[1]);
        // まとめの欄のカード（「第1章｜喪失」など）や、項目の名前らしくないものは、メモの小見出しにする
        if (kind === 'memo' || !looksLikeEntity(sp.name)) { block = null; if (kind === 'memo' || kind === 'none') title = (memoTop ? memoTop + '・' : '') + cleanHead(bm[1]); continue; }
        const pri = kind === 'wikitext' ? PRI.wikitext : (opt.html ? PRI.card : PRI.block);
        block = itemOf(sp.name, catFor(kind, sp.name)); blockPri = pri;
        for (const a of sp.aliases) if (!block.aliases.includes(a)) block.aliases.push(a);
        if (pri > block.pri) { block.lines = []; block.pri = pri; }
        continue;
      }
      const item = bulletOff(line);
      if (!item) continue;
      if (kind === 'relations') {
        const r = parseRelation(item);
        if (r) out.relations.push(r); else memoPush(title || '関係', item);
        continue;
      }
      if (block && BLOCK_KINDS.includes(kind)) { addLine(block, item, blockPri); continue; }
      if (kind === 'people' || kind === 'groups' || kind === 'world' || kind === 'items') {
        const m = item.match(/^(.{1,30}?)\s*[：:]\s*(.*)$/);
        if (m && /[／\/]\s*[^／\/：:\s]{1,8}\s*[：:]/.test(m[2])) { memoPush(title || '凡例', item); continue; }   // 「緑：好意／赤：敵対」のような凡例は、項目にしない
        if (m) {
          const sp = splitName(m[1].replace(/[（(].*$/, ''));
          if (looksLikeEntity(sp.name)) { const it = itemOf(sp.name, catFor(kind, sp.name)); for (const a of sp.aliases) if (!it.aliases.includes(a)) it.aliases.push(a); if (m[2]) addLine(it, m[2], PRI.line); continue; }
          memoPush(title || '', item); continue;
        }
        if (kind === 'people' || kind === 'groups') { const sp = splitName(item.replace(/[（(].*$/, '')); if (looksLikeEntity(sp.name)) { itemOf(sp.name, catFor(kind, sp.name)); continue; } }
        memoPush(title || '世界観', item); continue;
      }
      if (kind === 'foreshadow') { out.foreshadow.push(item); continue; }
      if (kind === 'progress') { out.progress.push(item); continue; }
      if (kind === 'story') { out.synopsis.story.push(isBullet ? '- ' + item : item); continue; }
      if (kind === 'highlights') { out.synopsis.points.push('- ' + item); continue; }
      if (kind === 'wikitext') continue;   // Wiki用テキストの欄の、【名前】の外の行（説明書き）は入れない
      if (kind === 'none' && out.timepoint && line === out.timepoint.line) continue;
      if (kind === 'none' && i < 3 && detectTimepoint(line)) continue;   // 1行目などの「第1巻 第1章」は時点の印
      memoPush(title, item);
    }
    // 名だけの項目（「マリエンヌ」）は、その名で始まる項目（「マリエンヌ・ドレイク」）が1つだけあれば、そこに合わせる
    for (const it of out.items.slice()) {
      const full = out.items.filter(y => y !== it && y.name !== it.name && (String(y.name).startsWith(it.name + '・') || String(y.name).split(/[・･\s]/)[0] === it.name));
      if (full.length !== 1) continue;
      const y = full[0];
      for (const l of it.lines) if (!y.lines.includes(l)) y.lines.push(l);
      for (const a of it.aliases) if (!y.aliases.includes(a)) y.aliases.push(a);
      out.items.splice(out.items.indexOf(it), 1);
    }
    return out;
  }

  // HTML：見出し・段落・箇条書き・表・人物のカード・<pre> を、行にする（図・ボタン・目次は読まない）
  function htmlToLines(html) {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    const headText = (doc.title || '') + '\n' + ((doc.querySelector('header, .hero') || {}).textContent || '') + '\n' + doc.body.textContent.slice(0, 3000);
    // 図（SVG）：名前（aria-label・図の説明・すぐ前の見出し）を付けて取り出す。文書の見た目の指定も図の中に入れて、図だけで同じ見た目にする
    const figures = [];
    try {
      const styleText = [...doc.querySelectorAll('style')].map(s => s.textContent).join('\n');
      const varsM = styleText.match(/(?:body|:root)\s*\{([^{}]*--[a-zA-Z][^{}]*)\}/);
      const vars = varsM ? varsM[1].split(';').filter(x => /^\s*--/.test(x)).join(';') : '';
      let lastHead = '';
      for (const n of [...doc.body.querySelectorAll('h1, h2, h3, h4, summary, svg')]) {
        if (n.tagName.toLowerCase() !== 'svg') { lastHead = String(n.textContent || '').replace(/\s+/g, ' ').trim(); continue; }
        if (n.closest('button, nav, aside, .toolbar') || (n.parentElement && n.parentElement.closest('svg'))) continue;
        const vb = (n.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
        if (vb.length === 4 && vb[2] < 60 && vb[3] < 60) continue;   // 小さい印（アイコン）は、図にしない
        const fig = n.closest('figure'), cap = fig && fig.querySelector('figcaption');
        // 名前：短い aria-label → 短い図の説明 → すぐ前の見出し（長い説明文は、名前にしない）
        const aria = cleanHead(n.getAttribute('aria-label') || ''), capT = cleanHead(cap ? cap.textContent : ''), short = s => s && s.length <= 24 && !/[。、]/.test(s);
        let name = (short(aria) && aria) || (short(capT) && capT) || cleanHead(lastHead) || aria || capT || ('図' + (figures.length + 1));
        if (figures.some(f => f.name === name)) { let k = 2; while (figures.some(f => f.name === name + '（' + k + '）')) k++; name = name + '（' + k + '）'; }
        const c = n.cloneNode(true);
        c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        if (!c.getAttribute('width') && vb.length === 4) { c.setAttribute('width', String(vb[2])); c.setAttribute('height', String(vb[3])); }
        const st = doc.createElementNS('http://www.w3.org/2000/svg', 'style');
        st.textContent = styleText + '\nsvg{' + vars + ';font-family:"Noto Sans JP","Yu Gothic",sans-serif;background:#fff}';
        c.insertBefore(st, c.firstChild);
        figures.push({ name, svg: new XMLSerializer().serializeToString(c) });
      }
    } catch (e) { /* 図が読めなくても、文字の取り込みは続ける */ }
    doc.querySelectorAll('script, style, svg, noscript, template, button, nav, aside, footer, .toolbar, .copyrow, progress').forEach(n => n.remove());
    const out = [];
    const tx = n => String(n.textContent || '').replace(/\s+/g, ' ').trim();
    const table = tb => {
      const rows = [...tb.querySelectorAll('tr')].map(tr => [...tr.children].map(tx));
      const head = tb.querySelector('thead tr') ? rows.shift() : null;
      for (const r of rows) {
        if (!r.some(Boolean)) continue;
        if (/[⇔↔]|<->/.test(r[0])) { out.push('- ' + r[0] + '：' + r.slice(1).join(' ')); continue; }
        if (/^[★☆]+$/.test(r[0]) && r.length >= 2) { out.push('- ' + r[1] + (r.length > 2 ? '（' + r.slice(2).join('・') + '）' : '') + ' ' + r[0]); continue; }
        if (r.length === 1) { out.push('- ' + r[0]); continue; }
        if (r.length === 2) { out.push('- ' + r[0] + '：' + r[1]); continue; }
        out.push('- ' + r[0] + '：' + r.slice(1).map((v, i) => (head && head[i + 1] ? head[i + 1] + ' ' : '') + v).join(' / '));
      }
    };
    const card = n => {
      const h = n.querySelector('h1, h2, h3, h4'); if (!h) return false;
      out.push('【' + tx(h) + '】');
      const sm = n.querySelector('small'); if (sm) out.push('別の呼び方：' + tx(sm).replace(/[｜|]/g, '、'));
      for (const c of n.querySelectorAll('li, p, .role')) { if (c.closest('li') && c.tagName !== 'LI') continue; const s = tx(c); if (s) out.push(s); }
      return true;
    };
    const walk = n => {
      if (n.nodeType !== 1) return;
      const t = n.tagName.toLowerCase();
      if (n.classList.contains('lead')) { out.push('@@LEAD ' + tx(n)); return; }
      if (/^h[1-6]$/.test(t)) { out.push('#'.repeat(Math.min(4, Number(t[1]))) + ' ' + tx(n)); return; }
      if (t === 'summary') { out.push('## ' + tx(n)); return; }
      if (t === 'article' || n.classList.contains('profile') || n.classList.contains('card')) { if (card(n)) return; }
      if (t === 'li') { out.push('- ' + tx(n)); return; }
      if (t === 'p' || t === 'blockquote' || t === 'dd' || t === 'dt') { const s = tx(n); if (s) out.push(s); return; }
      if (t === 'pre') { out.push(...String(n.textContent || '').split('\n')); return; }
      if (t === 'table') { table(n); return; }
      if (!n.children.length) { const s = tx(n); if (s) out.push(s); return; }
      for (const c of n.children) walk(c);
    };
    walk(doc.body);
    return { text: out.join('\n'), headText, figures };
  }
  function parseHtml(html) {
    const { text, headText, figures } = htmlToLines(html);
    let p = parseText(text, { html: true, headText });
    if (!p.items.length && !p.relations.length && !p.synopsis.story.length) p = parseText(text, { headText });
    p.figures = figures;
    return p;
  }

  // JSON：{ "entries": [{ "name", "category", "text", "aliases" }], "relations": [{ "from", "to", "label", "back", "note" }], "memo": "…", "at": "第1巻 第1章" }
  function parseJson(obj) {
    const out = emptyParsed();
    const list = Array.isArray(obj) ? obj : (Array.isArray(obj && obj.entries) ? obj.entries : []);
    for (const e of list) {
      if (!e || !e.name) continue;
      const lines = String(e.text || e.desc || e.basic || '').split('\n').map(x => x.trim()).filter(Boolean);
      out.items.push({ name: stripLinks(e.name), category: String(e.category || '').trim() || null, lines, aliases: Array.isArray(e.aliases) ? e.aliases.map(String) : [], pri: 1 });
    }
    for (const r of (Array.isArray(obj && obj.relations) ? obj.relations : [])) {
      if (!r || !r.from || !r.to) continue;
      const label = String(r.label || '関連').trim(), back = String(r.back || '').trim();
      out.relations.push({ a: stripLinks(r.from), b: stripLinks(r.to), label, bLabel: back || REL_REVERSE[label] || label, note: String(r.note || '').trim() });
    }
    if (obj && obj.memo) { const ls = (Array.isArray(obj.memo) ? obj.memo.map(String) : String(obj.memo).split('\n')).map(x => x.trim()).filter(Boolean); if (ls.length) out.memo.push({ title: null, lines: ls }); }
    out.timepoint = detectTimepoint(String((obj && obj.at) || ''));
    return out;
  }

  // ---- Word(.docx)：ZIP の中の word/document.xml から、段落の文字を取る（ブラウザの DecompressionStream を使う）
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  async function unzipOne(bytes, want) {
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) { if (u32(bytes, i) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('zipではありません');
    const count = u16(bytes, eocd + 10);
    let p = u32(bytes, eocd + 16);
    for (let n = 0; n < count; n++) {
      if (u32(bytes, p) !== 0x02014b50) break;
      const method = u16(bytes, p + 10), csize = u32(bytes, p + 20), nlen = u16(bytes, p + 28);
      const xlen = u16(bytes, p + 30), clen = u16(bytes, p + 32), loff = u32(bytes, p + 42);
      const name = new TextDecoder('utf-8').decode(bytes.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + xlen + clen;
      if (name !== want) continue;
      const start = loff + 30 + u16(bytes, loff + 26) + u16(bytes, loff + 28);
      const data = bytes.subarray(start, start + csize);
      if (method === 0) return data;
      if (method === 8) {
        const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
      }
      throw new Error('この圧縮の形には、まだ対応していません');
    }
    return null;
  }
  function unesc(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'); }
  async function docxToText(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const xmlBytes = await unzipOne(bytes, 'word/document.xml');
    if (!xmlBytes) throw new Error('Wordの本文が見つかりません');
    const xml = new TextDecoder('utf-8').decode(xmlBytes);
    return xml.split('</w:p>').map(seg => {
      const t = [], re = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g; let m;
      while ((m = re.exec(seg))) { if (m[1] !== undefined) t.push(unesc(m[1])); else if (m[0] === '<w:tab/>') t.push('\t'); else t.push('\n'); }
      return t.join('');
    }).join('\n');
  }

  // ---- 項目に入れる
  const MK = /^\s*\{\{\s*第?\s*(\d{1,4})\s*話\s*から\s*\}\}\s*(.*)$/;
  const stripMarks = s => String(s || '').replace(/\{\{[^}]*\}\}/g, '').trim();
  const normText = s => stripMarks(s).replace(/\s+/g, '');
  const isHead = l => /^\s{0,3}#{1,4}\s/.test(l);
  function noteText(note) { const n = String(note || '').trim().replace(/^[（(]/, '').replace(/[）)]$/, ''); return n ? '（' + n + '）' : ''; }

  // 説明（見出しの前の部分）：まだ無ければ、そのまま入れる。変わったときは「{{N話から}} 新しい説明」を足す
  function updateIntro(basic, lines, ep) {
    let L = String(basic || '').split('\n');
    if (L[0] && /^#{1,4}\s*概要\s*$/.test(L[0].trim())) L = L.slice(1);   // 25 の取り込みの形（## 概要）を、説明の形にそろえる
    let end = L.findIndex(isHead); if (end < 0) end = L.length;
    const intro = L.slice(0, end), rest = L.slice(end);
    const vers = [[]];
    for (const l of intro) { const m = l.match(MK); if (m) vers.push(m[2].trim() ? [m[2]] : []); else vers[vers.length - 1].push(l); }
    const add = lines.map(x => String(x).trim()).filter(Boolean);
    if (!add.length) return { basic, changed: false };
    const newN = normText(add.join(''));
    // 新しい説明の行が、今の説明（いちばん新しいもの）に全部入っていれば、変化なし
    const newest = vers.filter(v => v.some(x => x.trim())).pop() || [], have = new Set(newest.map(normText).filter(Boolean));
    if (add.map(normText).filter(Boolean).every(x => have.has(x)) || vers.some(v => normText(v.join('')) === newN)) return { basic: L.join('\n') === String(basic || '').split('\n').join('\n') ? basic : L.join('\n'), changed: false };
    const hasText = vers.some(v => v.some(x => x.trim()));
    let io;
    if (!hasText) io = add.slice();
    else {
      io = intro.slice(); while (io.length && !io[io.length - 1].trim()) io.pop();
      if (ep > 0) io.push('{{' + ep + '話から}} ' + add[0], ...add.slice(1)); else io.push(...add);
    }
    return { basic: io.join('\n') + (rest.length ? '\n\n' + rest.join('\n').replace(/^\n+/, '') : '') + (rest.length ? '' : '\n'), changed: true };
  }

  // ---- 取り込んだ説明は、自分で書いた説明と分けて「## ▸ 取り込んだ説明」に、時点ごとに入れる
  const IMP_HEAD = '## ▸ 取り込んだ説明';
  const IMP_RE = /^\s{0,3}#{1,4}\s+[▸▶►]?\s*取り込んだ説明\s*$/;
  const ABIL_W = /管理|交渉|社交|能力|スキル|技|術|魔法|剣|知識|経営|会計|財務|財政|戦闘|才能|特技|得意|分析|運営|礼法|武芸|医/;
  // 能力の行か（「財務管理：…」「財務・会計、事業計画、社交…」のような行）。人の名前で始まる行は、ちがう
  function isAbilityLine(line, isName) {
    const t = stripMarks(line).replace(/^[-*・●]\s*/, '');
    const m = t.match(/^([^：:。、\s]{2,10})[：:]\s*\S/);
    if (m) return ABIL_W.test(m[1]) && !(isName && isName(m[1]));
    if (/。/.test(t)) return false;
    const ps = t.split(/[、・,，／/]/).map(x => x.trim()).filter(Boolean);
    return ps.length >= 3 && ps.every(x => x.length <= 12) && ABIL_W.test(t);
  }
  // 「## ▸ 取り込んだ説明」を読む：[{ep, lines}]（印の無いはじめの分は ep 0）
  function importedSec(basic) {
    const L = String(basic || '').split('\n'), h = L.findIndex(l => IMP_RE.test(l));
    if (h < 0) return { L, h: -1, e: -1, blocks: [] };
    let e = h + 1; while (e < L.length && !isHead(L[e])) e++;
    const blocks = [];
    for (const l of L.slice(h + 1, e)) {
      const m = l.match(MK);
      if (m) { blocks.push({ ep: Number(m[1]), lines: m[2].trim() ? [m[2].trim()] : [] }); continue; }
      if (!l.trim()) continue;
      if (!blocks.length) blocks.push({ ep: 0, lines: [] });
      blocks[blocks.length - 1].lines.push(l.trim());
    }
    return { L, h, e, blocks };
  }
  // 「## ▸ 取り込んだ説明」を書く（古い時点が上。自分で書いた説明のすぐ下＝はじめの見出しの前に置く）
  function writeImported(basic, blocks) {
    const s = importedSec(basic), L = s.L.slice();
    const bs = blocks.filter(b => b.lines.length).sort((a, b) => a.ep - b.ep);
    const body = bs.flatMap((b, i) => (b.ep ? ['{{' + b.ep + '話から}}'] : []).concat(b.lines, i < bs.length - 1 ? [''] : []));
    if (s.h >= 0) {
      if (!bs.length) { let a = s.h; while (a > 0 && !L[a - 1].trim()) a--; L.splice(a, s.e - a, ...(s.e < L.length ? [''] : [])); return L.join('\n'); }
      let e = s.e; while (e > s.h + 1 && !L[e - 1].trim()) e--;
      L.splice(s.h + 1, e - s.h - 1, ...body); return L.join('\n');
    }
    if (!bs.length) return String(basic || '');
    let end = L.findIndex(isHead); if (end < 0) end = L.length;
    let a = end; while (a > 0 && !L[a - 1].trim()) a--;
    const ins = (a > 0 ? [''] : []).concat([IMP_HEAD], body, end < L.length ? [''] : []);
    L.splice(a, end - a, ...ins);
    return L.join('\n').replace(/\n*$/, '\n');
  }
  // 取り込んだ説明を足す。同じ時点のものは書きかえる。同じ文が前の時点にあれば、足さない。能力の行は abil で返す（呼ぶ側が「能力」の欄へ）
  function addImported(basic, lines, ep, isName) {
    const all = lines.map(x => String(x).trim()).filter(x => x && !(x.length <= 2 && !/[。、]/.test(x)));
    const abil = all.filter(x => isAbilityLine(x, isName)), add = all.filter(x => !abil.includes(x));
    if (!add.length) return { basic, changed: false, abil };
    const s = importedSec(basic), blocks = s.blocks.map(b => ({ ep: b.ep, lines: b.lines.slice() }));
    const newN = normText(add.join(''));
    if (blocks.some(b => normText(b.lines.join('')) === newN)) return { basic, changed: false, abil };
    const same = blocks.find(b => b.ep === ep);
    if (same) same.lines = add; else blocks.push({ ep, lines: add });
    return { basic: writeImported(basic, blocks), changed: true, abil };
  }

  // 関係の行：同じ相手の行が無ければ、そのまま入れる。同じ相手で中身が変わったときは「{{N話から}}」つきで足す
  function addRelLine(entry, label, other, note, ep) {
    const basic = String(entry.basic || ''), L = basic.split('\n');
    const line = '- ' + label + '：[[' + other + ']]' + noteText(note);
    const esc = other.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const relRe = new RegExp('^\\s*[-*・●]\\s*[^：:\\n]+[：:]\\s*\\[\\[' + esc + '\\]\\]');
    const same = L.filter(l => relRe.test(l));
    if (same.some(l => stripMarks(l) === line)) return false;
    const put = same.length && ep > 0 ? line + ' {{' + ep + '話から}}' : line;
    const h = L.findIndex(l => isHead(l) && /関係/.test(l) && !/読めなかった/.test(l));
    if (h < 0) { entry.basic = basic.replace(/\s*$/, '') + (basic.trim() ? '\n\n' : '') + '## ▸ 人間関係\n' + put + '\n'; return true; }
    let e = h + 1; while (e < L.length && !isHead(L[e])) e++;
    let ins = e; while (ins > h + 1 && !L[ins - 1].trim()) ins--;
    L.splice(ins, 0, put); entry.basic = L.join('\n'); return true;
  }

  // 作品名の項目の、見出しつきの欄（伏線・進み具合・メモ）：まだ無い行だけ足す。あとの時点で足すときは、区切りの「{{N話から}}」を入れる
  function addSectionLines(entry, title, lines, ep) {
    const basic = String(entry.basic || ''), L = basic.split('\n'), heading = '## ▸ ' + title;
    const items = lines.map(x => String(x).trim()).filter(Boolean).map(x => /^(- |#### |\*\*)/.test(x) ? x : '- ' + x);
    if (!items.length) return false;
    const h = L.findIndex(l => l.trim() === heading);
    // 新しい見出しにも、取り込んだ時点の印を付ける（目次を、取り込んだ時点ごとにまとめるため）
    if (h < 0) { entry.basic = basic.replace(/\s*$/, '') + (basic.trim() ? '\n\n' : '') + heading + '\n' + (ep > 0 ? '{{' + ep + '話から}}\n' : '') + items.join('\n') + '\n'; return true; }
    let e = h + 1; while (e < L.length && !isHead(L[e])) e++;
    const have = new Set(L.slice(h + 1, e).map(stripMarks));
    const fresh = items.filter(x => !have.has(stripMarks(x)));
    if (!fresh.length) return false;
    let ins = e; while (ins > h + 1 && !L[ins - 1].trim()) ins--;
    L.splice(ins, 0, ...(ep > 0 ? ['{{' + ep + '話から}}'] : []), ...fresh); entry.basic = L.join('\n'); return true;
  }

  // 名だけの呼び方（「マリエンヌ」）を、「マリエンヌ・ドレイク」のような項目に合わせる
  function makeResolver(entries) {
    const exact = new Map();
    for (const e of entries) for (const n of [e.name].concat(e.aliases || [])) { const k = String(n || '').trim(); if (k && !exact.has(k)) exact.set(k, e); }
    return name => {
      const k = String(name || '').trim(); if (!k) return null;
      if (exact.has(k)) return exact.get(k);
      const hits = entries.filter(e => String(e.name || '').split(/[・･\s]/)[0] === k || String(e.name || '').startsWith(k + '・'));
      return hits.length === 1 ? hits[0] : null;
    };
  }

  // まとめて入れる。opts: { existing, bookTitle, newId, ep, overrides: { 名前: { skip, category } }, memoSkip: Set }
  function applyPlan(parsed, opts) {
    const entries = JSON.parse(JSON.stringify(opts.existing || []));
    const ep = Number(opts.ep) || 0, ov = opts.overrides || {}, memoSkip = opts.memoSkip || new Set();
    const created = [], updated = new Set(), warnings = [], cats = new Set();
    const newEntry = (name, category) => {
      const e = { id: opts.newId(), at: Date.now(), name, aliases: [], category: category || '未分類', groups: [], sections: [], basic: '', notes: [], rels: [], events: [] };
      entries.push(e); created.push(e); cats.add(e.category); return e;
    };
    let resolve = makeResolver(entries);
    // 項目（人物・組織・場所・アイテム・用語）
    for (const it of parsed.items) {
      const o = ov[it.name] || {};
      if (o.skip) continue;
      let e = resolve(it.name);
      if (e && e.name !== it.name && !(e.aliases || []).includes(it.name) && String(e.name).split(/[・･\s]/)[0] !== it.name) e = null;
      if (!e) { e = newEntry(it.name, o.category || it.category || guessCategory(it.name)); resolve = makeResolver(entries); }
      for (const a of it.aliases || []) if (a && a !== e.name && !(e.aliases || []).includes(a)) { (e.aliases = e.aliases || []).push(a); if (!created.includes(e)) updated.add(e); }
      if (it.lines.length) {
        // 説明は「取り込んだ説明」へ（自分で書いた説明には、さわらない）。能力の行は「能力」の欄へ
        const ep1 = created.includes(e) ? 0 : ep, r = addImported(e.basic, it.lines, ep1, k => !!resolve(k));
        if (r.changed) { e.basic = r.basic; if (!created.includes(e)) updated.add(e); }
        if (r.abil.length && addSectionLines(e, '能力', r.abil, ep1) && !created.includes(e)) updated.add(e);
      }
    }
    // 関係（両方の項目に入れる）
    const skipped = new Set(Object.keys(ov).filter(k => ov[k] && ov[k].skip));
    for (const r of parsed.relations || []) {
      if (skipped.has(r.a) || skipped.has(r.b)) continue;
      let A = resolve(r.a), B = resolve(r.b);
      if (!A) { A = newEntry(r.a, (ov[r.a] && ov[r.a].category) || '人物'); resolve = makeResolver(entries); warnings.push('「' + r.a + '」は項目がないので、人物の項目を作りました（関係の相手）'); }
      if (!B) { B = newEntry(r.b, (ov[r.b] && ov[r.b].category) || '人物'); resolve = makeResolver(entries); warnings.push('「' + r.b + '」は項目がないので、人物の項目を作りました（関係の相手）'); }
      if (A === B) continue;
      if (addRelLine(A, r.label, B.name, r.note, ep) && !created.includes(A)) updated.add(A);
      if (addRelLine(B, r.bLabel || r.label, A.name, r.note, ep) && !created.includes(B)) updated.add(B);
    }
    // 作品名の項目：伏線・進み具合・そのほか
    const sections = [];
    // 画像の棚に入れた図：作品名の項目の「図」に「![[名前]]」で並べる（画像は、画面の側が棚に入れる）
    const figs = (opts.figureNames || []).filter(Boolean);
    if (figs.length) sections.push(['図', figs.map(n => '![[' + n + ']]')]);
    if ((parsed.foreshadow || []).length) sections.push(['伏線', parsed.foreshadow]);
    if ((parsed.progress || []).length) sections.push(['ストーリーの進み具合', parsed.progress]);
    for (const m of parsed.memo || []) sections.push([m.title || 'メモ', m.lines]);
    const use = sections.filter(([t]) => !memoSkip.has(t));
    if (use.length) {
      const title = String(opts.bookTitle || '作品');
      let B = resolve(title); if (!B) B = newEntry(title, '未分類');
      for (const [t, ls] of use) if (addSectionLines(B, t, ls, created.includes(B) ? 0 : ep) && !created.includes(B)) updated.add(B);
    }
    return { entries, created: created.map(e => e.name), updated: [...updated].map(e => e.name), warnings, cats: [...cats] };
  }

  // 取り込む前の一覧（新規か更新か）
  function previewItems(parsed, existing) {
    const resolve = makeResolver(existing || []);
    const rows = parsed.items.map(it => {
      const e = resolve(it.name), hit = e && (e.name === it.name || (e.aliases || []).includes(it.name) || String(e.name).split(/[・･\s]/)[0] === it.name);
      return { name: it.name, category: (hit ? e.category : null) || it.category || guessCategory(it.name), isNew: !hit, lines: it.lines.length };
    });
    // 関係の相手で、項目がまだないもの（「両親」「皇帝」など）も、一覧に出して外せるようにする
    const kn = new Map(); for (const e of (existing || []).concat(parsed.items.map(i => ({ name: i.name, aliases: i.aliases || [] })))) if (e && e.name && !kn.has(e.name)) kn.set(e.name, e);   // 同じ名前は1つに（名だけの呼び方を、1人に決められるように）
    const known = makeResolver([...kn.values()]);
    const seen = new Set(rows.map(r => r.name));
    for (const r of parsed.relations || []) for (const n of [r.a, r.b]) { if (!n || seen.has(n) || known(n)) continue; seen.add(n); rows.push({ name: n, category: '人物', isNew: true, rel: true, lines: 0 }); }
    return rows;
  }
  function memoTitles(parsed) {
    const t = [];
    if ((parsed.foreshadow || []).length) t.push(['伏線', parsed.foreshadow.length]);
    if ((parsed.progress || []).length) t.push(['ストーリーの進み具合', parsed.progress.length]);
    for (const m of parsed.memo || []) { const k = m.title || 'メモ'; const x = t.find(y => y[0] === k); if (x) x[1] += m.lines.length; else t.push([k, m.lines.length]); }
    return t;
  }

  // 読み込み：ファイルの種類（拡張子）と中身から、読み取り方を選ぶ
  async function readFile(file) {
    const name = String(file && file.name || '').toLowerCase();
    if (name.endsWith('.docx')) return parseText(await docxToText(await file.arrayBuffer()));
    return readText(await file.text(), name);
  }
  function readText(text, name) {
    const t = String(text || ''), n = String(name || '');
    if (/\.html?$/.test(n) || /^\s*(<!doctype html|<html|<body|<div|<article|<section)/i.test(t)) return parseHtml(t);
    if (/\.json$/.test(n) || /^\s*[{[]/.test(t)) { try { return parseJson(JSON.parse(t)); } catch (e) { if (/\.json$/.test(n)) throw e; } }
    return parseText(t);
  }

  global.WikiImport = { parseText, parseHtml, parseJson, parseRelation, splitLabel, detectTimepoint, guessCategory, docxToText, applyPlan, previewItems, memoTitles, updateIntro, addRelLine, addImported, importedSec, writeImported, isAbilityLine, addSectionLines, IMP_HEAD, readFile, readText, REL_REVERSE, _unzipOne: unzipOne };
})(typeof window !== 'undefined' ? window : globalThis);
