// 外で作ったWikiを、読書リーダーの項目の形にそろえる（文章・JSON・Word(.docx)）。
// 画面は index.html がつくる。ここは、読み取りと、項目の形にするところだけ。
(function (global) {
  'use strict';

  // 見出しの言葉 → 中身の種類
  const KINDS = [
    { kind: 'people', re: /^(登場人物|人物|キャラクター|キャラ)$/ },
    { kind: 'groups', re: /^(家門・勢力|家門|勢力|組織|陣営|所属)$/ },
    { kind: 'relations', re: /^(関係性|人間関係|関係|相関図|相関)$/ },
    { kind: 'foreshadow', re: /^(伏線|伏線として残るもの|伏線・謎)$/ },
    { kind: 'progress', re: /^(ジャンル別の進み具合|進み具合|進捗|進行度)$/ },
  ];

  // 逆から見たときの呼び方（矢印が一方向のときだけ使う）
  const REL_REVERSE = {
    父: '子', 母: '子', 父親: '子', 母親: '子', 親: '子', 息子: '親', 娘: '親', 子: '親', 子ども: '親', 子供: '親',
    夫: '妻', 妻: '夫', 兄: 'きょうだい', 姉: 'きょうだい', 弟: 'きょうだい', 妹: 'きょうだい',
    兄弟: 'きょうだい', 姉妹: 'きょうだい', きょうだい: 'きょうだい', 師匠: '弟子', 弟子: '師匠',
    上司: '部下', 部下: '上司', 先輩: '後輩', 後輩: '先輩', 主人: '従者', 従者: '主人', 敵: '敵',
  };

  const ARROW = /^(.+?)\s*(↔|⇔|<->|<=>|→|->|⇒)\s*(.+?)\s*(?:[：:]\s*(.*))?$/;

  function kindOf(title) {
    const t = String(title || '').trim();
    const hit = KINDS.find(k => k.re.test(t));
    return hit ? hit.kind : null;
  }

  // 見出しの記号（#、■、【】など）と、末尾の「：」を取る
  function cleanHead(s) {
    return String(s || '')
      .replace(/^\s*(#{1,6}\s*|[■◆◇▼▲★☆]\s*|【|\[)/, '')
      .replace(/(】|\])\s*$/, '')
      .replace(/\*\*/g, '')
      .replace(/\s*[：:]\s*$/, '')
      .trim();
  }

  function stripLinks(s) { return String(s || '').replace(/\[\[|\]\]/g, '').trim(); }

  function emptyParsed() {
    return { people: [], groups: [], others: [], relations: [], foreshadow: [], progress: [], memo: [], unread: [] };
  }

  // 「夫婦。表向きは…」→ 関係の名前「夫婦」、補足「表向きは…」。名前が長すぎるときは、全部を補足にする
  function splitLabel(rest) {
    const r = String(rest || '').trim();
    if (!r) return { label: '関連', note: '' };
    const cut = r.search(/[。（(]/);
    const head = cut >= 0 ? r.slice(0, cut).trim() : r;
    if (head && head.length <= 16) {
      const note = cut >= 0 ? r.slice(cut).replace(/^。/, '').trim() : '';
      return { label: head, note };
    }
    return { label: '関連', note: r };
  }

  // 「A ↔ B：夫婦。補足」「A → B：父」の形を読む。読めなければ null
  function parseRelation(item) {
    const m = String(item || '').match(ARROW);
    if (!m) return null;
    const a = stripLinks(m[1]), b = stripLinks(m[3]);
    if (!a || !b) return null;
    const directed = m[2] === '→' || m[2] === '->' || m[2] === '⇒';
    const { label, note } = splitLabel(m[4] || '');
    return { a, b, label, bLabel: directed ? (REL_REVERSE[label] || label) : label, note };
  }

  // 文章（.txt・.md・貼り付け）を読む。見出しで区切り、箇条書きの1行を1項目にする
  function parseText(text) {
    const out = emptyParsed();
    let kind = 'memo', memoTitle = null;
    const lines = String(text || '').replace(/^﻿/, '').replace(/\r/g, '').split('\n');
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const mh = line.match(/^#{1,6}\s+(.*)$/);
      const isBullet = /^([*\-・●•]|\d+[.)、])\s*/.test(line);
      const bare = !mh && !isBullet && line.length <= 24 ? cleanHead(line) : null;
      if (mh || (bare && kindOf(bare))) {
        const title = mh ? cleanHead(mh[1]) : bare;
        const k = kindOf(title);
        if (k) { kind = k; memoTitle = null; } else { kind = 'memo'; memoTitle = title; }
        continue;
      }
      const item = line.replace(/^([*\-・●•]|\d+[.)、])\s*/, '').trim();
      if (!item) continue;
      if (kind === 'people' || kind === 'groups') {
        const m = item.match(/^(.+?)\s*[：:]\s*(.*)$/);
        const name = stripLinks((m ? m[1] : item).replace(/[（(].*$/, ''));
        const desc = m ? m[2].trim() : '';
        if (name) out[kind].push({ name, desc });
      } else if (kind === 'relations') {
        const r = parseRelation(item);
        if (r) out.relations.push(r); else out.unread.push(item);
      } else if (kind === 'foreshadow' || kind === 'progress') {
        out[kind].push(item);
      } else {
        let last = out.memo[out.memo.length - 1];
        if (!last || last.title !== memoTitle) { last = { title: memoTitle, lines: [] }; out.memo.push(last); }
        last.lines.push(item);
      }
    }
    return out;
  }

  // JSON：{ "entries": [{ "name", "category", "text" }], "relations": [{ "from", "to", "label", "back", "note" }], "memo": "…" }
  function parseJson(obj) {
    const out = emptyParsed();
    const list = Array.isArray(obj) ? obj : (Array.isArray(obj && obj.entries) ? obj.entries : []);
    for (const e of list) {
      if (!e || !e.name) continue;
      const name = stripLinks(e.name), cat = String(e.category || '').trim(), text = String(e.text || e.desc || e.basic || '').trim();
      if (!cat || cat === '人物') out.people.push({ name, desc: text });
      else if (cat === '組織') out.groups.push({ name, desc: text });
      else out.others.push({ name, category: cat, desc: text });
    }
    const rels = Array.isArray(obj && obj.relations) ? obj.relations : [];
    for (const r of rels) {
      if (!r || !r.from || !r.to) continue;
      const label = String(r.label || '関連').trim(), back = String(r.back || '').trim();
      out.relations.push({ a: stripLinks(r.from), b: stripLinks(r.to), label, bLabel: back || REL_REVERSE[label] || label, note: String(r.note || '').trim() });
    }
    if (obj && obj.memo) {
      const ls = Array.isArray(obj.memo) ? obj.memo.map(String) : String(obj.memo).split('\n');
      const clean = ls.map(x => x.trim()).filter(Boolean);
      if (clean.length) out.memo.push({ title: null, lines: clean });
    }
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

  function unesc(s) {
    return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }

  async function docxToText(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const xmlBytes = await unzipOne(bytes, 'word/document.xml');
    if (!xmlBytes) throw new Error('Wordの本文が見つかりません');
    const xml = new TextDecoder('utf-8').decode(xmlBytes);
    return xml.split('</w:p>').map(seg => {
      const t = [];
      const re = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g;
      let m;
      while ((m = re.exec(seg))) {
        if (m[1] !== undefined) t.push(unesc(m[1]));
        else if (m[0] === '<w:tab/>') t.push('\t');
        else t.push('\n');
      }
      return t.join('');
    }).join('\n');
  }

  // ---- 項目の形にそろえる
  // piece：1つの項目に入れるもの。blocks は「見出し＋行」の並び
  function pieceAdd(piece, heading, line) {
    let b = piece.blocks.find(x => x.h === heading);
    if (!b) { b = { h: heading, lines: [] }; piece.blocks.push(b); }
    if (line && !b.lines.includes(line)) b.lines.push(line);
  }

  function renderBlocks(blocks, existingLines) {
    const out = [];
    for (const b of blocks) {
      const lines = existingLines ? b.lines.filter(l => !existingLines.has(l)) : b.lines;
      if (!lines.length) continue;
      out.push(b.h + '\n' + lines.join('\n'));
    }
    return out.join('\n\n');
  }

  function noteText(note) {
    const n = String(note || '').trim().replace(/^[（(]/, '').replace(/[）)]$/, '');
    return n ? '（' + n + '）' : '';
  }

  // 読み取った中身（parseText / parseJson の結果）を、項目にそろえる
  // opts: { existing: 今の項目の配列, bookTitle: 作品名, newId: () => id, cats: 今の種類の配列 }
  function buildPlan(parsed, opts) {
    const warnings = [], creates = [], merges = new Map();
    const byName = new Map();
    const bookTitle = String(opts.bookTitle || '作品');
    for (const e of opts.existing || []) {
      for (const n of [e.name].concat(e.aliases || [])) { const k = String(n || '').trim(); if (k && !byName.has(k)) byName.set(k, { id: e.id, entry: e, isNew: false }); }
    }
    const pieces = new Map();
    const pieceOf = (ref) => {
      if (!pieces.has(ref.id)) pieces.set(ref.id, { ref, blocks: [] });
      return pieces.get(ref.id);
    };
    const createEntry = (name, category) => {
      const id = opts.newId();
      const entry = { id, at: Date.now(), name, aliases: [], category, groups: [], sections: [], basic: '', notes: [], rels: [], events: [] };
      creates.push(entry);
      const ref = { id, entry, isNew: true };
      byName.set(name, ref);
      return ref;
    };
    const getOrCreate = (name, category, why) => {
      const k = String(name || '').trim();
      if (byName.has(k)) return byName.get(k);
      const ref = createEntry(k, category || '未分類');
      if (why) warnings.push('「' + k + '」は項目がないので、' + (category || '未分類') + 'の項目を作りました（' + why + '）');
      return ref;
    };

    // 人物・勢力・そのほかの項目
    const addDesc = (list, category) => {
      for (const p of list) {
        const had = byName.has(p.name);
        const ref = getOrCreate(p.name, category);
        if (p.desc) pieceAdd(pieceOf(ref), '## 概要', p.desc);
        if (had && !ref.isNew) warnings.push('「' + p.name + '」は、すでにある項目に追記します');
      }
    };
    addDesc(parsed.people, '人物');
    addDesc(parsed.groups, '組織');
    for (const o of parsed.others || []) {
      const ref = getOrCreate(o.name, o.category);
      if (o.desc) pieceAdd(pieceOf(ref), '## 概要', o.desc);
    }

    // 関係（両方向の行を、それぞれの項目に入れる）
    for (const r of parsed.relations || []) {
      const A = getOrCreate(r.a, '人物', '関係の相手');
      const B = getOrCreate(r.b, '人物', '関係の相手');
      const aName = A.isNew ? A.entry.name : (A.entry ? A.entry.name : r.a);
      const bName = B.isNew ? B.entry.name : (B.entry ? B.entry.name : r.b);
      const note = noteText(r.note);
      pieceAdd(pieceOf(A), '## ▸ 人間関係', '- ' + r.label + '：[[' + bName + ']]' + note);
      pieceAdd(pieceOf(B), '## ▸ 人間関係', '- ' + (r.bLabel || r.label) + '：[[' + aName + ']]' + note);
    }

    // 作品の欄：伏線・進み具合・そのほかのメモ・読めなかった行
    const hasBookBits = (parsed.foreshadow || []).length || (parsed.progress || []).length || (parsed.memo || []).length || (parsed.unread || []).length;
    if (hasBookBits) {
      const book = getOrCreate(bookTitle, '未分類');
      const bp = pieceOf(book);
      for (const l of parsed.foreshadow || []) pieceAdd(bp, '## ▸ 伏線', '- ' + l);
      for (const l of parsed.progress || []) pieceAdd(bp, '## ▸ ジャンル別の進み具合', '- ' + l);
      for (const m of parsed.memo || []) {
        const h = '## ▸ ' + (m.title || 'メモ');
        for (const l of m.lines) pieceAdd(bp, h, '- ' + l);
      }
      for (const l of parsed.unread || []) pieceAdd(bp, '## ▸ 読めなかった関係の行', '- ' + l);
      if (parsed.unread && parsed.unread.length) warnings.push('関係として読めなかった行が ' + parsed.unread.length + ' 件あります（作品の欄に入れました）');
    }

    // 形にする：新しい項目は、そのまま入れる。既存の項目は、まだ無い行だけ足す
    for (const pc of pieces.values()) {
      if (pc.ref.isNew) {
        pc.ref.entry.basic = renderBlocks(pc.blocks, null);
      } else {
        const existingBasic = String(pc.ref.entry.basic || '');
        const have = new Set(existingBasic.split('\n').map(x => x.trim()));
        const extra = renderBlocks(pc.blocks, have);
        if (extra) merges.set(pc.ref.id, extra);
      }
    }
    for (const e of creates) {
      if (!e.basic) e.basic = '## 概要\n';
    }
    const mergeList = [...merges.entries()].map(([id, text]) => ({ id, text }));
    const catsNeeded = [...new Set(creates.map(e => e.category))];
    return { creates, merges: mergeList, warnings, catsNeeded, counts: {
      people: parsed.people.length, groups: parsed.groups.length, others: (parsed.others || []).length,
      relations: (parsed.relations || []).length, foreshadow: (parsed.foreshadow || []).length,
      progress: (parsed.progress || []).length, memo: (parsed.memo || []).reduce((n, m) => n + m.lines.length, 0),
      created: creates.length, merged: mergeList.length,
    } };
  }

  // 読み込み：ファイルの種類（拡張子）と中身から、読み取り方を選ぶ
  async function readFile(file) {
    const name = String(file && file.name || '').toLowerCase();
    if (name.endsWith('.docx')) return parseText(await docxToText(await file.arrayBuffer()));
    const text = await file.text();
    if (name.endsWith('.json') || /^\s*[{[]/.test(text)) {
      try { return parseJson(JSON.parse(text)); } catch (e) { if (name.endsWith('.json')) throw e; }
    }
    return parseText(text);
  }

  // 貼り付けた文章も、JSONかどうかを見て読む
  function readText(text) {
    const t = String(text || '');
    if (/^\s*[{[]/.test(t)) {
      try { return parseJson(JSON.parse(t)); } catch (e) { /* 文章として読む */ }
    }
    return parseText(t);
  }

  global.WikiImport = { parseText, parseJson, parseRelation, splitLabel, docxToText, buildPlan, readFile, readText, REL_REVERSE, _unzipOne: unzipOne };
})(typeof window !== 'undefined' ? window : globalThis);
