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
  // 34.7：ページの区切り「【2P】お仕事」。「置きかえる」では書いたまま残し、ふつうの取り込みでは外す（項目の名前や見出しにしない）
  const PG_LINE = /^[ \t　]{0,3}(?:#{1,4}[ \t]*)?【[ \t]*([0-9０-９]{1,2})[ \t]*(?:[PpＰｐ]|ページ)[ \t]*】/;
  const BLOCK_KINDS = ['people', 'groups', 'world', 'items', 'wikitext', 'none'];
  // 時点つきのあらすじの見出し：「あらすじ　1巻 CHAPTER 2時点」「【あらすじ：第12話】」
  const SYN_HEAD = /^(?:#{1,6}\s*)?[【\[［■□◆◇▼▶]?\s*あらすじ\s*(?:[】\]］]\s*)?([\s　：:（(【\[].{0,40})$/;
  const SYN_LABELS = [[/^(一行(メモ|サブタイトル)?|サブタイトル)\s*[：:]\s*/, 'sub'], [/^あらすじ\s*[：:]\s*/, 'story'], [/^(注目)?ポイント\s*[：:]\s*/, 'points'], [/^((読書)?メモ|感想)\s*[：:]\s*/, 'memo']];
  const tpLabel = (raw, tp) => String(raw || '').replace(/^[\s　：:（(【\[]+|[\s　）)】\]]+$/g, '').replace(/\s*時点.*$/, '').trim() || (tp && tp.text) || '';
  // 追記の見出しの時点：ふつうの時点に足して「12話」「1-1-3」も読む
  function noteTimepoint(text) {
    const rg = rangeTp(String(text || '').trim()); if (rg) return rg;
    const tp = detectTimepoint(text); if (tp) return tp;
    const t = String(text || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    let m = t.match(/(\d{1,4})\s*話/); if (m) return { ep: Number(m[1]), text: m[0] };
    m = t.match(/(\d{1,3})-(\d{1,3})-\d{1,3}/); if (m) return { vol: Number(m[1]), chap: Number(m[2]), text: m[0] };
    return null;
  }
  // 34.19：まとめて書いた追記。「追記　41〜51話」「41話〜51話までの追記」「第2部の追記」「### 41話」を、はじめと終わりの時点で読む
  const NOTE_WORD = /^(?:第|の|で|に|を|は|分|まで|まとめ|時点|情報|判明|更新|追加|追記|内容|から|全部|全体|通して)*$/;
  const KJ_NO = '一二三四五六七八九';
  // 長さを変えずに、読みやすい形へ（「第二部」→「第2部」、「10話、12話」→「10話〜12話」）
  const noteHalf = t => rgHalf(t).replace(/第([一二三四五六七八九])(?=[部巻章話])/g, (m, c) => '第' + (KJ_NO.indexOf(c) + 1)).replace(/(\d\s*)(話|章|巻|部)(\s*)[、，,・&＆と](?=\s*第?\s*\d{1,4}\s*\2)/g, '$1$2$3〜');
  // 文のはじめのほうにある時点（1つ、または範囲）→ { tp, from, to }
  function noteSpan(text) {
    const s = noteHalf(text).slice(0, 80); if (!/\d/.test(s)) return null;
    for (let i = 0; i < s.length; i++) {
      if (!/[第\dCE]/i.test(s[i]) || (i && /[\d\-A-Za-z.]/.test(s[i - 1]))) continue;
      const p = rangePoint(s, i); if (!p) continue;
      const r = rangeTp(s.slice(i)); if (r && r.from === 0) return { tp: Object.assign({}, r, { text: String(text).slice(i, i + r.to).trim() }), from: i, to: i + r.to };
      if (p.last) { const to = p.endU; return { tp: Object.assign(pointTp(p), { text: String(text).slice(i, to).trim() }), from: i, to }; }
      i = p.end - 1;
    }
    return null;
  }
  // 全部が時点の文（「41〜51話まで」「第2部」）だけ → { tp }
  function noteOnly(x) { const sp = noteSpan(x); if (!sp) return null; return NOTE_WORD.test(rgBare(noteHalf(x).slice(0, sp.from) + noteHalf(x).slice(sp.to))) ? sp : null; }
  const tpWord = t => String(t || '').replace(/^[\s　：:（(【\[]+|[\s　）)】\]]+$/g, '').replace(/\s*時点.*$/, '').trim();
  // 「追記」と書いてある見出し → { tp, tpText, text：同じ行に続けて書いた文 }。見出しでなければ null
  function noteHead(line) {
    const t = String(line || '').trim(); if (!t.includes('追記') || /^([*\-・●•]|\d+[.)、])\s*/.test(t)) return null;
    let m = /^(?:#{1,6}\s*)?[【\[［〔■□◆◇▼▶▸►]?\s*追記\s*([】\]］〕]\s*)?(.*)$/.exec(t);   // 34.30：「## ▸ 追記　1〜3話」も
    if (m) {
      const r = m[2], q = r.replace(/^[\s　：:（(【\[]+/, ''), sp = noteSpan(q);
      if (sp && sp.from === 0) {
        const w = q.slice(sp.to).replace(/^\s*(?:時点|までの?|の|分|情報|まとめ|で?判明|更新|追加|内容)+/, ''), w2 = w.replace(/^[\s　：:）)】\]］〕]+/, '');
        if (!w2) return { tp: sp.tp, tpText: tpWord(sp.tp.text), text: '' };
        return /^[\s　：:）)】\]］〕]/.test(w) ? { tp: sp.tp, tpText: tpWord(sp.tp.text), text: w2 } : t.length > 46 ? null : { tp: sp.tp, tpText: tpWord(sp.tp.text), text: q };
      }
      if (r && (!/^[\s　：:（(]/.test(m[1] ? ' ' + r : r) || r.length > 41)) return null;
      const tp = noteTimepoint(r), body = q.replace(/[）)】\]］〕]+$/, '').trim();
      const keep = body && !/^[\s　]*[（(【\[]/.test(r) && !(tp && NOTE_WORD.test(rgBare(rgHalf(body).replace(rgHalf(tp.text), ''))));
      return { tp, tpText: tp && !keep ? tpWord(r) : tp ? tpWord(tp.text) : '', text: keep ? body : '' };
    }
    m = /^(?:#{1,6}\s*)?[【\[［〔■□◆◇▼▶▸►]?\s*(.{1,40}?)\s*追記(?:分|事項|情報|内容|まとめ)?\s*[】\]］〕]?\s*(?:[：:]\s*(.*))?$/.exec(t);
    const sp = m && noteOnly(m[1]); return sp ? { tp: sp.tp, tpText: tpWord(sp.tp.text), text: (m[2] || '').trim() } : null;
  }
  // 「追記」と書かない、時点だけの見出し（「### 41話」「【41〜51話】」「■41話」「41話：」「41話 判明」）。plain：飾りのない行
  function timeHead(line) {
    const t = String(line || '').trim(); if (!t || t.length > 40 || /追記|あらすじ/.test(t) || /^([*\-・●•]|\d+[.)、])\s*/.test(t)) return null;
    const x = t.replace(/^(?:#{1,6}\s*)?[【\[［〔■□◆◇▼▶]?\s*/, '').replace(/\s*[】\]］〕]?\s*[：:]?$/, ''), sp = noteOnly(x);
    return sp ? { tp: sp.tp, tpText: tpWord(sp.tp.text), text: '', plain: x === t } : null;
  }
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

  const DIGEST_LINE = /^(使用者|使い手|持ち主|所有者|所持者|製作者|制作者|作成者|製造者|作製者|作った人|作り手|開発者|発明者|考案者|調合者|錬成者|説明)\s*[：:]/;
  function cleanHead(s) {
    return String(s || '')
      .replace(/^\s*(#{1,6}\s*|[■◆◇▼▲★☆]\s*|【|\[(?!\[))/, '')
      .replace(/^[\p{Extended_Pictographic}\u{FE0F}\u{200D}\s]+/u, '')
      .replace(/^(\d{1,2}|[①-⑳])\s*[.．、)）]?\s+/, '')   // 見出しの頭の番号（「10 事業」「① …」）
      .replace(/(】|\])\s*$/, (m, c, i, str) => c === ']' && str[i - 1] === ']' ? m : '')   // 「[[名前]]」の終わりは落とさない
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
  // 34.13：まとめて書いた時点「3〜20話まとめ」「1〜3章」「1巻1章〜3章」「1巻まとめ」。終わりの話・章を時点にする
  const RG_PT = /(?:第?\s*(\d{1,4})\s*(部(?![隊門署分数長下員屋族品])|巻|章|話)|(CHAPTER|CH|EPISODE|EP)\s*\.?\s*(\d{1,4})|第?\s*(\d{1,4}))/iy, RG_SEP = /\s*(?:[〜～~\-－–—−ー]|から)\s*/y, RG_LV = { part: 1, vol: 2, chap: 3, ep: 4 };
  const rgHalf = s => String(s || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  // 「1巻 2章 3話」「CHAPTER 2」「3」を読む → { vol, chap, ep, bare, last：いちばん細かい単位, end }
  function rangePoint(s, i) {
    const o = { last: null, end: i }; let lv = 0;
    for (;;) {
      const gap = /[ \t　・]*/y; gap.lastIndex = o.end; const from = lv ? o.end + gap.exec(s)[0].length : o.end;
      RG_PT.lastIndex = from; const m = RG_PT.exec(s); if (!m) break;
      const u = m[2] ? { 部: 'part', 巻: 'vol', 章: 'chap', 話: 'ep' }[m[2]] : m[3] ? (/^E/i.test(m[3]) ? 'ep' : 'chap') : null;
      if (!u) { o.bare = Number(m[5]); o.end = RG_PT.lastIndex; break; }
      if (RG_LV[u] <= lv) break;
      o[u] = Number(m[1] || m[4]); o.last = u; lv = RG_LV[u]; o.end = o.endU = RG_PT.lastIndex;
    }
    return o.last || o.bare != null ? o : null;
  }
  function rangeTp(line) {
    const s = rgHalf(line); if (s.length > 80 || !/\d/.test(s)) return null;
    for (let i = 0; i < s.length; i++) {
      if (!/[第\dCE]/i.test(s[i]) || (i && /[\d\-A-Za-z.]/.test(s[i - 1]))) continue;
      const a = rangePoint(s, i); if (!a) continue;
      RG_SEP.lastIndex = a.end; const sp = RG_SEP.exec(s), b = sp && rangePoint(s, RG_SEP.lastIndex);
      if (!b) { i = a.end - 1; continue; }
      const u = b.last || a.last; if (!u) { i = b.end - 1; continue; }
      if (b.bare != null) { if (b.last) { i = b.end - 1; continue; } b[u] = b.bare; }   // 「CHAPTER 1〜3」：終わりの単位は、はじめと同じ
      const a1 = a.bare != null ? a.bare : a[u];
      if (u !== 'part' && b.part == null) b.part = a.part; if (u !== 'part' && u !== 'vol' && b.vol == null && b.part === a.part) b.vol = a.vol; if (u === 'ep' && b.chap == null && b.vol === a.vol && b.part === a.part) b.chap = a.chap;
      if (a1 != null && a1 > b[u] && (u === 'part' || (b.part || 0) === (a.part || 0)) && (u === 'vol' || (b.vol || 0) === (a.vol || 0)) && (u !== 'ep' || (b.chap || 0) === (a.chap || 0))) { i = b.end - 1; continue; }
      const s0 = Object.assign({}, a); if (a.bare != null) { s0[u] = a.bare; s0.last = u; }
      return Object.assign(pointTp(b), { text: String(line).slice(i, b.end).trim(), from: i, to: b.end }, s0.last ? { start: pointTp(s0) } : {});
    }
    return null;
  }
  const pointTp = p => { const t = pointTp0(p); if (p.part) t.part = p.part; return t; };
  const pointTp0 = p => p.part && !p.vol && !p.chap && !p.ep ? { last: true } : p.vol && p.chap ? (p.ep ? { vol: p.vol, chap: p.chap, sub: p.ep } : { vol: p.vol, chap: p.chap }) : p.vol && p.ep ? { vol: p.vol, chap: p.ep, epIn: true } : p.vol ? { vol: p.vol, last: true } : p.chap ? (p.ep ? { chap: p.chap, sub: p.ep } : { chap: p.chap }) : { ep: p.ep };
  const RG_WORD = /^(?:第|の|を|分|まで|まとめ|時点|範囲|対象|設定|情報|資料|登場人物|人物|用語|一覧|記録|メモ|更新|追加|追記|今回|読了|ネタバレ|wiki|ウィキ)*$/i, RG_MARK = /(まとめ|時点|まで|範囲|対象|追記|wiki|ウィキ)/i, rgBare = s => s.replace(/[\s　#*【】\[\]［］()（）「」『』:：・|｜■□◆◇●▼▶_＿,、。.\-]+/g, '');
  // はじめの数行にある、時点だけの行（「3〜20話まとめ」「作品名　1〜3章まとめ」「20話時点」）
  function headTp(text) {
    const L = String(text || '').split('\n'); let n = 0, named = false, inItem = false;
    for (const raw of L) {
      const line = raw.trim(); if (!line) continue; if (++n > 6) break;
      if (line.includes('追記')) { const h = noteHead(line); if (h && h.tp && !h.text && !named) return Object.assign({}, h.tp, { text: h.tpText || h.tp.text, line, note: true }); if (h) continue; }
      if (/^#{3,6}\s|^[-*・●•]\s|。$/.test(line) || (/^【[^】]{1,40}】$/.test(line) && !noteOnly(line.slice(1, -1)) && (inItem = true))) named = true; if (inItem && timeHead(line) && !RG_MARK.test(line)) continue;
      if (line.length > 60 || /^[#\s【\[［■□◆◇▼▶]*(?:追記|あらすじ)/.test(line) || /^[-*・●•]\s/.test(line)) continue;
      const r = rangeTp(line);
      if (r) { const rest = line.slice(0, r.from) + line.slice(r.to); if (RG_WORD.test(rgBare(rest)) || (RG_MARK.test(rest) && !/[。！？]$/.test(line))) return { ...r, line }; continue; }
      const s = rgHalf(line), m = /[第\dCE]/i.exec(s), p = m && rangePoint(s, m.index);
      if (p && p.last && p.bare == null) { const rest = rgBare(line.slice(0, m.index) + line.slice(p.end)); if (RG_WORD.test(rest) && (RG_MARK.test(rest) || ((p.last === 'ep' || (p.part && p.last !== 'part')) && !rest))) return { ...pointTp(p), text: line.slice(m.index, p.end).trim(), line }; }
      if (detectOne(line)) return null;   // ふつうの時点の行が先にあれば、今までどおり
    }
    return null;
  }
  function detectTimepoint(text) { return headTp(text) || detectOne(text); }
  function detectOne(text) {   // 前に「第2部」があれば、その部の巻・章・話
    const r = detectOne0(text); if (!r) return r; const t = rgHalf(text), k = t.indexOf(r.text), m = k > 0 && /(\d{1,2})\s*部[\s　・]*$/.exec(t.slice(0, k)); if (m) r.part = Number(m[1]); return r;
  }
  function detectOne0(text) {
    const t = String(text || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    // 「第1巻 第2章」と書いてあれば、それを先に使う（「2-1-1」のような番号の書き方より、はっきりしているので）
    const sub = (m, o) => { const x = /^\s*[・ 　]?\s*第?\s*(\d{1,3})\s*話/.exec(t.slice(m.index + m[0].length)); if (x) { o.sub = Number(x[1]); o.text += x[0]; } return o; };
    let m = t.match(/第\s*(\d{1,3})\s*巻\s*[・ 　]?\s*第?\s*(\d{1,3})\s*章/);
    if (m) return sub(m, { vol: Number(m[1]), chap: Number(m[2]), text: m[0] });
    m = t.match(/(\d{1,3})\s*巻\s*[・ 　]?\s*(?:(?:CHAPTER|Chapter|chapter|CH|Ch|ch)\s*\.?\s*(\d{1,3})|第?\s*(\d{1,3})\s*章)/);
    if (m) return sub(m, { vol: Number(m[1]), chap: Number(m[2] || m[3]), text: m[0] });
    m = t.match(/(\d{1,3})-(\d{1,3})-\d{1,3}\s*[～〜~\-－]\s*(\d{1,3})-(\d{1,3})-\d{1,3}/);
    if (m) return { vol: Number(m[3]), chap: Number(m[4]), text: m[0] };
    m = t.match(/第\s*(\d{1,4})\s*話/);
    if (m) return { ep: Number(m[1]), text: m[0] };
    return null;
  }

  function emptyParsed() {
    return { items: [], relations: [], foreshadow: [], progress: [], memo: [], synopsis: { sub: '', story: [], points: [] }, synopses: [], timepoint: null, figures: [], images: [] };
  }

  // 文章（.txt・.md・貼り付け・HTML から作った行）を読む
  // 32：取り込む文を、見出し（「##」まで）ごとに、書いたとおりの行で持つ。「この見出しを入れかえる」で使う
  const secKeyOf = t => String(t || '').replace(/\{\{[^{}]*\}\}/g, '').replace(/\[\[|\]\]|\*\*/g, '').replace(/[\s　▸▶►]+/g, '');
  function rawSections(src) {
    const out = []; let name = '', sec = null;
    const start = t => { sec = { name, title: String(t).replace(/\{\{[^{}]*\}\}/g, '').replace(/^[\s▸▶►]+/, '').trim(), lines: [] }; out.push(sec); };
    for (const raw of String(src || '').split('\n')) {
      const t = raw.trim();
      if (t === TM_CUT) { name = ''; sec = null; continue; }
      if (PG_LINE.test(t)) { sec = null; continue; }
      const bm = t.match(/^【([^】]{1,40})】\s*$/);
      if (bm) { if (name && STAT_HEAD.test(secKeyOf(bm[1]))) start('ステータス'); else { name = splitName(bm[1]).name; sec = null; } continue; }
      const mh = t.match(/^(#{1,2})(?!#)\s*(.+)$/);
      if (mh) {
        const h = cleanHead(mh[2]);
        if (!/^[▸▶►]/.test(h) && kindOf(h)) { name = ''; sec = null; } else start(h);
        continue;
      }
      if (sec) sec.lines.push(raw.replace(/\s+$/, ''));
    }
    for (const s of out) { while (s.lines.length && !s.lines[0]) s.lines.shift(); while (s.lines.length && !s.lines[s.lines.length - 1]) s.lines.pop(); }
    return out.filter(s => s.lines.length && secKeyOf(s.title));
  }
  const basicHead = l => { const m = String(l).match(/^\s{0,3}(#{1,4})(\s*)([^#\s].*)$/); return m && (m[2] || m[1].length > 1) ? { lv: m[1].length, key: secKeyOf(m[3]) } : null; };
  // 取り込む文と本文の両方にある見出し（入れかえを選べるもの）
  function sameSecs(it, basic) {
    const have = new Set(String(basic || '').split('\n').map(basicHead).filter(h => h && h.lv <= 2).map(h => h.key)), out = [];
    for (const s of (it && it.rawSecs) || []) if (have.has(secKeyOf(s.title)) && !out.includes(s.title)) out.push(s.title);
    return out;
  }
  function sameSecsFor(parsed, existing, name) {
    const e = makeResolver(existing || [])(name), it = (parsed.items || []).find(x => x.name === name);
    return e && it ? sameSecs(it, e.basic) : [];
  }
  function sameSecsMemo(parsed, entry, skip) {
    const it = (memoToItem(parsed, entry.name, skip).items || []).find(x => x.name === entry.name);
    return it ? sameSecs(it, entry.basic) : [];
  }
  // 本文の見出しの中身を、取り込む文に入れかえる。同じ名前の見出しが2つ以上あれば、1つにする。残りの行（ふつうの取り込みで入れる分）を返す
  function replaceSecs(e, it, titles) {
    const keys = new Set((titles || []).map(secKeyOf)), done = new Set();
    for (const k of keys) {
      const body = [];
      for (const s of it.rawSecs || []) if (secKeyOf(s.title) === k) body.push(...(body.length ? [''] : []), ...s.lines);
      if (!body.length) continue;
      const L = String(e.basic || '').replace(/\r/g, '').split('\n');
      const spans = [];
      for (let i = 0; i < L.length; i++) {
        const h = basicHead(L[i]); if (!h || h.lv > 2 || h.key !== k) continue;
        let end = i + 1; while (end < L.length && !((basicHead(L[end]) || { lv: 9 }).lv <= h.lv)) end++;
        spans.push([i, end]); i = end - 1;
      }
      if (!spans.length) continue;
      for (let j = spans.length - 1; j > 0; j--) L.splice(spans[j][0], spans[j][1] - spans[j][0]);
      const [i, end] = spans[0];
      L.splice(i + 1, end - i - 1, ...body,...(end < L.length ? [''] : []));
      e.basic = L.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '') + '\n';
      done.add(k);
    }
    if (!done.size) return { it, n: 0 };
    const lines = []; let skip = false;
    for (const l of it.lines) {
      if (/^#{1,6}\s/.test(String(l))) skip = done.has(secKeyOf(String(l).replace(/^#{1,6}\s*/, '')));
      if (!skip) lines.push(l);
    }
    return { it: Object.assign({}, it, { lines, jobSecs: (it.jobSecs || []).filter(j => !done.has(secKeyOf(j.title))) }), n: done.size };
  }

  // 33：「置きかえる」。取り込む文を「【名前】」のまとまりごとに、書いたとおりの本文の形で持つ
  const SUB_BR = /^(?:能力値|ステータス|職業|クラス|ジョブ|装備|称号|セット|追加)の?(?:補正|効果|ボーナス|特典)(?:値)?$/;
  const isSubBr = line => { const m = String(line).match(/^【([^】]{1,40})】\s*$/); return !!m && SUB_BR.test(m[1].trim()); };
  const sameName = (itName, nm) => !!nm && (itName === nm || String(itName).startsWith(nm + '・') || String(itName).split(/[・･\s]/)[0] === nm);
  function bodyText(lines) {
    const out = [];
    for (const raw of lines) {
      const l = String(raw).replace(/\s+$/, '');
      if (/^別の呼び方\s*[：:]/.test(l.trim()) || l.startsWith('@@LEAD ')) continue;
      if (/^#{1,6}\s/.test(l) && out.length && out[out.length - 1]) out.push('');
      out.push(l);
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+/, '').replace(/\s+$/, '').replace(/(\n[ \t]*(?:-{3,}|\*{3,}|_{3,}|={3,}|―{3,}|─{3,}))+$/, '').replace(/\s+$/, '');   /* 終わりの区切り線は、落とす */
  }
  const INNER_HEAD = /^(能力値?|スキル|魔法|使用魔法|装備品?|所持品|持ち物|道具|所属(組織)?|人間関係|関係)([・と](能力|スキル|装備品?|所持品|持ち物|道具|魔法))*$/;
  // 34.11：「# 用語」「## 用語一覧」「# 設定・用語」を、「# 世界観・用語」と同じに読む。【名前】の中の小見出しの「## 用語」（下が【 】でなく、大きい見出しより深いもの）は、今までどおり
  const TERM_HEAD = /^(?:(?:作中|主な|主要な?|重要な?|専門|その他の?|関連|固有の?)?用語(?:集|一覧|解説|説明|辞典)?)$/;
  const isTermHead = h => h.length <= 24 && !kindOf(h) && h.replace(/\{\{[^{}]*\}\}/g, '').replace(/[（(][^（()）]*[)）]\s*$/, '').split(/[・／\/、&＆]|と(?=用語)/).some(x => TERM_HEAD.test(x.trim()));
  function markTerms(src) {
    const L = String(src || '').split('\n'); let inBlock = false, secLv = 0, kind = null;
    return L.map((l, i) => {
      const t = l.trim();
      if (t === TM_CUT) { inBlock = false; secLv = 0; kind = null; return l; }
      if (PG_LINE.test(t)) return l;
      if (/^【[^】]{1,40}】\s*$/.test(t)) { inBlock = true; return l; }
      const m = t.match(/^(#{1,6})\s+(.*)$/); if (!m) return l;
      const lv = m[1].length, h = cleanHead(m[2]), k = kindOf(h); if (/^[▸▶►]/.test(h)) return l;
      let j = i + 1; while (j < L.length && !L[j].trim()) j++;
      const br = /^【[^】]{1,40}】\s*$/.test(String(L[j] || '').trim()), inner = inBlock && lv > secLv && !br;
      if (isTermHead(h) && !inner && (lv <= 2 || kind === 'world')) { inBlock = false; secLv = lv; kind = 'world'; return m[1] + ' 世界観・' + h; }
      if (lv > 2 || (inner && (!k || INNER_HEAD.test(stripMarks(h).replace(/\s+/g, ''))))) return l;
      inBlock = false; secLv = lv; kind = k; return l;
    }).join('\n');
  }
  function markInner(src) {
    const L = String(src || '').split('\n'); let inBlock = false;
    return L.map((l, i) => {
      const t = l.trim();
      if (t === TM_CUT) { inBlock = false; return l; }
      if (PG_LINE.test(t)) return l;
      if (/^【[^】]{1,40}】\s*$/.test(t)) { inBlock = true; return l; }
      const m = t.match(/^(#{1,2})(?!#)\s+(.*)$/); if (!m || !inBlock) return l;
      const h = cleanHead(m[2]);
      if (/^[▸▶►]/.test(h) || !kindOf(h)) return l;
      let j = i + 1; while (j < L.length && !L[j].trim()) j++;
      const next = String(L[j] || '').trim();
      if (INNER_HEAD.test(stripMarks(h).replace(/\s+/g, '')) && !/^【[^】]{1,40}】\s*$/.test(next) && !/[↔⇔]|<->/.test(next)) return '## ▸ ' + h;
      inBlock = false; return l;
    }).join('\n');
  }
  // 見出しの次の行が「【名前】」か：「追記　41〜51話」の下に、何人も並べた形
  function headNext(L, i) { let j = i + 1; while (j < L.length && !L[j].trim()) j++; const n = String(L[j] || '').trim(), m = /^【([^】]{1,40})】$/.exec(n); return !!m && !isSubBr(n) && !noteHead(n) && !timeHead(n); }
  // 34.21：「追記　1〜3話」のすぐ下が「## ▸ 見出し」か：1人の中で、次の追記までの見出しを、その範囲に入れる形
  function secNext(L, i) { let j = i + 1; while (j < L.length && !L[j].trim()) j++; return /^#{1,6}\s+[▸▶►]/.test(String(L[j] || '').trim()); }
  function rawBlocks(src, isItem, orig) {
    const blocks = []; let cur = null, inNote = false, inner = false, secLv = 0, turn = false; const SL = String(src || '').split('\n');
    const O = String(orig == null ? src || '' : orig).split('\n');
    for (const [li, line] of String(src || '').split('\n').entries()) {
      const t = line.trim(), raw = O[li] == null ? line : O[li];
      if (t === TM_CUT) { cur = null; inNote = inner = turn = false; secLv = 0; continue; }
      if (PG_LINE.test(t)) { inNote = inner = false; secLv = 0; if (cur) cur.lines.push(raw); continue; }
      const mh = t.match(/^(#{1,6})\s+(.*)$/);
      const bare = !mh && t && t.length <= 30 && !/^([*\-・●•]|\d+[.)、])\s*/.test(t) ? cleanHead(t) : '';
      if (cur && bare && !/^[\[［]/.test(t) && STAT_HEAD.test(stripMarks(bare).replace(/\s+/g, ''))) { if (inner) { inNote = true; continue; } inNote = false; cur.lines.push('## ▸ ステータス'); continue; }
      const bm = t.match(/^【([^】]{1,40})】\s*$/);
      if (bm) {
        const nm = splitName(bm[1]).name;
        if (!(cur && SUB_BR.test(nm)) && isItem(nm)) { cur = { name: nm, lines: [] }; if (turn) cur = null; else blocks.push(cur); inNote = inner = false; continue; }
      }
      { const sh = t.match(SYN_HEAD); if (sh && noteTimepoint(sh[1])) { cur = null; continue; } }
      { const nh = t.includes('追記') && noteHead(t); if (nh && nh.tp && !nh.text && headNext(SL, li)) { turn = true; cur = null; continue; } if (cur && nh) { inNote = true; inner = !!nh.tp && !nh.text && secNext(SL, li); continue; } }   // 「追記　〇時点」の下は、本文でなく追記に入る
      if (mh) {
        const h = cleanHead(mh[2]), lv = mh[1].length, k = kindOf(h);
        if (inner && cur && (/^[▸▶►]/.test(h) || !inNote || !k)) { if (lv <= 2 || /^[▸▶►]/.test(h)) inNote = !JOB_SEC.test(tHeadKey(h)); if (!inNote) cur.lines.push(raw); continue; }
        inNote = inner = false;
        if (!/^[▸▶►]/.test(h) && ((k && (lv <= 2 || BARE_HEAD.test(h))) || (secLv && lv <= secLv))) { cur = null; secLv = k ? lv : secLv; continue; }
      } else if (!bm && bare && BARE_HEAD.test(bare)) { cur = null; continue; }
      if (cur && !inNote) cur.lines.push(raw);
    }
    return blocks;
  }
  // 「【名前】」のない文は、全部が本文（はじめの時点だけの行は除く）
  function topText(src) {
    return bodyText(String(src || '').split('\n').filter(l => l.trim() !== TM_CUT).filter((l, i) => !(i < 3 && l.trim().length <= 24 && detectTimepoint(l))));
  }
  function dropHeads(text, skip) {
    const keys = new Set([...(skip || [])].map(secKeyOf)); if (!keys.size) return text;
    let off = 0; const out = [];
    for (const l of String(text || '').split('\n')) {
      const h = basicHead(l);
      if (h) { if (off && h.lv <= off) off = 0; if (!off && keys.has(h.key)) off = h.lv; }
      if (!off) out.push(l);
    }
    return bodyText(out);
  }
  const headList = basic => String(basic || '').split('\n').map(l => { const h = basicHead(l); return h && h.lv <= 2 ? { key: h.key, title: l.replace(/^\s*#+\s*/, '').replace(/\{\{[^{}]*\}\}/g, '').replace(/\[\[|\]\]/g, '').replace(/^[▸▶►]\s*/, '').trim() } : null; }).filter(Boolean);
  const countLines = t => String(t || '').split('\n').filter(l => l.trim()).length;
  // 置きかえたあとの本文。前の本文（と、消す追記）にあった画像の行は、「## 図」に残す
  function wholeBody(full, olds) {
    const imgs = t => String(t || '').match(/!\[\[[^\]\n]+\]\]/g) || [];
    let basic = full;
    const keep = [...new Set(olds.reduce((a, t) => a.concat(imgs(t)), []))].filter(x => !basic.includes(x));
    const cut = basic.split('\n').findIndex(l => { const m = l.match(PG_LINE); return m && !/^[1１]$/.test(m[1]); });   // ページに分けた文では、1ページ目の終わりに
    if (keep.length && cut >= 0) { const L = basic.split('\n'); basic = L.slice(0, cut).join('\n').replace(/\s+$/, '') + '\n\n## 図\n' + keep.join('\n') + '\n\n' + L.slice(cut).join('\n'); }
    else if (keep.length) { const last = headList(basic).pop(); basic += (last && last.key === '図' ? '\n' : '\n\n## 図\n') + keep.join('\n'); }
    return basic + '\n';
  }
  // 置きかえると、どう変わるか（行の数・消える見出し・追記の数）
  function wholeInfo(it, e) {
    if (!it || !it.full || !e) return null;
    const next = wholeBody(it.full, [e.basic]), have = new Set(headList(next).map(h => h.key)), lost = [];
    for (const h of headList(e.basic)) if (!have.has(h.key) && !lost.includes(h.title)) lost.push(h.title);
    return { id: e.id, name: e.name, before: countLines(e.basic), after: countLines(next), lost, notes: (e.notes || []).filter(n => String(n.text || '').trim()).length };
  }
  const itemHit = (e, name) => !!e && (e.name === name || (e.aliases || []).includes(name) || String(e.name).split(/[・･\s]/)[0] === name);
  function wholeFor(parsed, existing, name) {
    const e = makeResolver(existing || [])(name), it = (parsed.items || []).find(x => x.name === name);
    return itemHit(e, name) ? wholeInfo(it, e) : null;
  }
  function wholeMemo(parsed, entry, skip) {
    return wholeInfo((memoToItem(parsed, entry.name, skip).items || []).find(x => x.name === entry.name), entry);
  }
  // 本文をまるごと置きかえる。種類・別の呼び方・分類・自分で入れたつながりは、そのまま
  function replaceWhole(e, it, keepNotes) {
    e.basic = wholeBody(it.full, [e.basic].concat(keepNotes ? [] : (e.notes || []).map(n => n.text)));
    if (!keepNotes) e.notes = [];
    e.upd = Date.now();
  }

  // ===== 34.18：「## ルート：名前」「## ルートの仮説」の見出しと、「ルート｜突入時期｜現在の状況」の表。「システムの記録」の形の行にして返す =====
  const RM_ST = /未登場|未発生|未確認|未突入|未開放/;
  const RM_WHEN = s => { const t = String(s || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)); let m = t.match(/(\d+)\s*巻\s*(?:第\s*)?(\d+)\s*(章|話)/); if (m) return '{{' + m[1] + '巻 ' + m[2] + m[3] + 'から}}'; m = t.match(/(\d+)\s*(話|章)/); return m ? '{{' + m[1] + m[2] + 'から}}' : ''; };
  function rmSayLines(t) {   // 「宝石箱・母の遺言イベント完了。友情成立」→ 行
    const out = []; let st = '';
    for (const s of String(t || '').replace(/\*\*|\[\[|\]\]/g, '').split(/[。\n]+|<br\s*\/?>/).map(x => x.trim()).filter(Boolean)) {
      let m; if (RM_ST.test(s) && s.length < 16) { st = s.match(RM_ST)[0]; continue; }
      if ((m = s.match(/^(.+?)(?:の)?(?:固有)?イベント(?:が|は|を)?(完了|達成|解決|発生|進行中|改変|回避|失敗)(?:済み|ずみ|済|した|中)?$/)) || (m = s.match(/^(.+?)(?:が|は|を)(進行中|発生中|発生|完了|改変|回避)(?:済み|した)?$/))) {
        const k = /完了|達成|解決/.test(m[2]) ? '完了' : /改変|回避|失敗/.test(m[2]) ? m[2] : '発生'; for (const x of m[1].split(/\s*[・、]\s*/)) if (x.trim()) out.push('- イベント' + k + '：' + x.trim()); continue;
      }
      if (s.length < 24 && (m = s.match(/友情|信頼|好意|片想い|片思い|両想い|両思い|恋人|婚約|敵対|警戒/))) { out.push('- 恋愛：' + m[0]); continue; }
      out.push('- 現在：' + s);
    }
    return { st, out };
  }
  function pullRoutes(text) {
    const L = String(text || '').split('\n'), rest = [], blocks = []; let cut = false;
    const cells = l => { const t = l.trim(); return /^\|.*\|$/.test(t) ? t.slice(1, -1).split('|').map(x => x.trim()) : /\t/.test(l) ? l.split('\t').map(x => x.trim()) : null; };
    const kind = x => /突入|時期|開始|いつ|話数/.test(x) ? 'when' : /原作/.test(x) ? '原作' : /状態$/.test(x) ? 'st' : /イベント/.test(x) ? 'ev' : /恋愛|関係|好感/.test(x) ? '恋愛' : /相手|人物/.test(x) ? '相手' : /現在|状況|進行|進み/.test(x) ? 'say' : 'メモ';
    for (let i = 0; i < L.length; i++) {
      const hd = L[i].match(/^\s{0,3}(#{1,4})\s*(?:[▸▶►]\s*)?ルート(?:\s*[:：]\s*(.+?)|の?仮説)\s*(?:(\{\{[^}]*\}\})\s*)?$/);
      if (hd) {
        const b = { name: (hd[2] || '').replace(/\[\[|\]\]/g, '').trim(), mark: hd[3] || '', lines: [] }; let j = i + 1;
        for (; j < L.length; j++) {
          const t = L[j].trim(), h2 = t.match(/^(#{1,4})\s/); if (/^【[^】]+】/.test(t) || (h2 && h2[1].length <= hd[1].length)) break; if (!t || h2 || /^-{3,}$/.test(t)) continue;
          const x = t.replace(/^[-・●*]\s*/, '').trim(); if (!x) continue; b.lines.push(/^[^：:]{1,12}[：:]\s*\S/.test(x) ? '- ' + x : (b.name ? '- メモ：' : '- 仮説：') + x);
        }
        blocks.push(b); cut = true; i = j - 1; continue;
      }
      const c = cells(L[i]), g = c && c.length >= 2 && /^ルート(名|の名前)?$/.test(c[0].replace(/\*\*/g, '')) ? c.slice(1).map(x => kind(x.replace(/\*\*/g, ''))) : null;
      if (g && g.some(x => x === 'when' || x === 'say' || x === 'st')) {
        let j = i + 1;
        for (; j < L.length; j++) {
          const r = cells(L[j]); if (!r) break; if (!r[0] || r.every(x => /^:?-{2,}:?$/.test(x))) continue;
          const b = { name: r[0].replace(/\*\*|\[\[|\]\]/g, '').replace(/\s*[:：]\s*/g, '・').trim(), mark: '', lines: [] }; let st = '';
          g.forEach((k, n) => {
            const v = (r[n + 1] || '').replace(/\*\*/g, '').trim(); if (!v || /^[-ー—–]+$/.test(v)) return;
            if (k === 'when') { b.mark = RM_WHEN(v); if (!b.mark && RM_ST.test(v)) st = st || v.match(RM_ST)[0]; } else if (k === 'st') st = v;
            else if (k === 'say' || k === 'ev') { const s = rmSayLines(v); if (s.st) st = s.st; b.lines.push(...(k === 'ev' ? s.out.map(x => x.replace(/^- 現在：/, '- イベント発生：')) : s.out)); } else b.lines.push('- ' + k + '：' + v);
          });
          if (b.mark && /^未確認$/.test(st)) st = ''; b.lines.unshift('- 状態：' + (st || (b.mark ? '進行中' : '未発生'))); blocks.push(b);
        }
        cut = true; i = j - 1; continue;
      }
      rest.push(L[i]);
    }
    return { rest: cut ? rest.join('\n') : String(text || ''), blocks };
  }

  // 34.19：「年齢：」だけの行のすぐ下に値が1行だけあるときは、「年齢：17」と読む（行の数は変えない）。値が何行もあるときは、今までどおり
  const ONE_LAB = /^\s*(?:[-*・●•]\s*)?((?:性別|年齢|歳|身長|体重|誕生日|生年月日|享年|種族|身分|地位|階級|等級|ランク|役職|立場|職業|血液型|出身|出身地|国籍|別名|異名|名前|本名|呼び名|別の呼び方|所属|レベル|初登場|髪|髪色|髪の色|目|目の色|瞳|瞳の色|利き手))\s*[：:]\s*$/;
  const isLabLine = x => /^(?:[-*・●•]\s*)?[^：:。、\s【\[［#|][^：:。、【\[［|]{0,15}[：:]$/.test(String(x || '').trim());
  const KEY_ROW = /^(?:[-*・●•]\s*)?(?!\[\[)[^：:\s][^：:]{0,19}[：:]/, indW = l => String(l || '').match(/^[\s　]*/)[0].replace(/[\t　]/g, '  ').length;
  function joinOne(src) {
    if (!/[：:][ \t　]*\n/.test(src)) return src;
    const L = src.split('\n'), cut = x => !x || /^(#{1,6}\s|【|[\[［|▸▶►■◆※＊]|\{\{|追記)/.test(x) || /^(?:[-*・●•]\s*)?[^：:\s][^：:]{0,19}[：:]/.test(x);
    for (let i = 0; i + 1 < L.length; i++) {
      if (!ONE_LAB.test(L[i])) continue; const v = L[i + 1].trim(); if (cut(v) || v.length > 40 || !cut(String(L[i + 2] || '').trim())) continue;
      L[i] = L[i].replace(/\s+$/, '') + v.replace(/^[-*・●•]\s*/, ''); L[i + 1] = '';
    }
    return L.join('\n');
  }
  // 足す行を選んだあと、「特徴：」のような言葉だけの行は、下の行が残るときだけ残す（下の文だけになったり、言葉だけになったりしないように）
  function keepLab(lines, ok) {
    const K = lines.map(ok);
    for (let i = 0; i < lines.length; i++) { if (!isLabLine(lines[i])) continue; let j = i + 1, n = 0, any = false; while (j < lines.length && !/^(#{1,6}\s|[▸▶►]|\*\*)/.test(lines[j].trim()) && !/^(?:[-*・●•]\s*)?[^：:\s][^：:]{0,19}[：:]/.test(lines[j].trim())) { n++; if (K[j]) any = true; j++; } if (n) K[i] = any; }
    return lines.filter((x, i) => K[i]);
  }
  // 38.4：時点の見出し（「# 20話時点」「■20話時点」「# 作品名　20話時点」「# 登場人物（20話時点）」）。すぐ下に【名前】か種類の見出し（「## 登場人物」）があるものだけ
  // timeParts(文) → [{ tp, text }]（時点ごと。出てきた順）。分けることも直すことも要らなければ null
  const TM_WORD = /^(?:第|の|で|に|を|は|分|まで|まとめ|時点|情報|更新|追加|内容|終了|読了|完了|現在|最新|今|版|ネタバレ|あり|注意|範囲|対象|設定|資料|全体|登場|人物)*$/;
  const TM_TOPIC = /感情|変化|考察|感想|要点|流れ|年表|比較|メモ|記録|俯瞰|総括|分析|ポイント|予想|疑問|状況|ステータス|能力|レベル|所持|持ち物|一覧|整理|関係|章題|[。！？!?]/, TM_CUT = '@@TP';
  function timeMark(line) {   // → { lv, tp, only, keep, title }。lv：「#」の数（「■」「【】」「20話時点」だけの行は 0）
    const t = String(line || '').trim(); if (!t || t.length > 60 || !/[\d０-９一二三四五六七八九]/.test(t) || /追記|あらすじ/.test(t) || /^([*\-・●•]|\d+[.)、])\s*/.test(t)) return null;
    const mh = /^(#{1,6})(\s+|(?=.*時点))(.+)$/.exec(t), lv = mh ? mh[1].length : 0, b = mh ? mh[3].trim() : t; if (/^[▸▶►]/.test(b) || (!mh && !/^[【\[［〔■□◆◇▼▶]/.test(b) && !/時点/.test(b))) return null;
    const x = b.replace(/^[【\[［〔■□◆◇▼▶★☆\s]+/, '').replace(/[】\]］〕\s：:#]+$/, ''), sp = noteSpan(x); if (!sp) return null;
    const rest = rgBare(noteHalf(x).slice(0, sp.from) + noteHalf(x).slice(sp.to)), word = TM_WORD.test(rest), k = mh ? kindOf(x) : null; if (word && !k) return { lv, tp: sp.tp, only: true, mh: !!mh };
    if (!mh || lv > 2 || (!word && !/時点/.test(x))) return null;
    if (k) return /^(people|groups|items|world|relations|foreshadow|progress)$/.test(k) ? { lv, tp: sp.tp, keep: true, k, mh: true } : null;
    return TM_TOPIC.test(rest) ? null : { lv, tp: sp.tp, title: true, mh: true };
  }
  function timeParts(text) {
    const L = String(text || '').replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n'); if (!L.some(l => /[\d０-９]\s*(?:話|章|巻|部)|時点|^\s*#.*第[一二三四五六七八九]/.test(l) && timeMark(l))) return null;
    const nextOf = i => { let j = i + 1; while (j < L.length && !L[j].trim()) j++; return j; }, brName = t => { const m = /^【([^】]{1,40})】$/.exec(t); return !!m && !isSubBr(t) && !noteHead(t) && !timeMark(t) && looksLikeEntity(splitName(m[1]).name); };
    // 種類の見出し（「# 登場人物」）か。項目の中の見出し（「## ▸ 〜」「## 能力」「### 〜」）は数えない
    const region = (i, open) => {
      const t = L[i].trim(), m = /^(#{1,6})\s+(.+)$/.exec(t), x = cleanHead(m ? m[2] : t); if (!m) return t.length <= 30 && !/^([*\-・●•]|\d+[.)、])\s*/.test(t) && !/^【/.test(t) && BARE_HEAD.test(x) ? { lv: 2, k: kindOf(x) } : null;
      let k = kindOf(x); const n = String(L[nextOf(i)] || '').trim(), br = /^【[^】]{1,40}】$/.test(n); if (!k && isTermHead(x) && (!open || br)) k = 'world';   // 「# 用語」
      if (!k || /^[▸▶►]/.test(x) || (open && m[1].length >= 3)) return null;
      if (open && INNER_HEAD.test(stripMarks(x).replace(/\s+/g, '')) && !br && !/[↔⇔]|<->/.test(n)) return null;
      return { lv: m[1].length, k };
    };
    const marks = new Map(); let open = false, lvOk = 0; const stack = [];   // stack：いま中にいる見出し { lv, line（種類）, time（時点） }
    const anc = lv => stack.filter(s => !lv || s.lv < lv);
    for (let i = 0; i < L.length; i++) {
      const t = L[i].trim(); if (!t) continue;
      const mk = timeMark(t);
      if (mk) {
        const A = anc(mk.lv), inRel = A.length && A[A.length - 1].k === 'relations', free = !open || (mk.lv && mk.lv <= 2 && mk.lv === lvOk); let nx = '';
        for (let j = nextOf(i), n = 0; j < L.length && n < 8; j = nextOf(j), n++) {
          const u = L[j].trim(); if (/^【[^】]{1,40}】$/.test(u)) { nx = brName(u) ? 'name' : ''; break; }
          if (parseRelation(bulletOff(u))) { if (inRel || mk.k === 'relations') nx = 'rel'; break; }
          const r = region(j, open && mk.lv !== lvOk); if (r) { nx = r.k === 'skip' || r.k === 'highlights' || (mk.lv && /^#/.test(u) && r.lv < mk.lv) ? '' : 'kind'; break; }
          if (/^#/.test(u)) { const m2 = timeMark(u); nx = mk.only && m2 && m2.only && m2.lv > mk.lv ? 'time' : ''; break; }
          if (mk.keep && /^(foreshadow|progress)$/.test(mk.k)) { nx = 'text'; break; }
          if (!free) break;
        }
        if (mk.keep && nx === 'kind') nx = ''; if (mk.title && !nx) nx = '';
        if (nx) {
          if (mk.lv) { while (stack.length && stack[stack.length - 1].lv >= mk.lv) stack.pop(); lvOk = mk.lv; }
          const up = stack.filter(s => s.time).map(s => s.time), own = mk.tp.text; let tp = mk.tp;
          if (up.length) { const j = up.concat(own).join(' '), sp = noteSpan(j); if (sp && sp.from === 0 && !rgBare(noteHalf(j).slice(sp.to))) tp = sp.tp; }   // 「# 1巻」の中の「## 1章」
          if (nx === 'time') marks.set(i, { drop: true }); else marks.set(i, { mk, tp: Object.assign({}, tp, { text: tpWord(tp.text) }), nx, up: mk.mh && mk.lv ? stack.filter(s => s.k).map(s => s.line) : anc(0).filter(s => s.k).map(s => s.line) });
          if (mk.lv) stack.push({ lv: mk.lv, time: mk.only ? own : '', k: mk.keep ? mk.k : '', line: L[i] }); open = false; continue;
        }
      }
      if (brName(t)) { open = true; continue; }
      const r = region(i, open); if (r) { while (stack.length && stack[stack.length - 1].lv >= r.lv) stack.pop(); stack.push({ lv: r.lv, k: r.k, line: L[i] }); open = false; if (marks.size) marks.set(i, { out: r.lv }); }
    }
    const ms = [...marks].filter(([, m]) => m.mk); if (!ms.length) return null;
    // はじめの見出しより前：中身があれば、それも1つの時点（書いてなければ時点なし）。なければ、はじめの時点の文に付ける
    const first = ms[0][0], pre = L.slice(0, first), q = parseText(pre.join('\n'), { part: true }), has = !!(q.items.length || q.relations.length || q.synopses.length || q.synopsis.story.length || q.foreshadow.length || q.progress.length), preTp = q.timepoint;
    const key = tp => tp ? JSON.stringify([tp.part, tp.vol, tp.chap, tp.sub, tp.ep, tp.last, tp.start && [tp.start.part, tp.start.vol, tp.start.chap, tp.start.sub, tp.start.ep]]) : '', parts = [], by = new Map();
    const partOf = tp => { const k = key(tp); if (!by.has(k)) { const p = { tp, L: [] }; by.set(k, p); parts.push(p); } return by.get(k); };
    let cur = null, scope = 0, rest = pre; if (has) { partOf(preTp).L.push(...pre); rest = []; }
    for (let i = first; i < L.length; i++) {
      const m = marks.get(i); if (m && m.drop) continue;
      if (m && m.mk) { cur = partOf(m.tp); scope = m.mk.lv || 7; cur.L.push(...rest, TM_CUT, ...m.up); rest = []; if (m.mk.keep) cur.L.push(L[i]); continue; }
      if (m && preTp && m.out < scope) { cur = partOf(preTp); scope = 0; cur.L.push(TM_CUT); }   // 時点の見出しより上の段の見出し（「# 伏線」）：文ぜんたいの時点へ
      cur.L.push(L[i]);
    }
    if (parts.length === 1 && !ms.some(([, m]) => m.mk.mh && !m.mk.keep && m.nx !== 'kind')) return null;   // 今までの読み方で読める
    return parts.map(p => ({ tp: p.tp, text: p.L.join('\n') }));
  }

  function parseText(text, opt) {
    opt = opt || {};
    if (!opt.html && !opt.part) {   // 38.4
      const ps = timeParts(text);
      if (ps) {
        const qs = ps.map(x => { const q = parseText(x.text, Object.assign({}, opt, { part: true })); q.timepoint = x.tp; if (q.alt) q.alt.timepoint = x.tp; return q; }); if (qs.length === 1) return qs[0];
        const o = Object.assign(emptyParsed(), mergeParsed(qs)); o.timepoint = qs[0].timepoint; o.parts = qs; return o;
      }
    }
    const out = emptyParsed(), rp = pullRoutes(String(text || '').replace(/\r/g, '')); text = rp.rest; if (rp.blocks.length) out.routes = rp.blocks;
    worldFallback = '場所';
    const src0 = markTerms(String(text || '').replace(/^﻿/, '').replace(/\r/g, '')), src1 = opt.html ? src0 : joinOne(src0), src = opt.whole ? markInner(src1) : src1; if (opt.html) out.html = true;
    out.timepoint = detectTimepoint(opt.headText || src.slice(0, 2000));
    const byName = new Map();
    const itemOf = (name, cat) => {
      let it = byName.get(name);
      if (!it) { it = { name, category: cat || null, lines: [], aliases: [], pri: 0, notes: [] }; byName.set(name, it); out.items.push(it); }
      else if (!it.category && cat) it.category = cat;
      return it;
    };
    const addLine = (it, line, pri) => {
      const l = String(line || '').trim(); if (!l) return;
      const am = l.match(/^別の呼び方\s*[：:]\s*(.+)$/);
      if (am) { for (const a of am[1].split(/[、,，|｜\/／]/).map(x => x.trim()).filter(Boolean)) if (a !== it.name && !it.aliases.includes(a)) it.aliases.push(a); return; }
      if (pri > it.pri) { it.lines = []; it.pri = pri; it.secAt = 0; it.ins = null; }
      const isSec = x => /^#{1,6}\s/.test(x) || (x.length > 4 && x.startsWith('**') && x.endsWith('**'));
      // 34.26：小見出し（**効果**）は、いまの見出しの中だけで同じものを探す（「スキル」と「装備」の両方に「効果」があってもよい）
      const isHash = x => /^#{1,6}\s/.test(x); if (!it.lines.length) { it.secAt = it.hAt = 0; it.ins = null; }
      if (isSec(l)) { let at; if (isHash(l)) at = it.lines.indexOf(l); else { const a = it.hAt || 0; let z = a + 1; while (z < it.lines.length && !isHash(it.lines[z])) z++; at = it.lines.slice(a, z).indexOf(l); if (at >= 0) at += a; }
        if (at < 0) { if (!isHash(l) && it.ins != null) { at = it.ins; it.lines.splice(at, 0, l); it.ins++; } else { at = it.lines.length; it.lines.push(l); if (isHash(l)) it.ins = null; } }
        else if (isHash(l)) { let z = at + 1; while (z < it.lines.length && !isHash(it.lines[z])) z++; it.ins = z < it.lines.length ? z : null; }   // 36.11：同じ見出しがまた出たら、その下の行は、はじめの見出しの終わりへ
        it.secAt = at; if (isHash(l)) it.hAt = at; return; }
      const from = it.secAt || 0; let to = it.lines.length; for (let j = from + 1; j < it.lines.length; j++) if (isSec(it.lines[j])) { to = j; break; }
      // 36.12：同じ「▸ 名前」の行（話・章などの数のない行）が、同じ「## 見出し」の中にまた出たら、その下の行は、はじめの「▸ 名前」の終わりへ
      if (/^[▸▶►]/.test(l) && !BOX_SUB.test(l)) { const a = it.hAt || 0; let z = a + 1; while (z < it.lines.length && !isHash(it.lines[z])) z++; const k = it.lines.slice(a, z).indexOf(l);
        if (k >= 0) { let e2 = a + k + 1; while (e2 < z && !(/^[▸▶►]/.test(it.lines[e2]) && !BOX_SUB.test(it.lines[e2]))) e2++; it.ins = e2 < it.lines.length ? e2 : null; return; } }
      const prevL = it.ins != null ? it.lines[it.ins - 1] : it.lines[it.lines.length - 1];
      if (isLabLine(prevL) || !it.lines.slice(from, to).includes(l)) { if (it.ins != null) it.lines.splice(it.ins++, 0, l); else it.lines.push(l); }   // 「髪型：」「服：」の下の同じ値は、どちらも残す
    };
    let kind = opt.html ? 'pre' : 'none', title = null, block = null, blockPri = 0, memoTop = null;
    const memoPush = (t, line) => {
      let last = out.memo[out.memo.length - 1];
      if (!last || last.title !== t) { last = { title: t, lines: [] }; out.memo.push(last); }
      last.lines.push(line);
    };
    // 【アイテム】【スキル】の下が、まとめの形か（次の【名前】までに、「使用者：」「持ち主：」「説明：」の行を持つ見出しが2つ以上）
    const digestAhead = i0 => {
      let n = 0, open = false;
      for (let j = i0 + 1; j < lines.length; j++) {
        const l = lines[j].trim(); if (!l) continue;
        if (/^【[^】]{1,40}】\s*$/.test(l)) break;
        if (/^#{1,6}\s/.test(l)) { open = true; continue; }
        if (open && DIGEST_LINE.test(bulletOff(l))) { open = false; n++; }
      }
      return n >= 2;
    };
    let triBlock = null, blkLv = 0;   // 34.26：「▸ 見出し」を読んだ項目／「### 名前」で始めた項目の、見出しの深さ
    const SUB_WORD = /^(出演(作品?)?|番宣|受賞(歴)?|効果|入手(方法)?|使い方|条件|外見|内面|家族|仕事|状態|出来事|イベント|今|現在|前|過去)$/;   // 人や物の名前にはならない言葉
    let brBlock = null, kindLv = 0;   // 【名前】で始めた項目／いまの欄を始めた見出しの深さ（欄の外は 0）
    const setKind = (k, t) => { kind = k; title = t; block = null; brBlock = null; synCur = null; };
    const lines = src.split('\n');
    let noteCur = null;   // いま読んでいる追記 { owner, tp, lines }
    let labRow = null;    // 34.29：いまの「言葉：」の行 { it, t, w（字下げ） }
    let turn = null, inSec = false;   // turn：何人もに分けて書いた追記の時点／inSec：項目の中の見出しの下
    const noteOpen = (it, h, x) => { noteCur = Object.assign({ owner: it, tp: h.tp, tpText: h.tpText, lines: h.text ? [h.text] : [] }, x || {}); (it.notes = it.notes || []).push(noteCur); };
    const textNext = i => { let j = i + 1; while (j < lines.length && !lines[j].trim()) j++; const n = String(lines[j] || '').trim(); return !!n && !/^#{1,6}\s/.test(n) && !/^【[^】]{1,40}】$/.test(n) && !timeHead(n) && !noteHead(n); };
    let bagOwner = null;  // ステータスの「[所持品]」「[装備]」の下を読んでいる項目
    let jobSec = null;    // 職業の見出し（職業変遷・職業効果・能力値補正）の下を読んでいる { owner, title, lines }
    let synCur = null;    // いま読んでいる、時点つきのあらすじ { tp, tpText, sub, story, points, memo, field }
    const synStart = (tp, raw) => { setKind('story', 'あらすじ'); memoTop = null; synCur = { tp, tpText: tpLabel(raw, tp), sub: '', story: [], points: [], memo: [], field: 'story' }; out.synopses.push(synCur); };
    const synPush = (raw, bullet) => {
      let l = raw;
      for (const [re, k] of SYN_LABELS) { const m = re.exec(l); if (m) { synCur.field = k; l = l.slice(m[0].length).trim(); break; } }
      if (!l) return;
      if (synCur.field === 'sub') { synCur.sub = synCur.sub ? synCur.sub + ' ' + l : l; synCur.field = 'story'; }   // 一行は1行だけ。次の行からは、あらすじ
      else synCur[synCur.field].push(bullet ? '- ' + l : l);
    };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      if (line === TM_CUT) { setKind('none', null); kindLv = 0; memoTop = null; noteCur = null; jobSec = null; bagOwner = null; turn = null; inSec = false; triBlock = null; labRow = null; continue; }   // 38.4
      if (PG_LINE.test(line)) { noteCur = null; jobSec = null; bagOwner = null; continue; }
      if (jobSec && (jobSec.owner !== block || (jobSec.inner && line.includes('追記') && (noteHead(line) || {}).tp))) jobSec = null;
      if (jobSec) { const jm = line.match(/^(#{1,6})\s/); if ((jm && jm[1].length <= 2) || (/^【[^】]{1,40}】\s*$/.test(line) && !isSubBr(line))) jobSec = null; else { jobSec.lines.push(line); continue; } }
      if (noteCur && noteCur.owner !== block) noteCur = null;
      if (!block && !turn && out.timepoint && out.timepoint.note && line === out.timepoint.line) continue;   // いちばん上の「追記　10〜30話」
      if (BLOCK_KINDS.includes(kind)) {
        const nh = line.includes('追記') ? noteHead(line) : null;
        if (nh && nh.tp && !nh.text && headNext(lines, i)) { turn = nh; noteCur = null; block = null; brBlock = null; continue; }   // 「追記　41〜51話」のすぐ下に「【名前】」：次の追記の見出しまで、どの人もその時点
        if (nh && block) { const inr = !!nh.tp && !nh.text && !turn && !opt.html && secNext(lines, i); noteOpen(block, nh, inr ? { turn: true, inner: true, bul: [] } : null); continue; }
        // 「追記」と書かない「### 41話」「【41〜51話】」「41話：」：下に文があるときだけ。項目の中の見出しの下では、今までどおり小見出し
        const th = block && !opt.html && !turn ? timeHead(line) : null;
        if (th && textNext(i)) {
          let pv = i - 1; while (pv >= 0 && !lines[pv].trim()) pv--; const gap = i > 0 && !lines[i - 1].trim(), P = String(lines[pv] || '').trim();
          if (!inSec && !(th.plain && (/[：:]$/.test(P) || !(gap || noteCur || /^【[^】]{1,40}】$/.test(P))))) { noteOpen(block, th, { bare: true }); continue; }
          if (inSec && /^(?:#{3,6}\s|【)/.test(line)) { noteCur = null; addLine(block, '**' + cleanHead(line) + '**', blockPri); continue; }
        }
      }
      if (noteCur && noteCur.turn) { const x = line.match(/^(#{1,6})\s+(.*)$/), t = x && cleanHead(x[2]);
        if (x && noteCur.inner && /^[▸▶►]/.test(t) && JOB_SEC.test(tHeadKey(t))) { jobSec = { owner: block, title: t.replace(/^[▸▶►]\s*/, '').replace(/\s*\{\{[^}]*\}\}\s*/g, '').trim(), lines: [], inner: true }; (block.jobSecs = block.jobSecs || []).push(jobSec); continue; }
        if (x && !opt.html && brBlock === block && x[1].length >= 3 && x[1].length > kindLv && !/^[▸▶►]/.test(t) && !kindOf(t) && (kind === 'none' || kind === 'wikitext' || (!/【/.test(line) && noteCur.lines.some(l => /^## ▸/.test(l))))) { noteCur.lines.push('**' + t + '**'); continue; }   // 34.22：何人も並べる形も
        if (x && (/^[▸▶►]/.test(t) || (x[1].length > kindLv && !kindOf(t) && !looksLikeEntity(t)))) { noteCur.lines.push(/^[▸▶►]/.test(t) || x[1].length <= 2 ? '## ▸ ' + t.replace(/^[▸▶►]\s*/, '') : '**' + t + '**'); continue; } }
      if (noteCur && /^#{1,6}\s/.test(line)) noteCur = null;
      if (block && /^(?:#{1,6}\s|[■□◆◇▼▶▸►])/.test(line)) inSec = true;
      if (line.startsWith('@@LEAD ')) { if (synCur) synCur.sub = line.slice(7).trim(); else out.synopsis.sub = line.slice(7).trim(); continue; }
      { const sh = line.match(SYN_HEAD); if (sh) { const tp = noteTimepoint(sh[1]); if (tp) { synStart(tp, sh[1]); continue; } } }
      const mh = line.match(/^(#{1,6})\s+(.*)$/);
      const isBullet = /^([*\-・●•]|\d+[.)、])\s*/.test(line);
      const bare = !mh && !isBullet && line.length <= 30 ? cleanHead(line) : '';
      // 【名前】の下の「【ステータス】」「■ ステータス」「ステータス」だけの行：その人のステータスの見出し（「ステータス」という項目にしない）
      if (bare && block && BLOCK_KINDS.includes(kind) && !/^[\[［]/.test(line) && STAT_HEAD.test(stripMarks(bare).replace(/\s+/g, ''))) {
        bagOwner = null;
        if (noteCur && noteCur.owner === block) noteCur.lines.push('## ▸ ステータス'); else addLine(block, '## ▸ ステータス', blockPri);
        continue;
      }
      if (mh || (bare && BARE_HEAD.test(bare) && !(/^【[^】]{1,40}】$/.test(line) && digestAhead(i)))) {
        bagOwner = null;
        const t = mh ? cleanHead(mh[2]) : bare, lv = mh ? mh[1].length : 2, k = kindOf(t);
        if (kind === 'pre' && !k) continue;   // HTML の表紙の部分は、読まない
        if (mh && block && BLOCK_KINDS.includes(kind) && /^[▸▶►]/.test(t)) {
          noteCur = null; triBlock = block;
          if (JOB_SEC.test(tHeadKey(t))) { jobSec = { owner: block, title: t.replace(/^[▸▶►]\s*/, '').replace(/\s*\{\{[^}]*\}\}\s*/g, '').trim(), lines: [] }; (block.jobSecs = block.jobSecs || []).push(jobSec); continue; }
          addLine(block, '## ' + t, blockPri); continue;
        }   // 【名前】の下の「## ▸ ステータス」：その人の見出し
        // 【名前】の下の、▸ のない見出し（「## 概要」「### 小見出し」）：文章のときは、その項目の中の見出し（決まった言葉の見出しと、欄を終える深さの見出しは、今までどおり区切り）
        if (mh && !opt.html && block && brBlock === block && (kind === 'none' || kind === 'wikitext') && lv > kindLv && (!k || (lv >= 3 && !BARE_HEAD.test(t)))) {
          noteCur = null;
          if (lv <= 2) {
            if (JOB_SEC.test(tHeadKey(t))) { jobSec = { owner: block, title: t.replace(/\s*\{\{[^}]*\}\}\s*/g, '').trim(), lines: [] }; (block.jobSecs = block.jobSecs || []).push(jobSec); continue; }
            addLine(block, '## ▸ ' + t, blockPri); continue;
          }
          addLine(block, '**' + t + '**', blockPri); continue;
        }
        // 34.26：種類の見出し（「# 登場人物」）の下でも、「## ▸ 見出し」のあとの「###」は、その人の中の小見出し（「### 仲間」のすぐ下が「【名前】」のときは、今までどおり区切り）
        if (mh && !opt.html && block && triBlock === block && lv >= 3 && lv > kindLv && !(k && BARE_HEAD.test(t)) && !/^【/.test(String(mh[2]).trim()) && !headNext(lines, i) && (brBlock === block || lv > blkLv || SUB_WORD.test(stripMarks(t)))) { noteCur = null; addLine(block, '**' + t + '**', blockPri); continue; }
        if (k) { setKind(k, t); kindLv = lv; memoTop = null; if (k === 'world') worldFallback = worldFallbackOf(t) || '場所'; continue; }
        if (kind === 'world') { const wf = worldFallbackOf(t); if (wf) worldFallback = wf; }
        // 決まった言葉でない見出し
        if (lv >= 3 && BLOCK_KINDS.includes(kind)) {
          // HTML のカードの外の見出し（人物の欄の「その他の新規人物」など）や、項目の名前らしくない見出しは、まとまりの見出しとして扱う
          const sp = splitName(t);
          if ((opt.html && kind === 'people') || !looksLikeEntity(sp.name)) { block = null; if (kind === 'none') title = t; continue; }
          block = itemOf(sp.name, catFor(kind, sp.name)); blkLv = lv; triBlock = null; for (const a of sp.aliases) if (!block.aliases.includes(a)) block.aliases.push(a);
          blockPri = opt.html ? PRI.card : PRI.block; if (blockPri > block.pri) { block.lines = []; block.pri = blockPri; } inSec = false; if (turn) noteOpen(block, turn, { turn: true, bul: [] }); continue;
        }
        if (lv >= 3 && kind === 'story') {
          const tp = noteTimepoint(t);   // 「### 1巻 CHAPTER 2」のように、時点だけの見出しは、その章のあらすじの始まり
          if (tp && !t.replace(tp.text, '').replace(/時点|あらすじ|まとめ|まで|[\s　：:（()）【】\[\]・]/g, '')) { synStart(tp, t); continue; }
          if (synCur) synCur.story.push('#### ' + t); else out.synopsis.story.push('#### ' + t); continue;
        }
        if (lv >= 3 && kind === 'progress') { out.progress.push('**' + t + '**'); continue; }
        if (lv >= 3 && (kind === 'foreshadow' || kind === 'highlights' || kind === 'skip')) continue;
        if (lv >= 3 && kind === 'memo' && memoTop) { title = memoTop + '・' + t; block = null; continue; }   // 「感情変化・グロリア」のように、上の見出しを付ける
        setKind('memo', t); kindLv = lv; if (lv <= 2) memoTop = t; continue;
      }
      if (kind === 'pre' || kind === 'skip') continue;
      const bm = line.match(/^【([^】]{1,40})】\s*(.*)$/);
      if (bm && !bm[2] && !(block && brBlock === block && isSubBr(line)) && kind !== 'story' && kind !== 'foreshadow' && kind !== 'progress' && kind !== 'highlights') {
        const sp = splitName(bm[1]);
        // まとめの欄のカード（「第1章｜喪失」など）や、項目の名前らしくないものは、メモの小見出しにする
        if (kind === 'memo' || (!looksLikeEntity(sp.name) && !digestAhead(i))) { block = null; if (kind === 'memo' || kind === 'none') title = (memoTop ? memoTop + '・' : '') + cleanHead(bm[1]); continue; }
        const pri = kind === 'wikitext' ? PRI.wikitext : (opt.html ? PRI.card : PRI.block);
        block = itemOf(sp.name, catFor(kind, sp.name)); blockPri = pri; bagOwner = null; brBlock = block; triBlock = null;
        for (const a of sp.aliases) if (!block.aliases.includes(a)) block.aliases.push(a);
        if (pri > block.pri) { block.lines = []; block.pri = pri; }
        inSec = false; if (turn) noteOpen(block, turn, { turn: true, bul: [] });
        continue;
      }
      const item = bulletOff(line);
      if (!item) continue;
      if (kind === 'relations') {
        const r = parseRelation(item);
        if (r) out.relations.push(r); else memoPush(title || '関係', item);
        continue;
      }
      if (block && BLOCK_KINDS.includes(kind)) {
        // ステータスの「[所持品]」「[装備]」の下：アイテムの細かい行は、書いたとおりに（「- 」「**効果**」を落とさない。同じ文の行も、1つにまとめない）
        const one = brOne(line);
        if (one) { if (BAG_HEAD.test(line)) bagOwner = block; else if (isStatBr(line)) bagOwner = null; }
        const asIs = bagOwner === block && !one;
        if (noteCur && noteCur.owner === block) { if (noteCur.bul && !asIs && /^[-*・●•]\s/.test(line)) noteCur.bul.push(item); noteCur.lines.push(asIs ? line : item); continue; }
        if (asIs) { if (blockPri > block.pri) { block.lines = []; block.pri = blockPri; } block.lines.push(line); continue; }
        if (/^[-*・●•]\s/.test(line) && !(block.bul = block.bul || []).includes(item)) block.bul.push(item);   // 「- 」の付いていた行（まとめのページ・一覧を本文へ入れるときに、付け直す）
        if (/^[▸▶►]/.test(line)) triBlock = block;
        { const iw = indW(lines[i]); if (labRow && labRow.it === block && iw >= labRow.w + 2) (block.ind = block.ind || []).push(labRow.t + '\u0001' + item); else labRow = KEY_ROW.test(item) ? { it: block, t: item, w: iw } : null; }
        addLine(block, item, blockPri); continue;
      }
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
      if (kind === 'story') { if (synCur) { synPush(item, isBullet); continue; } out.synopsis.story.push(isBullet ? '- ' + item : item); continue; }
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
      for (const n of it.notes || []) (y.notes = y.notes || []).push(n);
      for (const a of it.aliases) if (!y.aliases.includes(a)) y.aliases.push(a);
      out.items.splice(out.items.indexOf(it), 1);
    }
    // 能力値のかぎかっこの行（[筋力-82]）が3つ以上ある項目は、人物（「所属」の見出しの下にあっても、組織にしない）
    for (const it of out.items) {
      if (it.category === '人物') continue;
      const n = it.lines.filter(l => { const m = String(l).match(/^\s*[\[［]\s*([^\]］\-－–—:：]{1,12}?)\s*[-－–—:：]\s*\d/); return m && STAT_KEYS.includes(m[1]); }).length;
      if (n >= 3) it.category = '人物';
    }
    // 見出しごとに「使用者：」「持ち主：」「説明：」の行があるページは「まとめ」（魔法・アイテム・モブなどを、見出しで並べたページ）
    for (const it of out.items) {
      if (it.category === '人物' || (it.jobSecs && it.jobSecs.length)) continue;
      let n = 0, hit = false, secs = 0;
      for (const l of it.lines) { if (/^#{1,6}\s/.test(l)) { secs++; hit = false; continue; } if (secs && !hit && DIGEST_LINE.test(stripMarks(l))) { hit = true; n++; } }
      if (n >= 2) { it.digest = true; it.category = 'まとめ'; }
    }
    const raws = rawSections(src);
    for (const it of out.items) it.rawSecs = raws.filter(r => r.name && (r.name === it.name || String(it.name).startsWith(r.name + '・') || String(it.name).split(/[・･\s]/)[0] === r.name));
    out.rawTop = raws.filter(r => !r.name);
    const blocks = rawBlocks(src, nm => out.items.some(it => sameName(it.name, nm)), src0);
    for (const it of out.items) it.full = bodyText(blocks.filter(b => sameName(it.name, b.name)).reduce((a, b) => a.concat(a.length ? [''] : [], b.lines), []));
    out.fullTop = topText(src0);
    if (!opt.whole && markInner(src0) !== src0) out.alt = parseText(text, Object.assign({}, opt, { whole: true }));   // 置きかえるときの読み方が、足すときと違う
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
    const images = [];
    for (const im of [...doc.querySelectorAll('img')]) {
      const src = im.getAttribute('src') || '';
      if (!/^data:image\//i.test(src) || im.closest('button, nav, aside, footer, .toolbar')) { im.remove(); continue; }
      const k = images.length + 1; images.push({ k, src, alt: cleanHead(im.getAttribute('alt') || '') });
      im.replaceWith(doc.createTextNode(' @@IMG' + k + ' '));
    }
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
      for (const c of n.childNodes) { if (c.nodeType === 3) { const im = String(c.textContent || '').match(/@@IMG\d+/g); if (im) out.push(im.join(' ')); } else walk(c); }
    };
    walk(doc.body);
    // 文章をそのまま <p> に入れただけの HTML（見出しと段落だけで、【名前】だけの段落がある）：書いた文章として読む
    let plain = null;
    try {
      const kids = [...doc.body.children], isP = n => /^(P|DIV)$/.test(n.tagName), ptx = n => { const c = n.cloneNode(true); c.querySelectorAll('br').forEach(b => b.replaceWith(doc.createTextNode('\n'))); return String(c.textContent || '').split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean); };
      if (kids.length && kids.every(n => /^(H[1-6]|P|DIV|BR|HR)$/.test(n.tagName) && !n.querySelector('p, div, ul, ol, li, table, pre, article, section, details, h1, h2, h3, h4, h5, h6')) && kids.some(n => isP(n) && /^【[^】]{1,40}】$/.test(tx(n)))) {
        const ls = []; let started = false;
        for (const n of kids) {
          if (/^H[1-6]$/.test(n.tagName)) { if (started) ls.push('#'.repeat(Number(n.tagName[1])) + ' ' + tx(n)); continue; }   // はじめの【名前】より前の見出し（文書の題）は読まない
          if (!isP(n)) continue;
          for (const l of ptx(n)) { if (/^【[^】]{1,40}】$/.test(l)) started = true; ls.push(l); }
        }
        plain = ls.join('\n');
      }
    } catch (e) { plain = null; }
    return { text: out.join('\n'), headText, figures, images, plain };
  }
  function parseHtml(html) {
    const { text, headText, figures, images, plain } = htmlToLines(html);
    let p = plain != null ? parseText(plain, { headText }) : parseText(text, { html: true, headText });
    if (!p.items.length && !p.relations.length && !p.synopsis.story.length && !p.synopses.length) p = parseText(text, { headText });
    p.figures = figures; p.images = images || [];
    return p;
  }

  // ---- 38.28：図入りのまとめなどを、1つのページにそのまま入れるための読み方。見出し・文・箇条書き・表・図を、元の順番のまま「まとめの文」にする
  const DOC_BLOCK = /^(address|article|aside|blockquote|dd|details|div|dl|dt|fieldset|figcaption|figure|footer|h[1-6]|header|hr|li|main|ol|p|pre|section|summary|table|ul)$/, DOC_SKIP = /^(script|style|noscript|template|button|nav|input|select|textarea|progress|iframe|object|canvas|link|meta|title|head)$/;
  const docSp = s => String(s || '').replace(/([^\x00-\xff])[ \t]*\r?\n[ \t]*(?=[^\x00-\xff])/g, '$1').replace(/[ \t\r\n\u00a0]+/g, ' ');   // 日本語の文の途中の改行（HTML の書き方の都合）は、空白にしない
  // 見出しの深さをそろえる（いちばん上の見出しを ## に）。はじめの # は、ページの名前に使う
  const docEsc = l => /^(#{1,6}\s|[-*+]\s|\d+[.)]\s|\||>|`{3}|-{3,}$|\\)/.test(l) ? '\\' + l : l;   // ふつうの文が、見出しや表の印に見えないように
  function docFinish(lines, title, images, lost) {
    let code = false; const isH = l => { if (/^```/.test(l)) code = !code; return !code && /^#{1,6}\s+\S/.test(l); };
    let L = lines.slice(); const i1 = L.findIndex(l => /^#\s+\S/.test(l)), i0 = L.findIndex(l => l.trim());
    if (i1 >= 0 && i1 === i0) { title = L[i1].replace(/^#\s+/, '').replace(/\*\*|<br>/g, ' ').replace(/\s+/g, ' ').trim(); L.splice(i1, 1); }
    let min = 9, nh = 0, nt = 0; for (const l of L) if (isH(l)) { nh++; min = Math.min(min, l.match(/^#+/)[0].length); }
    code = false; if (min < 9 && min !== 2) L = L.map(l => isH(l) ? '#'.repeat(Math.max(2, Math.min(5, l.match(/^#+/)[0].length - min + 2))) + l.replace(/^#+/, '') : l);
    for (const l of L) if (/^\|(\s*:?-{2,}:?\s*\|)+\s*$/.test(l.trim())) nt++;
    return { title: docSp(title).trim(), text: L.join('\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim(), images, heads: nh, tables: nt, lost: lost || 0 };
  }
  function htmlToDoc(html) {
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html'), images = [], out = []; let lost = 0;
    const styleText = [...doc.querySelectorAll('style')].map(s => s.textContent).join('\n'), put = (...l) => out.push(...l), gap = () => { if (out.length && out[out.length - 1] !== '') out.push(''); };
    const nameOf = n => { const f = n.closest('figure'), c = f && f.querySelector('figcaption'); return docSp(n.getAttribute('alt') || n.getAttribute('aria-label') || (c ? c.textContent : '')).trim(); };
    const mark = im => { const k = images.length + 1; images.push(Object.assign({ k }, im)); return ' @@IMG' + k + ' '; };
    const svgMark = n => {
      const vb = (n.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number); if (vb.length === 4 && vb[2] < 60 && vb[3] < 60) return '';
      const c = n.cloneNode(true); c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); if (!c.getAttribute('width') && vb.length === 4) { c.setAttribute('width', String(vb[2])); c.setAttribute('height', String(vb[3])); }
      const st = doc.createElementNS('http://www.w3.org/2000/svg', 'style'), vm = styleText.match(/(?:body|:root)\s*\{([^{}]*--[a-zA-Z][^{}]*)\}/), vars = vm ? vm[1].split(';').filter(x => /^\s*--/.test(x)).join(';') : '';
      st.textContent = styleText + '\nsvg{' + vars + ';font-family:"Noto Sans JP","Yu Gothic",sans-serif;background:#fff}'; c.insertBefore(st, c.firstChild);
      return mark({ blob: new Blob([new XMLSerializer().serializeToString(c)], { type: 'image/svg+xml' }), alt: nameOf(n) });
    };
    // 文の中：太字・改行・図だけを残す
    const inl = n => {
      if (n.nodeType === 3) return docSp(n.textContent); if (n.nodeType !== 1) return ''; const t = n.tagName.toLowerCase();
      if (t === 'br') return '<br>'; if (t === 'svg') return svgMark(n); if (DOC_SKIP.test(t) || n.hidden) return '';
      if (t === 'img') { const src = n.getAttribute('src') || ''; if (/^data:image\//i.test(src)) return mark({ src, alt: nameOf(n) }); lost++; return nameOf(n) ? '（図：' + nameOf(n) + '）' : ''; }
      const s = [...n.childNodes].map(inl).join('');
      if (/^(b|strong)$/.test(t) && s.trim() && !/\*\*|@@IMG|<br>/.test(s)) return s.replace(/^(\s*)([\s\S]*?)(\s*)$/, '$1**$2**$3');
      return DOC_BLOCK.test(t) && s.trim() ? s + '<br>' : s;
    };
    const tidy = s => docSp(s).replace(/\s*<br>\s*/g, '<br>').replace(/^(<br>|\s)+|(<br>|\s)+$/g, '');
    const para = (s, pre, next) => {   // 図は、自分の行に
      const ps = tidy(s).split(/\s*(@@IMG\d+)\s*/).map(x => tidy(x)).filter(Boolean); let first = true;
      for (const x of ps) { if (/^@@IMG\d+$/.test(x)) { gap(); put(x); continue; } const L = pre ? [x] : x.split('<br>'); for (const l of L) { put(pre ? (first ? pre : next) + l : docEsc(l)); first = false; } }
    };
    const isB = n => n.nodeType === 1 && (DOC_BLOCK.test(n.tagName.toLowerCase())), hasB = n => [...n.children].some(c => isB(c) || (!DOC_SKIP.test(c.tagName.toLowerCase()) && hasB(c)));
    const table = tb => {
      const own = [...tb.rows].filter(r => r.closest('table') === tb), G = [], W = []; 
      own.forEach((r, y) => { G[y] = G[y] || []; let x = 0; for (const c of r.cells) { while (G[y][x] !== undefined) x++; const v = tidy(inl(c)).replace(/\|/g, '｜'), cs = Math.min(40, c.colSpan || 1), rs = Math.min(own.length - y, c.rowSpan || 1); for (let b = 0; b < rs; b++) for (let a = 0; a < cs; a++) { G[y + b] = G[y + b] || []; G[y + b][x + a] = a || b ? '' : v; } x += cs; } W.push(x); });
      const rows = G.filter(r => r.some(v => v)), w = Math.max(0, ...rows.map(r => r.length)); if (!w) return;
      const cap = tb.caption ? tidy(inl(tb.caption)) : ''; gap(); if (cap) { put('**' + cap.replace(/\*\*/g, '') + '**'); put(''); }
      const hd = own[0] && (own[0].closest('thead') || [...own[0].cells].every(c => c.tagName === 'TH')), line = r => '| ' + Array.from({ length: w }, (_, i) => r[i] || '').join(' | ') + ' |';
      put(hd ? line(rows[0]) : line([])); put('|' + ' --- |'.repeat(w)); rows.slice(hd ? 1 : 0).forEach(r => put(line(r))); put('');
    };
    const walk = (n, dep) => {
      let buf = ''; const flush = () => { if (tidy(buf)) { para(buf); gap(); } buf = ''; };
      for (const c of [...n.childNodes]) {
        const t = c.nodeType === 1 ? c.tagName.toLowerCase() : ''; if (t && (DOC_SKIP.test(t) || c.hidden || c.id === 'TOC')) continue;
        if (!t || (!isB(c) && !hasB(c))) { buf += inl(c); continue; }
        flush();
        if (/^h[1-6]$/.test(t)) { const v = tidy(inl(c)), s = v.replace(/@@IMG\d+/g, '').replace(/\*\*/g, '').replace(/<br>/g, '　').trim(), im = v.match(/@@IMG\d+/g) || []; gap(); if (s) put('#'.repeat(Number(t[1])) + ' ' + s); put(...im); continue; }
        if (t === 'summary') { gap(); const s = tidy(inl(c)).replace(/\*\*|<br>/g, ' ').trim(); if (s) put('**' + s + '**'); gap(); continue; }
        if (t === 'hr') { gap(); put('---'); gap(); continue; }
        if (t === 'pre') { gap(); put('```'); put(...String(c.textContent || '').replace(/\n$/, '').split('\n')); put('```'); gap(); continue; }
        if (t === 'table') { table(c); continue; }
        if (t === 'figcaption') { const s = tidy(inl(c)).replace(/<br>/g, ' '); if (s) { while (out.length && out[out.length - 1] === '') out.pop(); put(docEsc(s)); gap(); } continue; }
        if (t === 'ul' || t === 'ol') { if (!dep) gap(); list(c, dep || 0); if (!dep) gap(); continue; }
        if (t === 'blockquote') { gap(); const a = out.length; walk(c, 0); for (let i = a; i < out.length; i++) out[i] = /^@@IMG/.test(out[i]) ? out[i] : ('> ' + out[i]).trimEnd(); while (out.length > a && out[out.length - 1] === '>') out.pop(); gap(); continue; }
        if (t === 'dt') { para('**' + tidy(inl(c)).replace(/\*\*|<br>/g, ' ') + '**'); continue; }
        if (hasB(c)) { walk(c, 0); gap(); } else { para(inl(c)); gap(); }
      }
      flush();
    };
    const list = (ul, dep) => { let no = Number(ul.getAttribute('start')) || 1; for (const li of ul.children) { if (li.tagName !== 'LI') { if (/^(UL|OL)$/.test(li.tagName)) list(li, dep + 1); continue; }
      const sub = []; let s = ''; for (const c of [...li.childNodes]) { if (c.nodeType === 1 && /^(UL|OL|TABLE|FIGURE|PRE)$/.test(c.tagName)) sub.push(c); else s += inl(c); }
      const pad = '  '.repeat(dep), b = ul.tagName === 'OL' ? (no++) + '. ' : '- '; if (tidy(s)) para(s, pad + b, pad + '  '); for (const c of sub) { if (/^(UL|OL)$/.test(c.tagName)) list(c, dep + 1); else { const w = doc.createElement('div'); w.appendChild(c); walk(w, 0); } } } };
    walk(doc.body, 0);
    return docFinish(out, doc.title || '', images, lost);
  }
  function textToDoc(text) {
    const images = []; let lost = 0; const L = String(text || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '').replace(/!\[([^\]\n]*)\]\((data:image\/[^)\s]+)[^)]*\)/g, (m, a, src) => { const k = images.length + 1; images.push({ k, src, alt: docSp(a).trim() }); return '\n@@IMG' + k + '\n'; }).replace(/!\[([^\]\n]*)\]\(([^)\n]+)\)/g, (m, a) => { lost++; return a ? '（図：' + a + '）' : ''; }).replace(/\[([^\[\]\n]+)\]\((?:https?:|#|mailto:)[^)\n]*\)/g, '$1').split('\n');
    return docFinish(L, '', images, lost);
  }
  async function docxToDoc(buf) {
    const r = await docxRead(buf), by = new Map(), bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf), xml = new TextDecoder('utf-8').decode(await unzipOne(bytes, 'word/document.xml')), d = new DOMParser().parseFromString(xml, 'application/xml'), out = [], rels = {}, heads = {}; let lost = 0;
    for (const im of r.images) by.set(im.path, im.k);
    const get = async p => { try { const b = await unzipOne(bytes, p); return b ? new DOMParser().parseFromString(new TextDecoder('utf-8').decode(b), 'application/xml') : null; } catch (e) { return null; } }, A = (n, k) => n && (n.getAttribute('w:' + k) || n.getAttribute(k)) || '', kids = (n, t) => n ? [...n.children].filter(x => x.localName === t) : [], K = (n, t) => kids(n, t)[0];
    { const q = await get('word/_rels/document.xml.rels'); if (q) for (const x of q.getElementsByTagName('Relationship')) rels[x.getAttribute('Id')] = 'word/' + String(x.getAttribute('Target') || '').replace(/^\.?\//, '').replace(/^word\//, ''); }
    { const q = await get('word/styles.xml'); if (q) for (const s of q.getElementsByTagName('*')) if (s.localName === 'style') { const nm = A(K(s, 'name'), 'val'), m = nm.match(/^(?:heading|見出し)\s*([1-6])$/i), ol = A(K(K(s, 'pPr'), 'outlineLvl'), 'val'); if (m) heads[A(s, 'styleId')] = Number(m[1]) + 1; else if (/^(title|表題)$/i.test(nm)) heads[A(s, 'styleId')] = 1; else if (ol !== '' && Number(ol) < 6) heads[A(s, 'styleId')] = Number(ol) + 2; } }
    const text = (n, cell) => { let s = ''; for (const x of n.children) { const t = x.localName; if (t === 'r') { let v = ''; for (const y of x.children) { const u = y.localName; if (u === 't') v += y.textContent; else if (u === 'tab') v += '　'; else if (u === 'br') v += '<br>'; else if (u === 'drawing' || u === 'pict' || u === 'AlternateContent') { for (const z of y.getElementsByTagName('*')) { const id = z.getAttribute('r:embed') || (z.localName === 'imagedata' && z.getAttribute('r:id')); if (!id) continue; const k = by.get(rels[id]); if (k) { if (!v.includes('@@IMG' + k + ' ')) v += ' @@IMG' + k + ' '; } else lost++; } } }
          const rp = K(x, 'rPr'), b = K(rp, 'b'); s += b && !/^(0|false)$/.test(A(b, 'val')) && v.trim() && !/@@IMG|<br>/.test(v) ? '**' + v + '**' : v; } else if (/^(hyperlink|ins|smartTag|sdt|sdtContent)$/.test(t)) s += text(x, cell); } return s.replace(/\*\*\*\*/g, ''); };
    const para = p => { const pp = K(p, 'pPr'), lv = heads[A(K(pp, 'pStyle'), 'val')] || 0, num = K(pp, 'numPr'), s = text(p), ps = s.split(/\s*(@@IMG\d+)\s*/).filter(x => x.trim());
      if (!ps.length) { out.push(''); return; } for (const x of ps) { if (/^@@IMG/.test(x)) { out.push('', x, ''); continue; } if (lv) out.push('', '#'.repeat(lv) + ' ' + x.replace(/\*\*/g, '').replace(/<br>/g, '　').trim(), ''); else if (num) out.push('  '.repeat(Number(A(K(num, 'ilvl'), 'val')) || 0) + '- ' + x.trim()); else out.push(...x.split('<br>')); } };
    const walk = n => { for (const x of n.children) { if (x.localName === 'p') para(x); else if (x.localName === 'tbl') { const R = kids(x, 'tr').map(tr => kids(tr, 'tc').flatMap(tc => { const v = [...tc.children].filter(c => c.localName === 'p').map(p => text(p, 1).trim()).filter(Boolean).join('<br>').replace(/\|/g, '｜'); return [v].concat(Array(Math.max(0, (Number(A(K(K(tc, 'tcPr'), 'gridSpan'), 'val')) || 1) - 1)).fill('')); })), w = Math.max(0, ...R.map(r => r.length)); if (!w) continue; const ln = r => '| ' + Array.from({ length: w }, (_, i) => r[i] || '').join(' | ') + ' |'; out.push('', ln(R[0]), '|' + ' --- |'.repeat(w), ...R.slice(1).map(ln), ''); } else if (/^(body|sdt|sdtContent|document)$/.test(x.localName)) walk(x); } };
    walk(d); return docFinish(out, '', r.images, lost);
  }
  async function docOf(file, text) {
    const nm = file ? String(file.name || '').toLowerCase() : ''; if (file && /\.(zip|json)$/.test(nm)) return null;
    const r = !file ? textToDoc(text) : /\.docx$/.test(nm) ? await docxToDoc(await file.arrayBuffer()) : /\.html?$/.test(nm) ? htmlToDoc(await file.text()) : await (async () => { const t = await file.text(); return /^\s*(<!doctype html|<html)/i.test(t) ? htmlToDoc(t) : textToDoc(t); })();
    if (!r.title && file) r.title = String(file.name).replace(/\.[^.]+$/, ''); return r;
  }

  // JSON：{ "entries": [{ "name", "category", "text", "aliases" }], "relations": [{ "from", "to", "label", "back", "note" }], "memo": "…", "at": "第1巻 第1章" }
  function parseJson(obj) {
    const out = emptyParsed();
    const list = Array.isArray(obj) ? obj : (Array.isArray(obj && obj.entries) ? obj.entries : []);
    for (const e of list) {
      if (!e || !e.name) continue;
      const lines = String(e.text || e.desc || e.basic || '').split('\n').map(x => x.trim()).filter(Boolean);
      out.items.push({ name: stripLinks(e.name), category: String(e.category || '').trim() || null, lines, aliases: Array.isArray(e.aliases) ? e.aliases.map(String) : [], pri: 1, full: bodyText(String(e.text || e.desc || e.basic || '').replace(/\r/g, '').split('\n')) });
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
  // ---- ZIP の中身を全部出す（[{ name, data }]）。名前は UTF-8 か、Windows の日本語（Shift_JIS）
  function zipName(raw, utf) {
    if (utf) return new TextDecoder('utf-8').decode(raw);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch (e) {}
    try { return new TextDecoder('shift_jis').decode(raw); } catch (e) { return new TextDecoder('utf-8').decode(raw); }
  }
  async function unzipAll(bytes, want) {
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) { if (u32(bytes, i) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('zipではありません');
    const count = u16(bytes, eocd + 10), out = [];
    let p = u32(bytes, eocd + 16);
    for (let n = 0; n < count; n++) {
      if (u32(bytes, p) !== 0x02014b50) break;
      const flag = u16(bytes, p + 8), method = u16(bytes, p + 10), csize = u32(bytes, p + 20), nlen = u16(bytes, p + 28);
      const xlen = u16(bytes, p + 30), clen = u16(bytes, p + 32), loff = u32(bytes, p + 42);
      const name = zipName(bytes.subarray(p + 46, p + 46 + nlen), flag & 0x800);
      p += 46 + nlen + xlen + clen;
      if (/\/$/.test(name) || /(^|\/)(__MACOSX|\.)/.test(name)) continue;
      if (want && !want(name)) { out.push({ name, data: null }); continue; }   // 38.3
      const start = loff + 30 + u16(bytes, loff + 26) + u16(bytes, loff + 28), raw = bytes.subarray(start, start + csize);
      let data = null;
      if (method === 0) data = raw;
      else if (method === 8) { const st = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')); data = new Uint8Array(await new Response(st).arrayBuffer()); }
      if (data) out.push({ name, data });
    }
    return out;
  }
  // ZIP を、文書と画像に分ける。同じ名前の画像は SVG を先に使う（SVG → PNG → WebP → JPEG → GIF）
  const ZIP_IMG = { svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' }, ZIP_RANK = ['svg', 'png', 'webp', 'jpg', 'jpeg', 'gif'];
  // 34.12：ZIP の中の ZIP。名前に「取り込み」「import」があるもの、なければ（外側に Wiki の文がないときだけ）Wiki の文が入っているものを、中身として使う。more は、使わなかったほうの文書（読むファイルを選びなおす欄に出す）。pick は、選びなおした文書の path
  const isWikiDoc = d => !isSumDoc(d) && !isPinDoc(d) && !/^read[ _-]?me$/i.test(d.base) && zipDocRank(d) < 20;
  async function zipBundle(bytes, pick) {
    const files = await unzipAll(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)), out = zipSplit(files), ins = [];
    for (const f of files.filter(f => /\.zip$/i.test(f.name) && f.data.length < 8e7).slice(0, 20)) {
      let b; try { b = zipSplit(await unzipAll(f.data), f.name + '/'); } catch (e) { continue; }   // 壊れた ZIP は、今までどおり読まない
      b.name = f.name.split('/').pop(); b.wiki = b.docs.some(isWikiDoc); if (b.wiki || b.docs.some(isSumDoc) || b.docs.some(isPinDoc)) ins.push(b);
    }
    if (!ins.length) return out;
    const named = ins.filter(b => /取り?込み?|import/i.test(b.name)), plain = out.docs.some(isWikiDoc) ? [] : ins.filter(b => b.wiki && !/閲覧|見る|view|旧|前の|old|backup|控え|見本|sample/i.test(b.name));
    const all = [out].concat(ins), by = pick && all.find(b => b.docs.some(d => d.path === pick)), use = by || named.find(b => b.wiki) || plain[0] || named[0] || out;
    const r = { docs: use.docs.slice(), imgs: use.imgs, more: [] };
    if (use !== out) {   // 中の ZIP にないものだけ、分けて入っている ZIP・外側から足す
      const rest = ins.filter(b => b !== use && !b.wiki && (named.includes(b) || !named.length)).concat(out);
      const fill = f => { if (!r.docs.some(f)) { const b = rest.find(b => b.docs.some(f)); if (b) r.docs.push(...b.docs.filter(f)); } };
      fill(isWikiDoc); fill(isSumDoc); fill(isPinDoc); if (!r.imgs.length) r.imgs = (rest.find(b => b.imgs.length) || use).imgs;
    }
    r.more = all.flatMap(b => b.docs).filter(d => !r.docs.includes(d)); return r;
  }
  function zipSplit(files, pre) {
    const docs = [], imgs = new Map();
    for (const f of files) {
      const file = f.name.split('/').pop(), m = file.match(/^(.*)\.([^.]+)$/); if (!m) continue;
      const base = m[1].trim(), ext = m[2].toLowerCase();
      if (ZIP_IMG[ext]) { const cur = imgs.get(base); if (!cur || ZIP_RANK.indexOf(ext) < ZIP_RANK.indexOf(cur.ext)) imgs.set(base, { name: base, ext, blob: new Blob([f.data], { type: ZIP_IMG[ext] }) }); }
      else if (/^(html?|md|markdown|txt|docx|json)$/.test(ext)) docs.push({ name: file, path: (pre || '') + f.name, base, ext, data: f.data });
    }
    return { docs, imgs: [...imgs.values()] };
  }
  // あらすじらしい文書か（名前に summary・あらすじ など）
  const isSumDoc = d => /(summary|synopsis|あらすじ|まとめ)/i.test(d.name) && /^(md|markdown|txt)$/.test(d.ext);
  function unesc(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'); }
  // Word：本文と画像。画像は、その場所に「@@IMG番号」の印を置く
  async function docxRead(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const xmlBytes = await unzipOne(bytes, 'word/document.xml');
    if (!xmlBytes) throw new Error('Wordの本文が見つかりません');
    const xml = new TextDecoder('utf-8').decode(xmlBytes), rels = {};
    try { const rb = await unzipOne(bytes, 'word/_rels/document.xml.rels'); if (rb) { const rx = new TextDecoder('utf-8').decode(rb); for (const m of rx.matchAll(/<Relationship\b[^>]*>/g)) { const id = (m[0].match(/\bId="([^"]+)"/) || [])[1], tg = (m[0].match(/\bTarget="([^"]+)"/) || [])[1]; if (id && tg) rels[id] = tg; } } } catch (e) {}
    const images = [], seen = new Map();
    const text = xml.split('</w:p>').map(seg => {
      const t = [], re = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>|r:embed="([^"]+)"/g; let m;
      while ((m = re.exec(seg))) {
        if (m[1] !== undefined) t.push(unesc(m[1]));
        else if (m[2] !== undefined) { const tg = rels[m[2]]; if (!tg || !/\.(png|jpe?g|gif|webp|bmp)$/i.test(tg)) continue; if (!seen.has(tg)) { seen.set(tg, images.length + 1); images.push({ k: images.length + 1, path: 'word/' + tg.replace(/^\.?\//, '').replace(/^word\//, '') }); } t.push(' @@IMG' + seen.get(tg) + ' '); }
        else if (m[0] === '<w:tab/>') t.push('\t'); else t.push('\n');
      }
      return t.join('');
    }).join('\n');
    for (const im of images) { try { const b = await unzipOne(bytes, im.path), ext = (im.path.match(/\.(\w+)$/) || [, 'png'])[1].toLowerCase(); if (b) im.blob = new Blob([b], { type: 'image/' + (ext === 'jpg' ? 'jpeg' : ext) }); } catch (e) {} }
    return { text, images: images.filter(x => x.blob) };
  }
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
    if (/^\*\*.+\*\*$/.test(String(line).trim()) || /^[▸▶►]/.test(String(line).trim())) return false;   // 項目の中の見出しは、能力の行にしない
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
  // 36.9：説明の行を、本文の形にする（見出しは「## ▸ 概要」、「- 」の付いていた行は「- 」、字下げの行は「  - 」）。isH：見出しの行か。dash：「- 」を付けるか（なければ bul で決める）
  function bodyParts(lines, isH, bul, ind, dash) {
    const B = new Set(bul || []), I = new Set(ind || []), out = { intro: [], secs: [] }; let cur = null, top = null;
    for (const x0 of lines) {
      const x = String(x0).trim(); if (!x) continue;
      if (isH(x)) { const k = bkKey(tHeadKey(x)), was = k ? out.secs.find(sc => sc.key === k) : null; top = null; if (was) { cur = was; continue; }   // 36.11：同じ見出しは1つに
        cur = { head: '## ' + x.replace(/^#{1,6}\s*/, '').replace(/^(?![▸▶►])/, '▸ '), key: k, lines: [] }; out.secs.push(cur); continue; }
      const arr = cur ? cur.lines : out.intro;
      if (/^[▸▶►]/.test(x) || /^(- |\||!\[\[|\{\{)/.test(x)) { arr.push(x); top = /^- /.test(x) ? x : null; continue; }
      if (top && I.has(top + '\u0001' + x)) { arr.push('  - ' + x); continue; }
      arr.push(((dash ? dash(x, cur) : B.has(x)) ? '- ' : '') + x); top = x;
    }
    return out;
  }
  // 本文に入れる：自分で書いた説明のすぐ下（はじめの見出しの前）へ。同じ見出しが本文にもうあれば、その見出しの終わりへ足す。中身のない見出しは入れない
  function putBodyParts(basic, P) {
    const L = String(basic || '').replace(/\s+$/, '').split('\n').filter((l, i, a) => a.length > 1 || l.trim()), H = l => /^\s{0,3}#{1,2}\s/.test(l);
    for (const sc of P.secs) { if (!sc.lines.length) continue; const h = L.findIndex(l => H(l) && bkKey(tHeadKey(l)) === sc.key); if (h < 0) continue; let e = h + 1; while (e < L.length && !H(L[e])) e++; while (e > h + 1 && !L[e - 1].trim()) e--; L.splice(e, 0, ...sc.lines); sc.done = true; }
    const ins = P.intro.slice(); for (const sc of P.secs) if (sc.lines.length && !sc.done) { if (ins.length) ins.push(''); ins.push(sc.head, ...sc.lines); }
    if (!ins.length) return L.join('\n') + (L.length ? '\n' : '');
    let end = L.findIndex(H); if (end < 0) end = L.length; let a = end; while (a > 0 && !L[a - 1].trim()) a--;
    L.splice(a, end - a, ...(a > 0 ? [''] : []), ...ins, ...(end < L.length ? [''] : []));
    return L.join('\n').replace(/\n*$/, '\n');
  }
  // 案2：前の「## ▸ 取り込んだ説明」の箱を、本文の見出しにもどす。はじめの分は本文へ、時点の付いた分は返す（呼ぶ側が、その時点の追記へ）
  //   箱の中では「- 」と「## 」が外れているので、「▸ 名前」の行を見出しに（話・章・巻などの数のある行は、中の区切り）。概要・説明の中の文はそのまま、ほかの見出しの中は「- 」の行に
  const BOX_SUB = /[0-9０-９]|^[▸▶►]\s*(?:第?[一二三四五六七八九十百]+[話章巻部節幕]|プロローグ|エピローグ|序章|終章|番外編?|外伝)/;
  const BOX_PARA = /^(概要|説明|あらすじ|人物像|紹介|はじめに|まとめ)$/;
  function boxToBody(basic) {
    const s = importedSec(basic); if (s.h < 0) return null;
    const first = s.blocks.filter(b => !b.ep), later = s.blocks.filter(b => b.ep && b.lines.length), lines = [].concat(...first.map(b => b.lines));
    let a = s.h; while (a > 0 && !s.L[a - 1].trim()) a--;
    const L = s.L.slice(); L.splice(a, s.e - a, ...(s.e < L.length && a > 0 ? [''] : []));
    const heads = lines.filter(x => /^[▸▶►]/.test(x) && !BOX_SUB.test(x));
    const P = bodyParts(lines, x => heads.includes(x), [], [], (x, cur) => !!cur && !BOX_PARA.test(tHeadKey(cur.head)) && (/^[^：:。]{1,20}[：:]\S/.test(x) || !/[。！？」）]$/.test(x)));
    return { basic: putBodyParts(L.join('\n'), P), later, heads: P.secs.filter(x => x.lines.length).map(x => tHeadKey(x.head)), intro: P.intro.length };
  }
  // 36.11：同じ見出し（## ）が2つ以上あれば1つにまとめる（あとの見出しの中身を、はじめの見出しの終わりへ。見出しの時点の印は、移した行に付ける）。
  //        人物でないページの「所属」「貴族」「家門」「諸侯」の見出しは、「- 」の行の家を位の順に（皇室・大公・公爵・侯爵・辺境伯・伯爵・子爵・男爵・準男爵）。位のない行は、すぐ上の家といっしょに動く。
  //        → { basic, merged：まとめた見出し, sorted：並べた見出し }。変わらないときは null
  const NOBLE_RANK = [[/準男爵|騎士爵|士爵/, 8], [/大公/, 1], [/辺境伯/, 4], [/皇室|王室|皇族|王族|帝室|皇家|王家|皇帝|国王/, 0], [/公爵|公家/, 2], [/侯爵|侯家/, 3], [/伯爵|伯家/, 5], [/子爵/, 6], [/男爵/, 7]];
  const RANK_SEC = /所属|貴族|家門|諸侯/, ROW_B = /^(?:[-*•]\s+|[・●]\s*)\S/;
  function nobleRank(x) { const t = stripMarks(noBullet(String(x))).replace(/\[\[|\]\]/g, '').split(/[（(：:、,，]/)[0]; for (const [re, n] of NOBLE_RANK) if (re.test(t)) return n; return -1; }
  function rankRows(lines) {
    const out = lines.slice(); let changed = false, i = 0;
    while (i < out.length) {
      if (!ROW_B.test(out[i])) { i++; continue; }
      const rows = []; let j = i;
      while (j < out.length && ROW_B.test(out[j])) { const r = [out[j++]]; while (j < out.length && /^[ \t　]{2,}\S/.test(out[j])) r.push(out[j++]); rows.push(r); }
      // 位のない行（家でない行・家の説明）は、すぐ上の家といっしょに動く。はじめの家より上の行は、上のまま
      const gs = []; for (const r of rows) { const n = nobleRank(r[0]); if (n >= 0 || !gs.length) gs.push({ n, rows: [r] }); else gs[gs.length - 1].rows.push(r); }
      if (gs.filter(g => g.n >= 0).length >= 2) {
        const ord = gs.map((g, k) => k).sort((a, b) => (gs[a].n - gs[b].n) || a - b);
        if (ord.some((x, k) => x !== k)) { out.splice(i, j - i, ...[].concat(...ord.map(k => [].concat(...gs[k].rows)))); changed = true; }
      }
      i = j;
    }
    return changed ? out : null;
  }
  function tidyHeads(basic, person) {
    const L = String(basic || '').replace(/\s+$/, '').split('\n'), H = l => /^\s{0,3}#{1,2}\s/.test(l);
    const pre = [], secs = []; let cur = null;
    for (const l of L) { if (H(l)) { cur = { head: l, key: bkKey(tHeadKey(l)), lines: [] }; secs.push(cur); } else (cur ? cur.lines : pre).push(l); }
    const trimE = a => { while (a.length && !String(a[a.length - 1]).trim()) a.pop(); return a; }, trimS = a => { while (a.length && !String(a[0]).trim()) a.shift(); return a; };
    const keep = [], by = new Map(), merged = [], sorted = [];
    for (const sc of secs) {
      const f = sc.key ? by.get(sc.key) : null;
      if (!f) { if (sc.key) by.set(sc.key, sc); keep.push(sc); continue; }
      const mk = marksIn(sc.head), add = mk && mk !== marksIn(f.head) ? mk : '';
      const mv = trimS(sc.lines.slice()).map(l => add && l.trim() && !marksIn(l) && !/^\s*(#|\||!\[\[)/.test(l) ? l + ' ' + add : l);
      trimE(f.lines); f.lines.push(...mv); merged.push(tHeadKey(sc.head));
    }
    if (!person) for (const sc of keep) if (RANK_SEC.test(tHeadKey(sc.head))) { const r = rankRows(sc.lines); if (r) { sc.lines = r; sorted.push(tHeadKey(sc.head)); } }
    if (!merged.length && !sorted.length) return null;
    const out = trimE(pre.slice());
    for (const sc of keep) { trimE(sc.lines); if (out.length) out.push(''); out.push(sc.head, ...sc.lines); }
    return { basic: out.join('\n') + '\n', merged: [...new Set(merged)], sorted: [...new Set(sorted)] };
  }
  // 38.2：見出しの中の「{{20話から}}」だけの行を、その下の行の終わりの印に直す。次の印か見出しまでを、同じ話数と見る（今ある見出しへ足すときと同じ）
  // 直すのは、画面で「20話〜」の小見出しになる所だけ。値を置きかえる見出し（プロフィール・ステータスなど）、「▸」や表のある所、題の付いた区切り（{{20話から}} 題）はそのまま
  // only：この見出しの中だけ（secKeyOf の Set）。→ { basic, secs: [見出し], n: 印を付けた行の数 }。直す所がなければ null
  const MK_ONLY = /^\s*(\{\{[^{}]*から\s*\}\})\s*$/, MK_LEAD = /^\s*\{\{[^{}]*から\s*\}\}\s*\S/, MK_STAY = /プロフィール|基本情報|ステータス|能力値|スキル|技能|装備|アイテム|所持品|攻略|好感度|ルート|取り込んだ説明/;
  const PG_EDGE = /^\s{0,3}(?:#{1,4}\s*)?【\s*(?:[0-9０-９]{1,2}\s*(?:[PpＰｐ]|ページ)|[IiＩｉ][FfＦｆ])\s*】/;
  function rowMark(l, mk) {
    const epF = x => Number((normMarks(x).match(/\{\{\s*第?\s*(\d{1,4})\s*話\s*から/) || [])[1]) || 0, own = l.match(/\{\{[^{}]*から\s*\}\}/), t = l.replace(/\s+$/, '');
    if (own) { const a = epF(own[0]), b = epF(mk); return a && b && a < b ? t.replace(own[0], () => mk) : t; }   // 行にも印があるときは、あとの話のほう
    const e = t.match(/(?:\s*\{\{[^{}]*話\s*で[^{}]*\}\})+$/);   // 終わりの印（{{50話で 解消}}）の前へ
    return e ? t.slice(0, e.index) + ' ' + mk + ' ' + e[0].trim() : t + ' ' + mk;
  }
  function inlineMarks(basic, only) {
    const L = String(basic || '').split('\n'); if (!L.some(l => MK_ONLY.test(l))) return null;
    const HD = /^\s{0,3}(#{1,6})\s+(.*)$/, edge = l => HD.test(l) || PG_EDGE.test(l), bul = l => /^\s*[-*・●]\s/.test(String(l || '')), lastOf = a => { for (let k = a.length - 1; k >= 0; k--) if (a[k].trim()) return a[k]; return ''; };
    const out = [], secs = []; let n = 0, i = 0, stay = 0, top = '';
    while (i < L.length) {
      const hm = L[i].match(HD), pg = PG_EDGE.test(L[i]); out.push(L[i]); i++; if (pg) { stay = 0; top = ''; continue; } if (!hm) continue;
      const lv = hm[1].length, key = tHeadKey(hm[2]); if (lv <= 2) top = secKeyOf(hm[2]);
      if (stay && lv > stay) continue; stay = 0;
      if (MK_STAY.test(key) || REL_SEC.test(key)) { stay = lv; continue; }
      if (only && !only.has(top)) continue;
      let j = i; while (j < L.length && !edge(L[j])) j++;
      const B = L.slice(i, j), at = B.map((l, k) => MK_ONLY.test(l) ? k : -1).filter(k => k >= 0);
      if (!at.length || at.length + (B.slice(0, at[0]).some(l => l.trim()) ? 1 : 0) < 2) continue;
      if (B.some(l => /^\s*[▸▶►]\s/.test(l) || /^\s*(\||```)/.test(l) || MK_LEAD.test(l))) continue;
      const R = []; let mk = '', c = 0;
      for (let k = 0; k < B.length; k++) {
        const l = B[k], m = l.match(MK_ONLY);
        if (m) {
          let z = k + 1; while (z < B.length && !B[z].trim()) z++;
          if (z >= B.length || MK_ONLY.test(B[z])) { mk = ''; continue; }   // 下に何もない印は、外す（空の小見出しになるため）
          mk = m[1]; const p = lastOf(R);
          if (p && bul(p) && bul(B[z])) while (R.length && !R[R.length - 1].trim()) R.pop(); else if (p && R[R.length - 1].trim()) R.push('');
          k = z - 1; continue;
        }
        if (!mk || !l.trim() || /^\s*([-*_])\1{2,}\s*$/.test(l)) { R.push(l); continue; }
        const f = l.match(/^\s*［(掲示板|報道)(?:[\s　][^］]*)?］/);   // 掲示板・SNS の枠：はじまりの行だけに付ける
        if (f) { const z = B.findIndex((x, y) => y > k && x.trim() === '［／' + f[1] + '］'); if (z > 0) { R.push(rowMark(l, mk), ...B.slice(k + 1, z + 1)); c++; k = z; continue; } }
        R.push(rowMark(l, mk)); c++;
      }
      if (!c) continue;
      out.push(...R); i = j; n += c; secs.push(tHeadKey(hm[2]).replace(/\[\[|\]\]/g, ''));
    }
    return n ? { basic: out.join('\n'), secs: [...new Set(secs)], n } : null;
  }
  // 取り込んだ説明を足す。同じ時点のものは書きかえる。同じ文が前の時点にあれば、足さない。能力の行は abil で返す（呼ぶ側が「能力」の欄へ）
  function addImported(basic, lines, ep, isName) {
    const all = lines.map(x => String(x).trim()).filter(Boolean);
    const abil = all.filter(x => isAbilityLine(x, isName)), add = all.filter(x => !abil.includes(x));
    if (!add.length) return { basic, changed: false, abil };
    const s = importedSec(basic), blocks = s.blocks.map(b => ({ ep: b.ep, lines: b.lines.slice() }));
    const newN = normText(add.join(''));
    if (blocks.some(b => normText(b.lines.join('')) === newN)) return { basic, changed: false, abil };
    const same = blocks.find(b => b.ep === ep);
    if (same) same.lines = add; else blocks.push({ ep, lines: add });
    return { basic: writeImported(basic, blocks), changed: true, abil };
  }

  // ---- ステータス：文の中の能力値を読む（「筋力10／敏捷11」「魔力00→03」「体力：12」）
  const STAT_KEYS = ['筋力', '敏捷', '体力', '知力', '耐久', '幸運', '魔力', '精神', '器用', '魅力', '防御', '攻撃', '速度', '素早さ', '知恵', '生命力', '霊力', '気力', '感覚', 'カリスマ', 'HP', 'MP', 'SP', 'レベル', 'Lv', 'LV', 'Lv.'];
  const escRe = x => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // ステータスの欄：見出しの行と、その終わり
  let stForm = null;   // いま行を足している姿（null＝ふだんの姿）
  const formOf = l => { const m = String(l || '').replace(/\{\{[^}]*\}\}/g, '').trim().match(/^[\[［【]\s*(?:姿|形態|フォーム)\s*[-－–—:：ー]\s*([^\]］】]+?)\s*[\]］】]$/); return m ? m[1].replace(/\[\[|\]\]/g, '').trim() : ''; };
  // 姿の区切りの行（欄のいちばん上に書いた区切りは、ふだんの姿の名前なので数えない）→ [{ i, name }]
  function formDivs(L, h, e) {
    const out = []; let seen = false, base = '';
    for (let i = h + 1; i < e; i++) { const t = L[i].trim(); if (!t) continue; const nm = formOf(t); if (nm) { if (!seen && !out.length && !base) base = nm; else if (nm !== base) out.push({ i, name: nm }); continue; } if (/^[\[［【]/.test(t)) seen = true; }
    return out;
  }
  function statSecAll(L) {
    const h = L.findIndex(l => isHead(l) && /ステータス|能力値/.test(l)); if (h < 0) return null;
    const lv = (L[h].match(/^\s{0,3}(#{1,4})/) || [, '##'])[1].length;
    let e = h + 1; while (e < L.length && !(isHead(L[e]) && (L[e].match(/^\s{0,3}(#{1,4})/) || [, '#'])[1].length <= lv)) e++;
    return { h, e };
  }
  function statSec(L) {
    const all = statSecAll(L); if (!all) return null;
    const ds = formDivs(L, all.h, all.e); if (!ds.length) return stForm ? null : all;
    if (!stForm) return { h: all.h, e: ds[0].i };
    const k = ds.findIndex(d => d.name === stForm); if (k < 0) return null;
    let e = all.e; for (let j = k + 1; j < ds.length; j++) if (ds[j].name !== stForm) { e = ds[j].i; break; }
    return { h: ds[k].i, e };
  }
  // ステータスの欄の、名前の行を読む → [{ i, key, val, pre, sep, post, ep }]
  function statRows(L, sec) {
    const out = []; let blk = 0;
    for (let i = sec.h + 1; i < sec.e; i++) {
      const raw = normMarks(L[i]), only = raw.trim().match(/^\{\{\s*第?\s*(\d{1,4})\s*話\s*から\s*\}\}$/); if (only) { blk = Number(only[1]); continue; } if (!raw.trim()) { blk = 0; continue; }
      const mk = raw.match(/\{\{\s*第?\s*(\d{1,4})\s*話\s*から\s*\}\}/), ep = mk ? Number(mk[1]) : blk, t = raw.replace(/\s*\{\{[^}]*\}\}/g, '');
      const br = [...t.matchAll(/[\[［【]\s*([^\s\-－：:\]］】]{1,12})\s*(?:[-－：:]|\s)\s*([^\]］】]*?)\s*[\]］】]/g)];
      if (br.length) { for (const b of br) out.push({ i, key: b[1], val: b[2], kind: 'br', ep }); continue; }
      const om = t.match(/^\s*[\[［【]\s*([^\s\-－：:\]］】]{1,12})\s*[-－：:]\s*([^\]］】]*)$/);   // 何行かにわたる [総評 - … の始まり
      if (om) { out.push({ i, key: om[1], val: om[2], kind: 'br', ep }); continue; }
      const m = t.match(/^(\s*(?:[-*・●]\s*)?)([^\s：:]{1,12})(\s*[：:]\s*)(.*?)\s*$/);
      if (m) out.push({ i, key: m[2], val: m[4], pre: m[1], sep: m[3], kind: 'kv', ep });
    }
    return out;
  }
  // 文の中の能力値。keys は、その項目のステータスの欄に、もうある名前（足して読む）
  function statsIn(text, keys) {
    const ks = [...new Set(STAT_KEYS.concat(keys || []))].filter(Boolean).sort((a, b) => b.length - a.length);
    const re = new RegExp('(' + ks.map(escRe).join('|') + ')\\s*(?:[：:=]|は)?\\s*([0-9０-９]+(?:\\.[0-9]+)?)(?:\\s*[→⇒➡]\\s*([0-9０-９]+(?:\\.[0-9]+)?))?(?![0-9０-９]|\\s*[個人日年回枚歳%％倍])', 'g');
    const got = new Map();
    for (const line of String(text || '').split('\n')) {
      if (/成長限界/.test(line) && !/能力値|ステータス/.test(line)) continue;
      let m; re.lastIndex = 0;
      while ((m = re.exec(line))) { const v = (m[3] || m[2]).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)); got.set(m[1], v); }
    }
    return [...got].map(([key, val]) => ({ key, val }));
  }
  // ステータスの欄に、その時点からの値を入れる。いまの最新と同じ値なら、入れない。入れた数を返す
  function addStats(entry, stats, ep) {
    if (!stats.length) return 0;
    let L = String(entry.basic || '').split('\n'), sec = statSec(L);
    if (!sec) { const b = String(entry.basic || '').replace(/\s*$/, ''); L = (b ? b + '\n\n' : '').concat('## ▸ ステータス').split('\n'); sec = statSec(L); }
    const rows = statRows(L, sec), br = rows.some(r => r.kind === 'br') && !rows.some(r => r.kind === 'kv');
    const add = [];
    // 数の値は、数でくらべる（「8/成長限界値 一般以下」と「8」、「08」と「8」は同じ）
    const numOf = v => { const m = String(v == null ? '' : v).trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).match(/^(\d+(?:\.\d+)?)(?![\d.])/); return m ? Number(m[1]) : null; };
    const sameVal = (rv, v) => String(rv).trim() === String(v) || (/^[0-9０-９]+(\.[0-9]+)?$/.test(String(v)) && numOf(rv) !== null && numOf(rv) === numOf(v));
    for (const st of stats) {
      const isNum = /^[0-9０-９]+(\.[0-9]+)?$/.test(String(st.val));
      const mine0 = rows.filter(r => r.key === st.key && (!ep || !r.ep || r.ep <= ep));
      // 「[魔力 - 08][魔力 - 成長限界値：…]」のように1行に2つあるときは、数の入ったほうを見る
      const mine = (isNum && mine0.some(r => numOf(r.val) !== null) ? mine0.filter(r => numOf(r.val) !== null) : mine0).sort((a, b) => (a.ep || 0) - (b.ep || 0));
      const last = mine[mine.length - 1];
      if (last && sameVal(last.val, st.val)) continue;
      if (rows.some(r => r.key === st.key && r.ep === ep && sameVal(r.val, st.val))) continue;
      const tmpl = rows.filter(r => r.key === st.key).pop();
      let line;
      if (tmpl && tmpl.kind === 'br') {   // 前の行の形に合わせる（[体力-09/成長限界値 一般以下] → [体力-10/成長限界値 一般以下]）
        const tok = (String(L[tmpl.i]).match(new RegExp('[\\[［【]\\s*' + escRe(st.key) + '\\s*(?:[-－：:]|\\s)[^\\]］】]*[\\]］】]')) || [''])[0];
        line = tok && /\d/.test(tok) && /^[0-9０-９]+(\.[0-9]+)?$/.test(String(st.val)) ? tok.replace(/^([\[［【]\s*[^\]］】\d]*?)([0-9０-９]+(?:\.[0-9]+)?)/, (m, a) => a + st.val) : '[' + st.key + ' - ' + st.val + ']';
      } else if (!tmpl && br) line = '[' + st.key + ' - ' + st.val + ']';
      else line = (tmpl ? tmpl.pre : '- ') + st.key + (tmpl ? tmpl.sep : '：') + st.val;
      add.push({ key: st.key, line: line + (ep > 0 && (last || rows.length) ? ' ' + markOf(ep) : '') });
    }
    if (!add.length) return 0;
    for (const a of add) { sec = statSec(L); L.splice(statInsAt(L, sec, a.key), 0, a.line); }
    entry.basic = L.join('\n').replace(/\n*$/, '\n'); return add.length;
  }
  // ===== 時点の印と、ステータスの欄に入れる場所 =====
  let normMarks = x => x, labelOf = null;   // applyPlan で作品に合わせて入れる（「{{1巻CHAPTER4から}}」→「{{4話から}}」、4 →「1巻 CHAPTER 4」）
  const markEp = mk => { const m = normMarks(String(mk || '')).match(/\{\{\s*第?\s*(\d{1,4})\s*話\s*から\s*\}\}/); return m ? Number(m[1]) : 0; };
  function markOf(ep) {
    if (labelOf) { try { const lb = labelOf(ep), mk = lb ? '{{' + lb + 'から}}' : ''; if (mk && markEp(mk) === ep) return mk; } catch (e) {} }
    return '{{' + ep + '話から}}';
  }
  // 行の終わり：何行にわたる [総評 - …] は、閉じる行まで。その下の説明の行（[…。]）も、ひとまとまり
  function statItemEnd(L, i, e) {
    let j = i; const open = s => (String(s).match(/[\[［【]/g) || []).length > (String(s).match(/[\]］】]/g) || []).length;
    if (open(L[j])) { j++; while (j < e && !/[\]］】]/.test(L[j])) j++; }
    while (j + 1 < e && /^\s*[\[［【]/.test(L[j + 1]) && !brKeyOf(L[j + 1]) && !/^\s*[\[［【][^\]］】]{0,14}[-－–—:：]/.test(L[j + 1])) j = statItemEnd(L, j + 1, e);
    return j;
  }
  // 入れる場所：同じ名前の行のすぐ下。無ければ、能力値なら能力値の行の下、そのほかは総評の前
  function statInsAt(L, sec, key) {
    const rows = statRows(L, sec), same = rows.filter(r => r.key === key);
    if (same.length) return statItemEnd(L, same[same.length - 1].i, sec.e) + 1;
    const isNum = STAT_KEYS.includes(key); let pool = rows.filter(r => isNum ? STAT_KEYS.includes(r.key) : !/^(総評|評価)$/.test(r.key));
    let sb = sec.h + 1; while (sb < sec.e && !isHead(L[sb])) sb++;   // 34.26：「### 耐性」のような小見出しの中には入れず、その前へ
    if (sb < sec.e && !(isNum && pool.length)) { pool = pool.filter(r => r.i < sb); if (!pool.length) { while (sb > sec.h + 1 && !L[sb - 1].trim()) sb--; return sb; } }
    if (pool.length) return statItemEnd(L, pool[pool.length - 1].i, sec.e) + 1;
    let ins = sec.e; while (ins > sec.h + 1 && !L[ins - 1].trim()) ins--; return ins;
  }
  // ===== かぎかっこのステータスの行（[体力-09/…]→[体力-10/…] {{1巻CHAPTER4から}}） =====
  const ST_INFO_KEYS = ['名前', '称号', '年齢', '性向', '属性', '職業', '装備', '特性', 'スキル', '総評', '所属', '種族', '性別', '能力値', 'ステータス', '所持品', '持ち物', 'アイテム', 'インベントリ', '職業効果', '職業スキル', 'クラス効果', '職業特性', '姿', '形態', 'フォーム', '肩書き', '肩書', '役職', '地位'];
  const JOB_SEC = /(職業|クラス|ジョブ).*(補正|ボーナス)|職業効果|習得知識|職業スキル|クラス効果|^(職業|クラス|ジョブ)の?(変遷|遍歴|履歴)$|^転職(の?履歴|歴)?$|^(職業|クラス|ジョブ)$/;   // 30.5：ただの「職業」も
  // 区切りの行（[所持品] [装備] [特性] …）：下の行も、ひとまとまりで運ぶ
  const BAG_KEYS = /^(所持品|持ち物|アイテム|インベントリ)$/, BAG_HEAD = /^[\[［【]\s*(所持品|持ち物|アイテム|インベントリ|装備)\s*[\]］】]\s*(?:\{\{[^}]*\}\}\s*)*$/;
  const SECT_KEYS = /^(所持品|持ち物|アイテム|インベントリ|装備|特性|スキル|称号|職業効果|職業スキル)$/;
  const ACC_KEYS = /^(称号|タイトル|二つ名|職業効果|職業スキル|クラス効果|職業特性|肩書き|肩書|役職|地位)$/;   // 増えていく項目（同じ時点の行を、置きかえない）
  const brOne = t => /^[\[［【](?![\[［【])/.test(String(t).trim());   // かぎかっこ1つで始まる行（[[名前]] は別）
  const noBullet = t => String(t).trim().replace(/^(?:[-・●•]\s*|\*(?!\*)\s*)/, '');
  // 38.8：noBullet と normText を通した形を覚えておく（ページの行が多いと、同じ行を何度も作り直して遅かった）。字だけで決まるので、結果は同じ
  const nbMemo = new Map(), normNB = t => { const k = String(t); let v = nbMemo.get(k); if (v === undefined) { if (nbMemo.size > 30000) nbMemo.clear(); v = normText(noBullet(k)); nbMemo.set(k, v); } return v; };
  // 区切りの「ー」は「-」として読む（カタカナの伸ばす音は、そのまま。あとが等級のことばなら区切り）
  const dashN = s => String(s || '').replace(/([^ァ-ヴー\s])ー|ー(?=\s*(?:準|固有|ユニーク)?\s*(?:一般|希少|稀少|英雄|英傑|伝説|神話))/g, (m, a) => a ? a + '-' : '-');
  const brKeyOf = s => { const m = dashN(s).match(/^\s*[\[［【]\s*([^\]］】\-－–—:：\s/]{1,12})\s*(?:[-－–—:：]|[\]］】])/); return m ? m[1] : ''; };
  // 「[なし]→[装備-…]」：→ のいちばん右の項目の名前で読む
  const lastBrKeyOf = s => { const ps = String(s || '').replace(/\s*\{\{[^}]*\}\}\s*/g, '').split(/\s*[→⇒➡]\s*(?=[\[［【])/); return ps.length > 1 ? brKeyOf(ps[ps.length - 1]) : ''; };
  const isStatBr = (t, keys) => { const k0 = brKeyOf(t), k1 = lastBrKeyOf(t), ok = k => !!k && (STAT_KEYS.includes(k) || ST_INFO_KEYS.includes(k) || (keys || []).includes(k)); if (!ok(k0) && ok(k1)) return true; const k = k0; return !!k && (STAT_KEYS.includes(k) || ST_INFO_KEYS.includes(k) || (keys || []).includes(k)); };
  // 文の行から、ステータスの行を抜き出す。→ があれば右（新しい値）。特性の下の説明の行（[…。]）も一緒
  function pickStatBr(lines, keys) {
    const groups = [], rest = [], forms = []; let cur = null, open = null, pend = '', sect = null, form = '', baseForm = '';
    for (const raw of lines || []) {
      const t = String(raw).trim();
      if (!open && /^\{\{[^}]*から\s*\}\}$/.test(t)) { pend = t; continue; }
      if (open) { const mk = (t.match(/\{\{[^}]*から\s*\}\}/) || [''])[0]; if (mk && !open.mark) open.mark = mk; open.text += '\n' + t.replace(/\s*\{\{[^}]*\}\}\s*/g, ''); open.orig.push(t); if (/[\]］】]/.test(t)) open = null; continue; }
      if (!open && t && formOf(t)) {   // 姿の区切り：下の行は、その姿のもの。行のいちばん上に書いた区切りは、ふだんの姿の名前
        const nm = formOf(t), own = (t.match(/\{\{[^}]*から\s*\}\}/) || [''])[0]; cur = null; sect = null;
        if (!groups.length && !forms.length && !baseForm) { baseForm = nm; groups.push({ key: '姿', text: t.replace(/\s*\{\{[^}]*\}\}\s*/g, '').trim(), mark: '', orig: [t], extra: [], formBase: true }); continue; }
        if (nm === baseForm) { form = ''; continue; }
        form = nm; if (!forms.some(x => x.name === nm)) forms.push({ name: nm, text: t.replace(/\s*\{\{[^}]*\}\}\s*/g, '').trim(), own, pend: own ? '' : pend });
        continue;
      }
      if (!open && sect && t) {   // 区切りの下の行：かぎかっこの行（[自己洗脳] [心の目 - 伝説等級]）と、アイテムの細かい行
        const one = brOne(t), bag = BAG_KEYS.test(sect.key) || sect.key === '装備';
        if (one ? !isStatBr(t) : (bag && !/^(#{1,6}\s|[▸▶►])/.test(t))) {
          const named = one || /^\[\[[^\]]+\]\]/.test(noBullet(t));
          sect.body.push({ t, mk: named && !/\{\{[^}]*\}\}/.test(t) ? pend : '' }); if (one) sect.orig.push(t); continue;
        }
        if (!one) sect = null;
      }
      if (t && isStatBr(t, keys)) {
        const mk = (t.match(/\{\{[^}]*から\s*\}\}/) || [''])[0], body = t.replace(/\s*\{\{[^}]*\}\}\s*/g, '').trim(), parts = body.split(/\s*[→⇒➡]\s*(?=[\[［【])/), last = parts[parts.length - 1];
        const g = { key: brKeyOf(last) || brKeyOf(t), text: last, mark: mk || pend, orig: [t], extra: [] }; if (form) g.form = form;
        groups.push(g); cur = g; if (!/[\]］】]/.test(last)) open = g;
        sect = !open && !/[-－–—:：]/.test(last) && SECT_KEYS.test(g.key) ? g : null; if (sect) g.body = [];
        continue;
      }
      if (cur && /^[-*・●]?\s*(?:装備補正|装備効果)\s*[：:]/.test(t)) { cur.extra.push(t); cur.orig.push(t); continue; }   // 装備のすぐ下の「- 装備補正：筋力+1、…」
      if (cur && /^[\[［【]/.test(t) && !brKeyOf(t) && !/^[\[［【][^\]］】]{0,14}[-－–—:：]/.test(t)) { cur.extra.push(t); cur.orig.push(t); continue; }
      cur = null; sect = null; if (pend) { rest.push(pend); pend = ''; } rest.push(raw);
    }
    return { groups, rest, forms };
  }
  // ステータスの欄に入れる。同じ名前・同じ時点の行（前に自動で作った短い行など）は、置きかえる。入れた数を返す
  function addStatBr(entry, groups, ep) {
    if (!groups.length) return 0;
    let L = String(entry.basic || '').split('\n'), sec = statSec(L);
    if (!sec || !statRows(L, sec).length) {   // まだ無い：書いてあった順に、そのまま（[能力値] のような区切りの前は空ける）
      if (!sec) { const b = String(entry.basic || '').replace(/\s*$/, ''); L = (b ? b + '\n\n' : '').concat('## ▸ ステータス').split('\n'); sec = statSec(L); }
      const out = []; groups.forEach((g, i) => { if (i && (!/[-－–—:：]/.test(g.text) || /^(総評|評価)$/.test(g.key))) out.push(''); out.push(g.text + (g.mark && !g.body ? ' ' + g.mark : ''), ...g.extra, ...(g.body || []).map(b => b.t + (b.mk ? ' ' + b.mk : ''))); });
      let ins = sec.e; while (ins > sec.h + 1 && !L[ins - 1].trim()) ins--; L.splice(ins, 0, ...out);
      entry.basic = L.join('\n').replace(/\n*$/, '\n'); return groups.length;
    }
    let n = 0;
    for (const g of groups) {
      if (g.formBase) continue;   // ふだんの姿の名前（[姿 - 人間]）は、もう欄があるなら足さない
      if (g.body) { if (mergeSect(L, g, g.mark ? (markEp(g.mark) || ep) : ep)) n++; continue; }   // [所持品] [特性] のまとまり
      if (!/[-－–—:：]/.test(g.text)) continue;   // [能力値] のような区切りの行は、もうある
      sec = statSec(L); const rows = statRows(L, sec), gep = g.mark ? (markEp(g.mark) || ep) : ep, acc = ACC_KEYS.test(g.key);
      const plain = s => normText(String(s).replace(/\s*\{\{[^}]*\}\}/g, ''));
      // 30.9：前に履歴の行から足した行（同じ時点の、履歴のいちばん右の値）は、欄の値とくらべない・消さない。欄の値は、その行の上に入れる
      const hg = g.hist ? null : groups.find(x => x.hist && x.key === g.key), isH = r => !!hg && r.key === g.key && (r.ep || 0) === gep && plain(L[r.i]).indexOf(plain(hg.text)) >= 0;
      const mine = rows.filter(r => r.key === g.key && (!gep || !r.ep || r.ep <= gep) && !isH(r)).sort((a, b) => (a.ep || 0) - (b.ep || 0)), last = mine[mine.length - 1];
      if (acc ? rows.some(r => r.key === g.key && plain(L[r.i]).indexOf(plain(g.text.split('\n')[0])) >= 0) : (last && plain(L[last.i]).indexOf(plain(g.text.split('\n')[0])) >= 0)) continue;   // いまの値と同じ（同じ行がもうある）
      if (!acc && gep > 0 && rows.some(r => r.key === g.key && (r.ep || 0) === gep && plain(L[r.i]).indexOf(plain(g.text.split('\n')[0])) >= 0)) continue;   // 30.9：同じ時点に、同じ行がもうある
      // 同じ名前・同じ時点の行は、置きかえる（履歴の行から足す値は、欄の行を消さない）
      const del = acc || g.hist ? [] : [...new Set(rows.filter(r => r.key === g.key && gep > 0 && (r.ep || 0) === gep && !isH(r)).map(r => r.i))].sort((a, b) => b - a);   // 称号・職業効果は増えていくので、置きかえない
      for (const i of del) { const j = statItemEnd(L, i, sec.e); L.splice(i, j - i + 1); sec = statSec(L); }
      const mark = g.mark || (gep > 0 && (acc ? rows.length > 0 : rows.some(r => r.key === g.key)) ? markOf(gep) : '');
      const lines = (g.text + (mark ? ' ' + mark : '')).split('\n').concat(g.extra);
      const hrow = hg ? statRows(L, sec).find(isH) : null;
      L.splice(hrow ? hrow.i : statInsAt(L, sec, g.key), 0, ...lines); n++;
    }
    if (n) entry.basic = L.join('\n').replace(/\n*$/, '\n');
    return n;
  }
  // ステータスの行を、姿ごとに入れる（ふだんの姿 → 区切りの前。「[姿 - 神]」の行 → その区切りの下。区切りが無ければ、欄の終わりに作る）
  function addStatAll(entry, pk, ep, isNew) {
    let n = addStatBr(entry, pk.groups.filter(g => !g.form), ep);
    for (const fm of pk.forms || []) {
      const gs = pk.groups.filter(g => g.form === fm.name);
      let L = String(entry.basic || '').replace(/\n+$/, '').split('\n'), all = statSecAll(L);
      if (!all) { const b = L.join('\n').trim(); L = (b ? L.join('\n') + '\n\n' : '').concat('## ▸ ステータス').split('\n'); all = statSecAll(L); }
      if (!formDivs(L, all.h, all.e).some(d => d.name === fm.name)) {
        const mark = fm.own || (isNew ? '' : fm.pend || (ep > 0 ? markOf(ep) : ''));
        let ins = all.e; while (ins > all.h + 1 && !L[ins - 1].trim()) ins--;
        L.splice(ins, 0, '', fm.text + (mark ? ' ' + mark : '')); n++;
      }
      entry.basic = L.join('\n') + '\n';
      stForm = fm.name; try { n += addStatBr(entry, gs, ep); } finally { stForm = null; }
    }
    return n;
  }
  // 本文の「## ▸ 職業変遷」「## ▸ 職業効果・習得知識」「## ▸ 職業による能力値補正」：見出しごと本文へ。同じ見出しがもうあれば、足りない行だけ足す（「### 職業の名前」ごとに）
  function mergeJobSec(entry, title, lines) {
    const L = String(entry.basic || '').replace(/\s+$/, '').split('\n'), key = tHeadKey(title);
    const isH = l => /^\s{0,3}#{1,6}\s/.test(l), lvOf = l => (String(l).match(/^\s{0,3}(#{1,6})/) || [, ''])[1].length;
    const lineKey = l => noBullet(String(l).replace(/\s*\{\{[^}]*から\s*\}\}/g, '')).replace(/\[\[|\]\]/g, '').replace(/\s+/g, '');
    const groups = []; let g = { head: '', lines: [] }; groups.push(g);
    for (const l of lines) { if (isH(l)) { g = { head: String(l).trim(), lines: [] }; groups.push(g); } else g.lines.push(String(l).trim()); }
    const h = L.findIndex(l => isH(l) && lvOf(l) <= 2 && tHeadKey(l) === key);
    if (h < 0) {   // まだ無い見出し：本文の終わりに、書いてあったとおり
      const out = ['## ▸ ' + title, '']; for (const x of groups) { if (x.head) { if (out[out.length - 1] !== '') out.push(''); out.push(x.head); } out.push(...x.lines); }
      const b = L.join('\n').trim() ? L.join('\n') + '\n\n' : '';
      entry.basic = b + out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '') + '\n'; return 1;
    }
    const lv = lvOf(L[h]); let e = h + 1; while (e < L.length && !(isH(L[e]) && lvOf(L[e]) <= lv)) e++;
    let n = 0;
    for (const x of groups) {
      let s0 = h, s1;
      if (x.head) {
        s0 = -1; for (let i = h + 1; i < e; i++) if (isH(L[i]) && tHeadKey(L[i]) === tHeadKey(x.head)) { s0 = i; break; }
        if (s0 < 0) { let at = e; while (at > h + 1 && !L[at - 1].trim()) at--; const add = ['', x.head].concat(x.lines); L.splice(at, 0, ...add); e += add.length; n++; continue; }   // 新しい職業：見出しごと
      }
      s1 = s0 + 1; while (s1 < e && !isH(L[s1])) s1++;
      const have = new Set(L.slice(s0 + 1, s1).map(lineKey).filter(Boolean)); let at = s1; while (at > s0 + 1 && !L[at - 1].trim()) at--;
      // 時点の印だけの行（{{4巻CHAPTER3から}}）：その下の行を足すときに、印も一緒に入れる（印のない行が、前の時点の続きにならないように）
      let mkL = '', mkPut = false;
      for (const l of x.lines) {
        if (/^\{\{[^}]*から\s*\}\}$/.test(String(l).trim())) { mkL = String(l).trim(); mkPut = false; continue; }
        const k = lineKey(l); if (!k || have.has(k)) continue;
        if (mkL && !mkPut && !/\{\{[^}]*から\s*\}\}/.test(l)) { if (at > s0 + 1 && L[at - 1].trim()) { L.splice(at, 0, ''); at++; e++; } L.splice(at, 0, mkL); at++; e++; mkPut = true; }
        L.splice(at, 0, l); at++; e++; have.add(k); n++;
      }
    }
    if (n) entry.basic = L.join('\n').replace(/\s+$/, '') + '\n';
    return n;
  }
  // 区切りのまとまり（[所持品] の下のアイテム・[特性] の下の名前）を、ステータスの欄へ。同じ名前のものがもうあれば、足りない行だけ足す
  function mergeSect(L, g, gep) {
    const body = g.body || []; if (!body.length) return 0;
    const sec = statSec(L), sameKey = k => k === g.key || (BAG_KEYS.test(k) && BAG_KEYS.test(g.key));
    const noFrom = l => String(l).replace(/\s*\{\{[^}]*から\s*\}\}/g, '').trim(), hasMk = l => /\{\{[^}]*\}\}/.test(l), isEnd = l => /\{\{[^}]*話?\s*で[^}]*\}\}/.test(l);
    const headKey = l => { const m = stripMarks(l).match(/^[\[［【]\s*([^\]］】\-－–—:：\s]{1,12})\s*[\]］】]$/); return m ? m[1] : ''; };
    // まとまりの名前：[[名前]]… / [名前 - 等級] / [名前]。説明の行（[…。]）は、上のまとまりの続き
    const unitKey = l => { const x = noBullet(stripMarks(l)), m = x.match(/^\[\[([^\]]+)\]\]/); if (m) return normText(m[1]); if (!brOne(x) || /[。、]/.test(x)) return ''; const b = dashN(x).match(/^[\[［【]\s*([^\]］】\-－–—:：]{1,24}?)\s*(?:[-－–—:：]|[\]］】])/); return b ? normText(b[1]) : ''; };
    const subHead = l => { const m = noBullet(stripMarks(l)).match(/^\*\*\s*(.+?)\s*\*\*\s*[:：]?$/); return m ? normText(m[1]) : ''; };
    const lineKey = l => noBullet(noFrom(l)).replace(/\s+/g, '');
    const units = []; for (const b of body) { const k = unitKey(b.t); if (k || !units.length) units.push({ k, lines: [b] }); else units[units.length - 1].lines.push(b); }
    const first = b => b.t + (hasMk(b.t) ? '' : b.mk ? ' ' + b.mk : gep > 0 ? ' ' + markOf(gep) : ''), later = b => b.t + (hasMk(b.t) || subHead(b.t) || !(gep > 0) ? '' : ' ' + markOf(gep));
    let h = -1; for (let i = sec.h + 1; i < sec.e; i++) { const k = headKey(L[i]); if (k && sameKey(k)) { h = i; break; } }
    if (h < 0) {   // 区切りがまだ無い：欄の終わりに、書いてあった順で
      let ins = sec.e; while (ins > sec.h + 1 && !L[ins - 1].trim()) ins--;
      const out = ['', g.text]; for (const u of units) u.lines.forEach((b, i) => out.push(i === 0 && u.k ? first(b) : b.t));
      L.splice(ins, 0, ...out); return 1;
    }
    // 区切りの終わり：次のステータスの行（[知力 - 29] [特性] …）か、時点だけの行の前まで
    let e = h + 1; while (e < sec.e && !(brOne(L[e]) && isStatBr(L[e])) && !/^\{\{[^}]*から\s*\}\}$/.test(L[e].trim())) e++;
    while (e > h + 1 && !L[e - 1].trim()) e--;
    let n = 0; const put = (at, line) => { L.splice(at, 0, line); e++; n++; };
    for (const u of units) {
      const starts = []; if (u.k) for (let i = h + 1; i < e; i++) if (unitKey(L[i]) === u.k) starts.push(i);
      if (!starts.length) {   // 新しいもの：まとまりごと、区切りの終わりに
        const have = new Set(L.slice(h + 1, e).map(lineKey));
        u.lines.forEach((b, i) => { if (u.k || !have.has(lineKey(b.t))) put(e, i === 0 && u.k ? first(b) : b.t); });
        continue;
      }
      const endOf = i => { let j = i + 1; while (j < e && !unitKey(L[j])) j++; while (j > i + 1 && !L[j - 1].trim()) j--; return j; };
      const have = new Set(starts.flatMap(i => L.slice(i, endOf(i))).map(lineKey));
      let us = starts[starts.length - 1], ue = endOf(us), curSub = '', curSubRaw = '';
      const ins = (at, line, k) => { put(at, line); ue++; have.add(k); };
      u.lines.forEach((b, i) => {
        const k = lineKey(b.t);
        if (i === 0) {   // 名前の行：等級が変わった（[心の目 - 伝説等級]）・なくなった（{{…で 喪失}}）ときだけ、下に足す
          const plainName = /^\[\[/.test(noBullet(b.t)) && !isEnd(b.t);
          if (!plainName && !have.has(k)) ins(ue, first(b), k);
          return;
        }
        const sh = subHead(b.t); if (sh) { curSub = sh; curSubRaw = b.t; return; }
        if (have.has(k)) return;
        let from = us;   // 細かい行は、はじめの「**…**」の前。「**効果**」の下の行は、同じ見出しの下
        if (curSub) {
          from = -1; for (let j = us + 1; j < ue; j++) if (subHead(L[j]) === curSub) from = j;
          if (from < 0) { from = ue; ins(ue, curSubRaw, lineKey(curSubRaw)); n--; }
        }
        let at = from + 1; while (at < ue && !subHead(L[at])) at++; while (at > from + 1 && !L[at - 1].trim()) at--;
        ins(at, later(b), k);
      });
    }
    return n;
  }
  // ===== 人物の表（1列目が「人物」など）：追記でなく本文へ。同じ見出しの表があれば、人の名前で行を合わせる =====
  const TBL_WHO = /^(人物|名前|相手|キャラ|キャラクター|対象|人)$/, TBL_TIME = /^(話|話数|時期|時点|いつ)$/;
  const tCells = l => String(l).trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
  const tSep = l => tCells(l).every(c => /^:?-{2,}:?$/.test(c));
  const tKey = c => stripMarks(String(c || '').replace(/\[\[([^\]]+)\]\]/g, '$1')).replace(/[（(].*$/, '').replace(/\s+/g, '');
  const tHeadKey = s => stripMarks(String(s || '').replace(/^\s*#{1,6}\s*/, '').replace(/^[▸▶►]\s*/, '')).replace(/\s+/g, '');
  const tLine = r => '| ' + r.join(' | ') + ' |';
  // 行から表を抜き出す。すぐ上の見出しの行（「## ▸ 〜」「▸ 〜」）も、表の見出しとして一緒に
  function pickPersonTables(lines) {
    const L = (lines || []).map(String), tables = [], rest = []; let i = 0;
    while (i < L.length) {
      const t = L[i].trim();
      if (/^\|/.test(t) && !tSep(t) && TBL_WHO.test(stripMarks(tCells(t)[0]))) {
        let head = ''; const prev = rest.length ? String(rest[rest.length - 1]).trim() : '';
        if (/^#{1,6}\s+\S/.test(prev) || /^[▸▶►]\s*\S/.test(prev)) { head = prev.replace(/^#{1,6}\s*/, '').replace(/^[▸▶►]\s*/, '').trim(); rest.pop(); }
        const header = tCells(t), rows = []; i++;
        while (i < L.length && /^\|/.test(L[i].trim())) { if (!tSep(L[i])) rows.push(tCells(L[i])); i++; }
        tables.push({ head, header, rows }); continue;
      }
      rest.push(L[i]); i++;
    }
    return { tables, rest };
  }
  // 本文に表を入れる。同じ見出しがあれば、その下の表に行を合わせる（同じ人は新しい欄で書きかえ、ない人は足す。ない列は右に足す）
  // 時期の列も {{…から}} もない新しい行には、取り込む時点の印。変えた・足した行の数を返す
  function addPersonTable(entry, tb, ep) {
    let L = String(entry.basic || '').replace(/\s*$/, '').split('\n'); if (L.length === 1 && !L[0]) L = [];
    const title = tb.head || '関係する人物', hk = tHeadKey(title);
    const mk = (r, header) => { const tc = header.findIndex(h => TBL_TIME.test(stripMarks(h))); if (!(ep > 0) || r.some(c => /\{\{[^}]*から\s*\}\}/.test(c)) || (tc > 0 && String(r[tc] || '').trim())) return r; const x = r.slice(); x[x.length - 1] = (x[x.length - 1] ? x[x.length - 1] + ' ' : '') + markOf(ep); return x; };
    const hi = L.findIndex(l => /^\s{0,3}#{1,6}\s/.test(l) && tHeadKey(l) === hk);
    let ts = -1, e = L.length;
    if (hi >= 0) { e = hi + 1; while (e < L.length && !/^\s{0,3}#{1,6}\s/.test(L[e])) e++; for (let k = hi + 1; k < e; k++) if (/^\s*\|/.test(L[k])) { ts = k; break; } }
    if (ts < 0) {
      const tbl = [tLine(tb.header), tLine(tb.header.map(() => '---'))].concat(tb.rows.map(r => tLine(mk(r, tb.header))));
      if (hi >= 0) { let at = e; while (at > hi + 1 && !L[at - 1].trim()) at--; L.splice(at, 0, '', ...tbl); }
      else L = L.concat(L.length ? [''] : [], ['## ▸ ' + title, ''], tbl);
      entry.basic = L.join('\n') + '\n'; return tb.rows.length;
    }
    let te = ts; while (te < e && /^\s*\|/.test(L[te])) te++;
    const header = tCells(L[ts]), body = L.slice(ts + 1, te).filter(l => !tSep(l)).map(tCells);
    const colOf = tb.header.map(h => { let ci = header.findIndex(x => stripMarks(x) === stripMarks(h)); if (ci < 0) { header.push(h); body.forEach(r => r.push('')); ci = header.length - 1; } return ci; });
    let n = 0;
    for (const r0 of tb.rows) {
      const r = new Array(header.length).fill(''); r0.forEach((c, j) => { if (colOf[j] != null) r[colOf[j]] = c; });
      const at = body.findIndex(b => tKey(b[0]) === tKey(r[0]));
      if (at >= 0) { const b = body[at], nb = b.map((c, ci) => ci && r[ci] ? r[ci] : c); if (nb.join('|') !== b.join('|')) { body[at] = nb; n++; } }
      else { body.push(mk(r, header)); n++; }
    }
    if (!n) return 0;
    body.forEach(b => { while (b.length < header.length) b.push(''); });
    L.splice(ts, te - ts, tLine(header), tLine(header.map(() => '---')), ...body.map(tLine));
    entry.basic = L.join('\n') + '\n'; return n;
  }
  // 人物の中の見出しの行：「## ▸ ステータス」「## ▸ 能力値」は外す（下の行はステータスとして読む）。ほかは「▸ 家族構成」のような文の行に
  function itemLines(lines) {
    return (lines || []).map(String).filter(l => !/^#{1,6}\s*[▸▶►]\s*(ステータス|ステ|能力値)\s*$/.test(l.trim())).map(l => l.replace(/^#{1,6}\s*(?=[▸▶►])/, ''));
  }
  // 「ステータス」の見出し（「## ▸ ステータス {{…から}}」「## ▸ ステータス画面」「## ▸ 現在のステータス」「**ステータス**」も）。1＝見出し、2＝小見出し、0＝ちがう
  const STAT_HEAD = /^(現在の|最新の|今の|現時点の)?(ステータス|ステ|能力値)(画面|ウィンドウ|ウインドウ|欄|一覧|情報)?([（(][^（()）]*[）)])?$/;
  const subHeadOf = t => t.length > 4 && t.startsWith('**') && t.endsWith('**') && t.indexOf('**', 2) === t.length - 2 ? t.slice(2, -2) : null;
  const statHeadOf = l => {
    const t = String(l).trim(), m = t.match(/^#{1,6}\s*(.*)$/), sub = m ? null : subHeadOf(t), x = m ? m[1] : sub;
    if (x === null || x === undefined) return 0;
    return STAT_HEAD.test(stripMarks(x.replace(/^[▸▶►]\s*/, '')).replace(/\s+/g, '')) ? (m ? 1 : 2) : 0;
  };
  const KV_LINE = /^([^\s：:\[\]［］【】（()）。、|#*>]{1,12})\s*[：:]\s*([^。]{1,40})$/;
  const KV_NUM = /^([^\s：:0-9０-９\[\]［］【】（()）。、|#*>]{1,12})\s+([0-9０-９][^。\s]{0,20})$/;
  const KV_KEYNUM = new RegExp('^(' + STAT_KEYS.slice().sort((a, b) => b.length - a.length).map(escRe).join('|') + ')\\s*([0-9０-９][^。\\s]{0,20})$');
  // 30.9：「- 性向の履歴：A → ??（…）→ B（…）。…」：ステータスの下の、項目の移り変わりの行。いちばん右がいまの値（かっこの中の説明と、「。」より後ろの文は値に入れない）
  const HIST_LINE = /^([^\s：:\[\]［］【】（()）。、|#*>→⇒➡]{1,12}?)の?(?:履歴|変遷|推移)\s*[：:]\s*(.+)$/;
  const HIST_SKIP = /^(名前|総評|評価|職業|クラス|ジョブ|所属|姿|形態|フォーム|能力値|ステータス)$/;
  function histOf(body) {
    const m = String(body || '').match(HIST_LINE); if (!m) return null;
    let v = m[2]; for (let i = 0; i < 3; i++) v = v.replace(/[（(][^（()）]*[）)]/g, '');
    const steps = v.split('。')[0].split(/\s*(?:[→⇒➡]|->)\s*/).map(x => x.trim()).filter(Boolean), last = steps[steps.length - 1] || '';
    if (steps.length < 2 || last.length > 24 || /[\[\]［］【】{}、]/.test(last)) return null;
    return { key: m[1], last };
  }
  // 30.9：履歴の行のいちばん右の値を、ステータスの行として足す（その項目がステータスの欄にあるときだけ。欄の行は消さずに、すぐ下へ）
  function histGroups(entry, pk, hist) {
    if (!hist || !hist.length) return;
    const have = new Set(statKeysOf(entry));
    for (const x of hist) {
      if (HIST_SKIP.test(x.key) || STAT_KEYS.includes(x.key) || ACC_KEYS.test(x.key) || SECT_KEYS.test(x.key)) continue;
      let at = -1; pk.groups.forEach((g, i) => { if (g.key === x.key && !g.form && !g.body && !g.hist) at = i; });
      if (at < 0 && !have.has(x.key)) continue;
      const base = at >= 0 ? pk.groups[at] : null, m = base ? String(base.text).split('\n')[0].match(/^(\s*[\[［【]\s*[^\]］】\-－–—:：\s]{1,12}\s*[-－–—:：]\s*)/) : null;
      if (base && !m) continue;
      const open = m ? m[1] : '[' + x.key + '-', close = { '[': ']', '［': '］', '【': '】' }[open.trim()[0]] || ']', text = open + x.last + close;
      if (base && normText(base.text) === normText(text)) continue;   // 欄の値と同じ
      const g = { key: x.key, text, mark: x.mark || (base ? base.mark : ''), orig: [], extra: [], hist: true };
      if (at >= 0) pk.groups.splice(at + 1, 0, g); else pk.groups.push(g);
    }
  }
  // 「ステータス」の見出しの下（次の見出しまで）を分ける。見出しの行は外す（見出しに付いた印は、下の行の印になる）
  //   → { lines：残り（かぎかっこの行と文は、そのまま）, keys：かぎかっこの行の名前（知らない名前でも、ステータスの行として読む）, kv：「名前：値」の行（ステータスの欄へ。文の側には入れない） }
  function pickStatSec(lines) {
    const out = [], keys = [], kv = [], hist = []; let grp = '', inSec = 0, pend = '', held = null, sect = false, bag = false;
    const put = raw => { if (held !== null) { out.push(held); held = null; } out.push(raw); };
    for (const raw of lines || []) {
      const t = String(raw).trim(), hd = statHeadOf(t);
      if (hd) { inSec = hd; held = null; grp = ''; sect = bag = false; pend = (t.match(/\{\{[^}]*から\s*\}\}/) || [''])[0]; if (pend) held = pend; continue; }
      if (/^#{1,6}\s/.test(t) || (inSec === 2 && subHeadOf(t) !== null)) { inSec = 0; held = null; pend = ''; sect = bag = false; out.push(raw); continue; }
      if (!inSec) { out.push(raw); continue; }
      if (!t) { put(raw); continue; }
      if (subHeadOf(t) !== null) { grp = t; bag = sect = false; pend = marksIn(t); }
      if (/^\{\{[^}]*から\s*\}\}$/.test(t)) { pend = t; held = raw; continue; }
      if (brOne(t)) {
        const sep = /^\s*[\[［【][^\]］】]{1,14}[-－–—:：]/.test(dashN(t)), k = brKeyOf(t);
        if (!sep && k && SECT_KEYS.test(k)) { sect = true; bag = BAG_KEYS.test(k) || k === '装備'; }   // [所持品] [特性] のような区切り：下は、まとまりの中身
        else if (isStatBr(t)) { sect = false; bag = false; }
        else if (!sect && sep && k && !keys.includes(k)) keys.push(k);
        put(raw); continue;
      }
      if (bag) { put(raw); continue; }   // アイテムの細かい行（- 等級：英雄等級）は、そのまま
      sect = false;
      const own = (t.match(/\{\{[^}]*から\s*\}\}/) || [''])[0], body = noBullet(stripMarks(t));
      const hl = /^[▸▶►|]/.test(body) || subHeadOf(body) !== null ? null : histOf(body);   // 30.9：「〜の履歴：A → B」は文のまま残して、いちばん右の値だけ覚える
      if (hl) { hist.push({ key: hl.key, last: hl.last, mark: own || pend }); put(raw); continue; }
      const m = /^[▸▶►|]/.test(body) || subHeadOf(body) !== null ? null : (body.match(KV_LINE) || body.match(KV_NUM) || body.match(KV_KEYNUM));
      if (m && m[2].trim()) { kv.push({ key: m[1].trim(), val: m[2].trim(), mark: own || pend, grp }); continue; }
      put(raw);
    }
    return { lines: out, keys, kv, hist };
  }
  // 34.26：「### 耐性」の下の「火：10」：筋力などの決まった能力値と、もう欄にある名前は今までどおり。ほかは、ステータスの中の同じ小見出しへ
  function addStatSubs(entry, kv, ep, isNew, skipKeys) {
    const isH2 = l => /^\s{0,3}#{1,2}\s/.test(l), st = l => isH2(l) && statHeadOf(String(l).trim()) === 1, rest = [], have = new Set(statKeysOf(entry)), L0 = String(entry.basic || '').split('\n'), h0 = L0.findIndex(st), todo = [];
    const inSub = x => { if (h0 < 0) return false; let on = false; for (let i = h0 + 1; i < L0.length && !isH2(L0[i]); i++) { if (/^\s{0,3}#{3,6}\s/.test(L0[i])) on = subKey(L0[i].replace(/^\s*#{1,6}\s*/, '')) === subKey(x.grp); else if (on && normNB(L0[i]).startsWith(normText(x.key) + '：')) return true; } return false; };
    for (const x of kv) {
      if (skipKeys && skipKeys.has(x.key)) continue;
      if (!x.grp || STAT_KEYS.includes(x.key) || (have.has(x.key) && !inSub(x))) { rest.push(Object.assign({}, x, { grp: '' })); continue; }
      todo.push(x);
    }
    const put = () => { let n = 0; for (const x of todo) {
      const t = String(entry.basic || ''); if (!t.split('\n').some(st)) entry.basic = t.replace(/\s*$/, '') + (t.trim() ? '\n\n' : '') + '## ▸ ステータス\n';
      const head = bkKey(tHeadKey(String(entry.basic).split('\n').find(st))); n += addBodySec(entry, { head, mark: '', parts: [{ sub: '**' + stripMarks(subHeadOf(x.grp)) + '**', kind: 'sub', lines: ['- ' + x.key + '：' + x.val + (x.mark && !isNew ? ' ' + x.mark : '')] }] }, isNew ? 0 : ep, []).n;
    } return n; };
    return { rest, put };
  }
  // 「名前：値」の行を、ステータスの欄へ（時点ごとに）。入れた数を返す
  function addStatKv(entry, kv, ep, isNew, skipKeys) {
    if (kv && kv.some(x => x.grp)) { const r = addStatSubs(entry, kv, ep, isNew, skipKeys), n = addStatKv(entry, r.rest, ep, isNew, skipKeys); return n + r.put(); }
    const by = new Map();
    for (const x of kv || []) { if (skipKeys && skipKeys.has(x.key)) continue; const p = isNew ? 0 : (markEp(x.mark) || ep); if (!by.has(p)) by.set(p, []); const a = by.get(p), old = a.find(y => y.key === x.key); if (old) old.val = x.val; else a.push({ key: x.key, val: x.val }); }
    let n = 0; for (const p of [...by.keys()].sort((a, b) => a - b)) n += addStats(entry, by.get(p), p);
    return n;
  }
  // 作品名の項目に、前の取り込みで入ってしまった行：この取り込みで各ページへ入れたのと同じ行を消す。空になった見出しも消す
  //   keep：さわらない見出し（図・伏線・進み具合と、この取り込みが作品名の項目に入れる見出し）。見出しの前の文も、さわらない
  function dropTitleStray(entry, items, keep) {
    const key = l => normNB(String(l));
    const kill = new Set(), add = l => { const t = String(l).trim(); if (/^#{1,6}\s/.test(t) || subHeadOf(t) !== null) return; const k = key(t); if (k.length >= 3) kill.add(k); };
    for (const it of items || []) { (it.lines || []).forEach(add); for (const js of it.jobSecs || []) (js.lines || []).forEach(add); for (const n of it.notes || []) (n.lines || []).forEach(add); }
    if (!kill.size) return 0;
    const L = String(entry.basic || '').split('\n'), out = []; let n = 0, i = 0;
    while (i < L.length && !/^\s{0,3}#{1,2}\s/.test(L[i])) out.push(L[i++]);   // 見出しの前の文
    while (i < L.length) {
      const head = L[i]; let j = i + 1; while (j < L.length && !/^\s{0,3}#{1,2}\s/.test(L[j])) j++;
      const body = L.slice(i + 1, j), title = stripMarks(head.replace(/^\s*#{1,6}\s*/, '').replace(/^([▸▶►]\s*)+/, '')).trim();
      i = j;
      if (keep && keep.has(title)) { out.push(head, ...body); continue; }
      const left = body.filter(l => !(l.trim() && kill.has(key(l))));
      if (left.length === body.length) { out.push(head, ...body); continue; }
      n += body.length - left.length;
      // 中身が残っていなければ、見出しごと消す（時点の印だけの行・小見出し・空の行は、中身に数えない）
      const has = left.some(l => { const t = noBullet(l.trim()); return t && !/^(\{\{[^}]*\}\}\s*)+$/.test(t) && subHeadOf(t) === null && !/^#{3,6}\s/.test(t); });
      if (has) { out.push(head, ...left.filter((l, k, a) => !(/^(- )?(\{\{[^}]*\}\}\s*)+$/.test(l.trim()) && (k === a.length - 1 || !a[k + 1].trim() || /^(- )?(\{\{[^}]*\}\}\s*)+$/.test(a[k + 1].trim()))))); continue; }
      while (out.length && !out[out.length - 1].trim()) out.pop();
      if (out.length) out.push('');
    }
    if (!n) return 0;
    entry.basic = out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/\s*$/, '') + '\n'; if (!entry.basic.trim()) entry.basic = '';
    return n;
  }
  // 文で書いた能力値の行か（「能力値：筋力10、敏捷11…」）
  const isStatProse = x => /^[-*・●]?\s*(能力値|ステータス)\s*[：:]/.test(String(x).trim()) || statsIn(String(x)).length >= 3;
  // 「## ▸ 能力」の、その時点の能力値の文の行を消す（かぎかっこのステータスの行が入ったので、いらない）
  function dropAbilStats(entry, ep) {
    const L = String(entry.basic || '').split('\n'), h = L.findIndex(l => /^#{1,4}\s*[▸▶►]?\s*能力\s*$/.test(l.trim())); if (h < 0) return 0;
    let e = h + 1; while (e < L.length && !isHead(L[e])) e++;
    const keep = []; let cur = 0, n = 0;
    for (let i = h + 1; i < e; i++) {
      const l = L[i], mk = l.trim().match(/^\{\{[^}]*から\s*\}\}$/);
      if (mk) { cur = markEp(l.trim()); keep.push(l); continue; }
      if (ep > 0 && cur === ep && isStatProse(stripMarks(l))) { n++; continue; }
      keep.push(l);
    }
    if (!n) return 0;
    const out = keep.filter((l, i) => !(/^\{\{[^}]*から\s*\}\}$/.test(l.trim()) && (i + 1 >= keep.length || /^\{\{[^}]*から\s*\}\}$/.test(keep[i + 1].trim()) || !keep[i + 1].trim())));
    if (!out.some(l => l.trim())) { let a = h; while (a > 0 && !L[a - 1].trim()) a--; L.splice(a, e - a, ...(e < L.length ? [''] : [])); }
    else L.splice(h + 1, e - h - 1, ...out);
    entry.basic = L.join('\n'); return n;
  }
  // 前に追記へ入ってしまった、ステータスの行を外す
  function dropNoteLines(entry, groups) {
    const kill = new Set(groups.flatMap(g => g.orig).map(normText).filter(Boolean)); if (!kill.size || !Array.isArray(entry.notes)) return 0;
    let n = 0;
    entry.notes = entry.notes.map(x => { const ls = String(x.text || '').split('\n'), keep = ls.filter(l => !kill.has(normText(l))); n += ls.length - keep.length; return keep.length === ls.length ? x : Object.assign({}, x, { text: keep.join('\n') }); }).filter(x => String(x.text || '').trim());
    return n;
  }
  function statKeysOf(entry) { const L = String(entry.basic || '').split('\n'), sec = statSec(L); return sec ? [...new Set(statRows(L, sec).map(r => r.key))] : []; }
  // 追記を足す：同じ時点の追記があれば、まだ無い行だけ足す。無ければ、新しい追記にする。足した行の数を返す
  // from：まとめて書いた追記の、はじめの話（「41〜51話」の41）。one：「1巻」「1章」のような、1つの時点
  function addNote(entry, lines, ep, newId, from, one) {
    const add = lines.map(x => String(x).trim()).filter(Boolean); if (!add.length) return 0;
    entry.notes = Array.isArray(entry.notes) ? entry.notes : [];
    const isH = x => /^[▸▶►]/.test(x), isSub = x => x.length > 4 && x.startsWith('**') && x.endsWith('**') && x.indexOf('**', 2) === x.length - 2;
    // 見出しは、重なりを見るときに数えない（ほかの時点の追記に同じ見出しがあっても、この追記の見出しは要る）
    const haveL = entry.notes.flatMap(n => String(n.text || '').split('\n').map(l => ({ l: l.trim(), ep: Number(n.ep) || 0 }))).filter(x => !isH(x.l) && !isSub(x.l)), have = new Set(haveL.map(x => normText(x.l)).filter(Boolean));
    const newly = x => { const k = normText(x), same = haveL.filter(y => normText(y.l) === k), f = epAt(x, 'から'); return again(x, same.map(y => y.l)) || (f > 0 && isQ(x) && same.every(y => Math.max(y.ep, epAt(y.l, 'から')) < f)); };   // 34.29
    // 見出しごとに分ける：{ h: '▸ 能力', parts: [{ sub: '**小見出し**', lines }] }
    const secs = []; let cur = { h: '', parts: [{ sub: '', lines: [] }] }; secs.push(cur);
    for (const x of add) {
      if (isH(x)) { cur = { h: x, parts: [{ sub: '', lines: [] }] }; secs.push(cur); continue; }
      if (isSub(x)) { cur.parts.push({ sub: x, lines: [] }); continue; }
      cur.parts[cur.parts.length - 1].lines.push(x);
    }
    // まだ無い行だけ残す。時点の印だけの行は、新しい行のある所だけ残す
    let count = 0;
    for (const sc of secs) for (const p of sc.parts) { const body = keepLab(p.lines, x => !normText(x) || !have.has(normText(x)) || newly(x)), c = body.filter(x => normText(x)).length; p.lines = c ? body : []; count += c; }
    from = Number(from) || 0; ep = Number(ep) || 0; if (!ep || from >= ep) from = 0;
    // 前に終わりの話だけで入れた同じ追記があれば、範囲の見出しに直す
    let up = 0; if (from && !entry.notes.some(n => Number(n.ep) === ep && Number(n.from) === from)) { const W = new Set(add.filter(x => !isH(x) && !isSub(x)).map(normText).filter(Boolean)), o = entry.notes.find(n => Number(n.ep) === ep && !n.from && (one || String(n.text || '').split('\n').some(l => W.has(normText(l))))); if (o) { o.from = from; up = 1; } }
    if (!count) return up;
    const live = secs.map(sc => ({ h: sc.h, parts: sc.parts.filter(p => p.lines.length) })).filter(sc => sc.parts.length);
    const flat = sc => sc.parts.flatMap(p => (p.sub ? [p.sub] : []).concat(p.lines));
    const same = entry.notes.find(n => (Number(n.ep) || 0) === ep && (Number(n.from) || 0) === from);
    if (same) {
      const L = String(same.text || '').replace(/\s*$/, '').split('\n');
      for (const sc of live) {
        if (!sc.h) { let f = L.findIndex(l => isH(l.trim())); if (f < 0) f = L.length; L.splice(f, 0, ...flat(sc)); continue; }   // 見出しのない行は、はじめの見出しの前へ
        const hi = L.findIndex(l => isH(l.trim()) && normText(l) === normText(sc.h));
        if (hi < 0) {
          const R = sc.parts.filter(p => { const o = p.sub ? L.findIndex(l => isH(l.trim()) && tHeadKey(l) === tHeadKey(subHeadOf(p.sub) || p.sub)) : -1; if (o < 0) return true; let e = o + 1; while (e < L.length && !isH(L[e].trim())) e++; L.splice(e, 0, ...p.lines); return false; });
          if (R.length) L.push(sc.h, ...flat({ parts: R })); continue;
        }
        for (const p of sc.parts) {   // 同じ見出しがある：その見出しの下へ（同じ小見出しがあれば、その下へ）
          let e = hi + 1; while (e < L.length && !isH(L[e].trim())) e++;
          let si = -1; if (p.sub) for (let i = hi + 1; i < e; i++) if (isSub(L[i].trim()) && normText(L[i]) === normText(p.sub)) { si = i; break; }
          if (si < 0) { L.splice(e, 0, ...(p.sub ? [p.sub] : []), ...p.lines); continue; }
          let e2 = si + 1; while (e2 < e && !isSub(L[e2].trim())) e2++;
          L.splice(e2, 0, ...p.lines);
        }
      }
      same.text = L.join('\n');
    }
    else entry.notes.push({ id: newId ? newId('n') : 'n_' + Date.now() + Math.random().toString(36).slice(2, 6), text: live.flatMap(sc => (sc.h ? [sc.h] : []).concat(flat(sc))).join('\n'), ep: ep || null, ...(from ? { from } : {}), at: Date.now() });
    return count;
  }

  // 関係の行：同じ相手の行が無ければ、そのまま入れる。同じ相手で中身が変わったときは「{{N話から}}」つきで足す
  function addRelLine(entry, label, other, note, ep, plain) {   // plain：項目のない相手（つながりの印 [[ ]] を付けない）
    const basic = String(entry.basic || ''), L = basic.split('\n');
    const line = '- ' + label + '：' + (plain ? other : '[[' + other + ']]') + noteText(note);
    if (plain && L.some(l => stripMarks(l).replace(/\[\[|\]\]/g, '') === line)) return false;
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
    const basic = String(entry.basic || ''), L = basic.split('\n'), heading = '## ▸ ' + String(title).replace(/^[▸▶►]\s*/, '');   // 見出しの「▸」は二重にしない
    const items = lines.map(x => String(x).trim()).filter(Boolean).map(x => /^(- |#### |\*\*|\|)/.test(x) ? x : '- ' + x);   // 表の行（| … |）は、そのまま
    if (!items.length) return false;
    const h = L.findIndex(l => l.trim() === heading);
    // 新しい見出しにも、取り込んだ時点の印を付ける（目次を、取り込んだ時点ごとにまとめるため）
    if (h < 0) { entry.basic = basic.replace(/\s*$/, '') + (basic.trim() ? '\n\n' : '') + heading + '\n' + (ep > 0 ? markOf(ep) + '\n' : '') + items.join('\n') + '\n'; return true; }
    let e = h + 1; while (e < L.length && !isHead(L[e])) e++;
    const have = new Set(L.slice(h + 1, e).map(stripMarks));
    const fresh = items.filter(x => !have.has(stripMarks(x)));
    if (!fresh.length) return false;
    let ins = e; while (ins > h + 1 && !L[ins - 1].trim()) ins--;
    L.splice(ins, 0, ...(ep > 0 ? [markOf(ep)] : []), ...fresh); entry.basic = L.join('\n'); return true;
  }

  // 名だけの呼び方（「マリエンヌ」）を、「マリエンヌ・ドレイク」のような項目に合わせる
  // 「▸ 人間関係」の下の行を、つながりとして読む
  //   「恋人：[[イ・ギヨン]]（ひとこと）」→ 関係の名前つき。「[[イ・サンヒ]]：指示を受ける。」「ギヨン：長い説明」→ 相手が項目なら「関連」（説明は、ひとこと）。相手が項目でない行は、文のまま
  const REL_SEC = /^(人間|人物|対人|交友)?関係(性)?$|^相関$/;
  function relOfLine(line, selfName, find) {
    const marks = (String(line).match(/\{\{[^}]*\}\}/g) || []).join(' '), t = noBullet(stripMarks(line));
    if (!t || /^\|/.test(t) || /^\*\*/.test(t)) return null;
    const clean = x => String(x || '').replace(/\[\[|\]\]/g, '').replace(/→/g, '⇒').trim();
    const mk = (tos, label, note) => { const out = [...new Set(tos)].filter(n => n !== selfName).map(n => ({ label, other: n, note: clean(note), marks })); return out.length ? out : null; };
    let m = t.match(/^([^：:\[\]（()）。、]{1,12})[：:]\s*((?:\[\[[^\]]+\]\][、，・\s]*)+)\s*(?:[（(](.*)[）)])?\s*。?$/);
    if (m && !find(m[1].trim())) {
      const tos = [...m[2].matchAll(/\[\[([^\]]+)\]\]/g)].map(x => find(x[1].trim()));
      if (tos.length && tos.every(Boolean)) return mk(tos, m[1].trim(), m[3] || '');
    }
    m = t.match(/^(\[\[[^\]]+\]\]|[^：:\[\]（()）。]{1,20})\s*[：:]\s*(.+)$/);
    if (!m) return null;
    const head = m[1].replace(/\[\[|\]\]/g, '').trim(); let tos = find(head) ? [find(head)] : null;
    if (!tos) { const ps = head.split(/[、，・／\/]/).map(x => x.trim()).filter(Boolean); if (ps.length > 1 && ps.every(p => find(p))) tos = ps.map(p => find(p)); }
    if (!tos) return null;
    const txt = m[2].trim(), pm = txt.match(/^([^（(。、]{1,12})[（(](.*)[）)]。?$/);
    const isLabel = x => x.length <= 12 && !/[。、をがは]/.test(x);   // 関係の名前らしいか（文は、ひとことへ）
    if (pm && isLabel(pm[1].trim())) return mk(tos, pm[1].trim(), pm[2]);
    if (isLabel(txt)) return mk(tos, txt, '');
    return mk(tos, '関連', txt);
  }
  function pickRelLines(lines, selfName, find) {
    const rest = [], rels = []; let on = false;
    for (const raw of lines || []) {
      const l = String(raw).trim(), hm = l.match(/^(?:#{1,6}\s*)?[▸▶►]\s*(.+)$/);
      if (hm) { on = REL_SEC.test(tHeadKey(hm[1])); rest.push(raw); continue; }
      if (/^#{1,6}\s/.test(l)) { on = false; rest.push(raw); continue; }
      const r = on ? relOfLine(l, selfName, find) : null;
      if (r) rels.push(...r); else rest.push(raw);
    }
    return { rest, rels };
  }
  // 本文の「## ▸ 人間関係」へ1行（同じ行がもうあれば入れない）。時点の印は、行に書いてあったもの。なければ、取り込む時点
  function addRelBody(entry, r, ep) {
    const basic = String(entry.basic || ''), L = basic.split('\n');
    const line = '- ' + r.label + '：[[' + r.other + ']]' + noteText(r.note);
    { const same = L.filter(l => stripMarks(l) === line); if (same.length && !again(r.marks || '', same)) return false; }   // 34.29
    const mark = r.marks || (ep > 0 ? '{{' + ep + '話から}}' : ''), put = mark ? line + ' ' + mark : line;
    const h = L.findIndex(l => isHead(l) && REL_SEC.test(tHeadKey(l)));
    if (h < 0) { entry.basic = basic.replace(/\s*$/, '') + (basic.trim() ? '\n\n' : '') + '## ▸ 人間関係\n' + put + '\n'; return true; }
    let e = h + 1; while (e < L.length && !isHead(L[e])) e++;
    let ins = e; while (ins > h + 1 && !L[ins - 1].trim()) ins--;
    L.splice(ins, 0, put); entry.basic = L.join('\n'); return true;
  }
  // 「▸ 人員・役職」（ギルド・家門などの名簿）と「▸ 所属」（所属先）の下の行は、本文の同じ見出しへ入れる（アプリは「## ▸ 人員」と「- 役職：[[名前]]」の行から人員・所属を作る）
  //   名簿は、相手のいない行（「ギルドマスター：未判明」）も一緒に。所属は、相手が項目の行だけ（「未加入」の行は入れない）。「召喚先・所属状況」のような見出しは、文のまま
  const STAFF_SEC = /^(所属)?(人員|メンバー|構成員|団員|ギルメン|幹部|役職者?)([・／\/と](役職|構成|名簿|一覧|人員|メンバー))?(一覧|名簿|表)?$/;
  const MEMB_SEC = /^所属(先|ギルド|組織|団体)?([・／\/と](役職|肩書き?|地位))?$/;
  const NOT_MEMB = /未加入|未所属|所属ではない|所属していない|加入していない|加入未確定/;
  // 人の「▸ 使用魔法」「▸ スキル」の一覧：名前を並べた行（「- 」つき）と、下の文を、本文の同じ見出しへ
  const LIST_SEC = /^(使用|使える|習得|保有|使用可能|習得済み?)?(魔法|呪文|魔術|スキル|技能)(一覧|リスト)?$/;
  // まとめのページの行を、見出しごとに分ける。見出しのすぐ下の時点の印だけの行は、その見出しの時点
  function splitDigest(lines, bul) {
    const intro = [], secs = [], B = new Set(bul || []); let cur = null, mark = '';
    for (const raw of lines || []) {
      const l = String(raw).trim(), hm = l.match(/^#{1,6}\s+(?:[▸▶►]\s*)?(.+)$/);
      if (hm) { cur = { kind: 'digest', head: stripMarks(hm[1]), hmark: (hm[1].match(/\{\{[^}]*\}\}/g) || []).join(' '), lines: [] }; secs.push(cur); mark = ''; continue; }
      if (!cur) { intro.push(raw); continue; }
      if (/^(\{\{[^}]*\}\}\s*)+$/.test(l)) { if (!cur.lines.length && !cur.hmark) cur.hmark = l; else mark = l; continue; }
      const t = stripMarks(l); if (!t) continue;
      cur.lines.push({ text: (B.has(l) ? '- ' : '') + t, marks: (l.match(/\{\{[^}]*\}\}/g) || []).join(' ') || mark, orig: l });
    }
    return { intro, secs };
  }
  // 「役職：名前、名前（ひとこと）」の名前が項目なら [[ ]] でつなぐ。[[名だけ]] は、項目の名前に直す
  function linkPostLine(t, selfName, find) {
    let hit = false;
    const fixed = t.replace(/\[\[([^\]|]+)\]\]/g, (a, n) => { const f = find(n.trim()); if (f && f !== selfName) hit = true; return f && f !== n.trim() ? '[[' + f + ']]' : a; });
    if (hit || /\[\[/.test(t)) return { text: fixed, hit };
    const m = t.match(/^([^：:（(。]{1,20})[：:]\s*([^（(。：:]+?)\s*([（(].*[）)])?\s*。?$/);
    if (!m) return { text: t, hit: false };
    const one = find(m[2].trim()), ps = one ? [one] : m[2].split(/[、，／\/]/).map(x => find(x.trim()));
    if (!ps.length || !ps.every(Boolean) || ps.includes(selfName)) return { text: t, hit: false };
    return { text: m[1].trim() + '：' + ps.map(n => '[[' + n + ']]').join('、') + (m[3] || ''), hit: true };
  }
  function pickPostLines(lines, selfName, find, isPerson, bul, keepSub) {   // keepSub（34.23）：一覧の中の小見出し（**風切り**）から下は、名前と説明が離れないように、一覧へ移さない
    const rest = [], secs = [], B = new Set(bul || []); let cur = null, mark = '', sub = '', off = false;
    for (const raw of lines || []) {
      const l = String(raw).trim(), hm = l.match(/^(?:#{1,6}\s*)?[▸▶►]\s*(.+)$/);
      if (hm || /^#{1,6}\s/.test(l)) {
        cur = null; mark = sub = ''; off = false;
        if (hm) { const k = tHeadKey(hm[1]), kind = MEMB_SEC.test(k) ? 'memb' : !isPerson && STAFF_SEC.test(k) ? 'staff' : LIST_SEC.test(k) ? 'list' : ''; if (kind) { cur = { kind, head: stripMarks(hm[1]), lines: [] }; secs.push(cur); } }
        rest.push(raw); continue;
      }
      if (keepSub && cur && cur.kind === 'list' && subHeadOf(l) !== null) cur = null;
      if (!keepSub && cur && subHeadOf(l) !== null) { sub = cur.kind === 'memb' ? '' : l; off = cur.kind === 'memb' && /^(前|元|旧|以前|過去|かつて)/.test(subKey(l)); mark = marksIn(l); if (cur.kind === 'list') (cur.subs = cur.subs || []).push(l); else rest.push(raw); continue; }
      if (off && cur) { rest.push(raw); continue; }   // 34.26：小見出しの名前を、下の行といっしょに本文へ
      if (sub && cur && cur.kind === 'list' && (/^\|/.test(l) || /^!\[\[/.test(l))) { cur.lines.push({ text: l, marks: '', orig: l, sub }); continue; }
      if (!cur || !l) { rest.push(raw); continue; }
      if (/^(\{\{[^}]*\}\}\s*)+$/.test(l)) { mark = l; rest.push(raw); continue; }   // 時点の印だけの行：下の行の時点
      const t = noBullet(stripMarks(l));
      if (!t || /^\|/.test(t) || /^\*\*/.test(t) || /^!\[\[/.test(t)) { rest.push(raw); continue; }
      const lk = linkPostLine(t, selfName, find);
      if (cur.kind === 'memb' && (!lk.hit || NOT_MEMB.test(t))) { rest.push(raw); continue; }
      const text = cur.kind === 'list' ? (B.has(l) ? '- ' : '') + t : '- ' + lk.text;   // 一覧：名前はそのまま（項目のない名前は、まとめのページの見出しへ飛ぶ）。「- 」は、付いていた行だけ
      cur.lines.push({ text, marks: (l.match(/\{\{[^}]*\}\}/g) || []).join(' ') || mark, orig: l, sub });
    }
    for (const x of secs) for (const n of x.subs || []) if (!x.lines.some(y => y.sub === n)) x.lines.push({ text: '- ' + stripMarks(subHeadOf(n)), marks: marksIn(n), orig: n, sub: '' });   // 名前だけの小見出し：一覧の1行に
    return { rest, secs: secs.filter(x => x.lines.length) };
  }
  // 本文の見出し（なければ作る）へ、行を足す。同じ行がもうあれば入れない。時点の印は、行に書いてあったもの。なければ、取り込む時点
  function addPostBody(entry, sec, ep) {
    if (sec.lines.some(x => x.sub)) { const a = sec.lines.filter(x => !x.sub), r = a.length ? addPostBody(entry, Object.assign({}, sec, { lines: a }), ep) : false; return addPostSubs(entry, sec, sec.lines.filter(x => x.sub), ep) || r; }
    const isPerson = (entry.category || '') === '人物', RE = sec.kind === 'memb' ? MEMB_SEC : sec.kind === 'staff' ? STAFF_SEC : null, inSec = sec.kind === 'digest' || sec.kind === 'list';
    const head = sec.kind === 'memb' && !isPerson && /役職|幹部/.test(sec.head) ? '所属' : sec.head;   // 人でない項目の「所属・役職」は「所属」に（名簿として読まれないように）
    const basic = String(entry.basic || ''), L = basic.split('\n'), hk = x => tHeadKey(x).replace(/\[\[|\]\]/g, '');
    let h = L.findIndex(l => isHead(l) && hk(l) === hk(head)); if (h < 0 && RE) h = L.findIndex(l => isHead(l) && RE.test(tHeadKey(l)));
    let e = h + 1; if (h >= 0) while (e < L.length && !isHead(L[e])) e++;
    const pool = inSec ? (h >= 0 ? L.slice(h + 1, e) : []) : L;   // まとめ・一覧：同じ行は、同じ見出しの中だけで見る（ほかの見出しに同じ「- 使用者：[[A]]」があってもよい）
    const fresh = sec.lines.filter((x, i, a) => { const same = pool.filter(l => stripMarks(l) === x.text).concat(a.slice(0, i).filter(y => y.text === x.text).map(y => y.text + ' ' + (y.marks || ''))); return !same.length || again(x.marks || '', same); });   // 34.29
    if (!fresh.length && !(h < 0 && sec.kind === 'digest')) return false;
    const hm = h < 0 && sec.hmark ? sec.hmark : '';   // 新しい見出し：見出しの時点の印は、見出しに付ける（下の行には付けない）
    const put = []; fresh.forEach((x, i) => { const mk = x.marks || (hm ? '' : sec.hmark || (ep > 0 ? '{{' + ep + '話から}}' : '')); if (i && /^- /.test(fresh[i - 1].text) && !/^- /.test(x.text)) put.push(''); put.push(mk ? x.text + ' ' + mk : x.text); });
    if (h < 0) { entry.basic = basic.replace(/\s*$/, '') + (basic.trim() ? '\n\n' : '') + '## ▸ ' + head + (hm ? ' ' + hm : '') + '\n' + put.join('\n') + (put.length ? '\n' : ''); return true; }
    let ins = e; while (ins > h + 1 && !L[ins - 1].trim()) ins--;
    L.splice(ins, 0, ...put); entry.basic = L.join('\n'); return true;
  }
  // 34.26：小見出しの付いた行を、本文の見出しの中の同じ小見出しへ（なければ作る）。前の版で名前なしのまま入った同じ行は、小見出しの下へ移す
  function addPostSubs(entry, sec, lines, ep) {
    const isPerson = (entry.category || '') === '人物', RE = sec.kind === 'memb' ? MEMB_SEC : sec.kind === 'staff' ? STAFF_SEC : null, head = sec.kind === 'memb' && !isPerson && /役職|幹部/.test(sec.head) ? '所属' : sec.head;
    const hk = x => tHeadKey(x).replace(/\[\[|\]\]/g, ''), isH2 = l => /^\s{0,3}#{1,2}\s/.test(l), isSub = l => /^\s{0,3}#{3,6}\s/.test(l) || subHeadOf(String(l).trim()) !== null, L = String(entry.basic || '').split('\n');
    let h = L.findIndex(l => isH2(l) && hk(l) === hk(head)); if (h < 0 && RE) h = L.findIndex(l => isH2(l) && RE.test(tHeadKey(l)));
    if (RE) { lines = lines.filter(x => !L.some(l => stripMarks(l) === x.text)); if (!lines.length) return false; }   // 所属・人員：同じ行がもうあれば、入れない
    if (h < 0) { const t = String(entry.basic || ''); entry.basic = t.replace(/\s*$/, '') + (t.trim() ? '\n\n' : '') + '## ▸ ' + head + '\n'; h = entry.basic.split('\n').length - 2; }
    else if (ep > 0) {
      const own = new Set(sec.lines.filter(x => !x.sub).map(x => normNB(x.orig))), want = new Set(lines.filter(x => !own.has(normNB(x.orig))).map(x => normNB(x.orig) + '|' + (x.marks || markOf(ep)))), here = new Set(); let z = h + 1; while (z < L.length && !isH2(L[z]) && !isSub(L[z])) z++;
      for (let i = z; i < L.length && !isH2(L[i]); i++) if (isSub(L[i])) here.add(subKey(String(L[i]).replace(/^\s*#{1,6}\s*/, '')));
      if (!lines.some(x => here.has(subKey(x.sub)))) { const keep = L.filter((l, i) => !(i > h && i < z && want.has(normNB(l) + '|' + marksIn(l)))); if (keep.length < L.length) entry.basic = keep.join('\n'); }
    }
    const parts = []; for (const x of lines) { let p = parts.find(y => y.sub === x.sub); if (!p) parts.push(p = { sub: x.sub, kind: 'sub', lines: [] }); p.lines.push(x.text + (x.marks && !/^\|/.test(x.text) ? ' ' + x.marks : '')); }
    if (sec.kind === 'staff') for (const p of parts) { p.kind = 'line'; p.sub = '▸ ' + subHeadOf(p.sub); }
    const key = bkKey(tHeadKey(String(entry.basic).split('\n')[h])); return addBodySec(entry, { head: key, mark: '', parts }, ep, []).n > 0;
  }
  // 34.28：「- 弱点1：○○ {{9話で 解消}}」のように終わりの印がある行で、同じ文の行が本文にもうあるとき：その行に、終わりの印だけ足す
  //   関係・所属などの [[名前]] の行は、ひとこと（ ）を省いて書いてもよい。「→」で値を変えてきた行は、いちばん右の値だけ書いてもよい
  //   → { lines：このあと読む行（省いて書いた行は、足されないように外す）, n：印を足した数 }
  const endOf = x => (String(x).match(/\{\{[^{}]*\}\}/g) || []).find(t => /^\{\{\s*第?\s*\d{1,4}\s*話\s*で/.test(normMarks(t))) || '';
  const endKey = x => stripMarks(String(x)).replace(/^\s*(?:[-*・●•]\s*)?/, '').replace(/\s+/g, '');
  const epAt = (x, k) => { const m = normMarks(String(x)).match(new RegExp('\\{\\{\\s*第?\\s*(\\d{1,4})\\s*話\\s*' + k)); return m ? Number(m[1]) : 0; };
  // 34.29：x（「{{30話から}}」が書いてある行）と同じ文の行 same が、どれもその話までに終わっている
  const again = (x, same) => { const f = epAt(x, 'から'); return f > 0 && same.length > 0 && same.every(l => { const z = epAt(l, 'で'); return z > 0 && z <= f; }); };
  const isQ = x => /^[?？⁇]+$/.test(normNB(x).replace(/^[^：:]{1,12}[：:]/, ''));   // 中身がまだ分からない「??」
  function putEnds(entry, lines, head) {
    if (!(lines || []).some(endOf)) return { lines, n: 0 };
    const L = String(entry.basic || '').split('\n'), secOf = []; let cur = '', n = 0;
    L.forEach((l, i) => { if (/^\s{0,3}#{1,2}\s/.test(l)) cur = bkKey(tHeadKey(l)); secOf[i] = /^\s{0,3}#{1,6}\s/.test(l) ? null : cur; });
    const keys = L.map(endKey), relK = k => { const m = k.match(/^([^：:]{1,20}[：:]\[\[[^\]]+\]\])(?:[（(].*[）)])?$/); return m ? m[1].replace(':', '：') : ''; }, lastK = k => { const m = k.match(/^([^：:]{1,20})[：:](.*[→⇒])([^→⇒]+)$/); return m ? m[1] + '：' + m[3] : ''; };
    let hk = head ? bkKey(tHeadKey(head)) : '';
    // 34.29：本文になくて、前の追記にある行：その追記の行に付ける
    const noteEnd = (hk, k, end) => {
      const c = []; (Array.isArray(entry.notes) ? entry.notes : []).forEach((nt, ni) => { let hh = ''; String(nt.text || '').split('\n').forEach((l, li) => { const t = l.trim(); if (/^[▸▶►]/.test(t)) { hh = bkKey(tHeadKey(t)); return; } if (endKey(t) === k && subHeadOf(t) === null) c.push({ ni, li, l, here: hh === hk, ep: Number(nt.ep) || 0 }); }); });
      const z = epAt(end, 'で'), hs = c.some(x => x.here) ? c.filter(x => x.here) : c, op = hs.filter(x => !endOf(x.l) && Math.max(x.ep, epAt(x.l, 'から')) < z); if (hs.some(x => epAt(x.l, 'で') === z) || !op.length || (!op[0].here && op.length > 1)) return false;
      const x = op[op.length - 1]; entry.notes = entry.notes.map((nt, i) => i !== x.ni ? nt : Object.assign({}, nt, { text: String(nt.text).split('\n').map((l, j) => j === x.li ? l.replace(/\s*$/, '') + ' ' + end : l).join('\n') })); return true;
    };
    const out = (lines || []).filter(x => {
      const t = String(x).trim(); if (/^(#{1,2}\s|[▸▶►])/.test(t)) { hk = bkKey(tHeadKey(t)); return true; }
      const end = endOf(t); if (!end || /^#{1,6}\s/.test(t) || /^\|/.test(t) || subHeadOf(t) !== null) return true;
      const k = endKey(t), from = /から\s*\}\}/.test(t), done = i => normText(normMarks(endOf(L[i])).replace(/[{}]/g, '')) === normText(normMarks(end).replace(/[{}]/g, ''));
      if (!k) return true;
      const pick = f => { const c = keys.map((y, i) => i).filter(i => secOf[i] !== null && keys[i] && f(keys[i])), here = c.filter(i => secOf[i] === hk), a = here.length ? here : c; return { open: a.filter(i => !endOf(L[i]) && epAt(L[i], 'から') <= epAt(end, 'で')), done: a.some(i => endOf(L[i]) && done(i)), here: !!here.length }; };
      const put = i => { L[i] = String(L[i]).replace(/\s*$/, '') + ' ' + end; n++; };
      const p = pick(y => y === k);
      if (p.open.length) { if (!p.done && (p.here || p.open.length === 1)) put(p.open[p.open.length - 1]); return true; }
      if (!p.done && noteEnd(hk, k, end)) { n++; return true; }
      if (p.done || from) return true;
      const r = relK(k), q = r ? pick(y => relK(y) === r) : pick(y => lastK(y) === k.replace(':', '：')); if (!q.here) return true;
      if (q.done) return false; if (q.open.length !== 1) return true; put(q.open[0]); return false;
    });
    if (n) entry.basic = L.join('\n');
    return { lines: out, n };
  }
  // 前の取り込みで、同じ行が「取り込んだ説明」や追記に文として入っていたら、そこからは外す（本文の見出しへ移すので、2回出ないように）。空になった「▸ 見出し」も外す
  function dropMovedLines(entry, sec) {
    const kill = new Set(sec.lines.filter(x => !x.sub).map(x => normNB(x.orig)).filter(Boolean)), hk = tHeadKey(sec.head), bk = x => String(x).replace(/[\[\]]/g, ''); if (!kill.size) return 0;
    let n = 0;
    const clean = ls => {
      const keep = ls.filter(l => !kill.has(normNB(l)));
      // 空になった見出し（下に、時点の印だけの行しかないものも）を外す
      const isH = x => /^[▸▶►]/.test(String(x).trim()), isM = x => /^(\{\{[^}]*\}\}\s*)+$/.test(String(x).trim()), out = [];
      for (let i = 0; i < keep.length; i++) {
        if (isH(keep[i]) && bk(tHeadKey(keep[i])) === bk(hk)) { let j = i + 1; while (j < keep.length && (isM(keep[j]) || !String(keep[j]).trim())) j++; if (j >= keep.length || isH(keep[j])) { i = j - 1; continue; } }
        out.push(keep[i]);
      }
      if (out.length === ls.length) return ls;
      n += ls.length - out.length;
      return out;
    };
    if (Array.isArray(entry.notes)) entry.notes = entry.notes.map(x => { const ls = String(x.text || '').split('\n'), keep = clean(ls); return keep === ls ? x : Object.assign({}, x, { text: keep.join('\n') }); }).filter(x => String(x.text || '').trim());
    const im = importedSec(entry.basic);
    if (im.h >= 0) { const n0 = n, blocks = im.blocks.map(b => ({ ep: b.ep, lines: clean(b.lines) })); if (n > n0) entry.basic = writeImported(entry.basic, blocks); }
    return n;
  }
  // すでにある項目：本文に同じ「## 見出し」がある欄を分ける（その欄は、追記ではなく本文の見出しの下へ入れる）
  //   lines：「▸ 見出し」「**小見出し**」「▸ 2巻CHAPTER5」（見出しでない区切りの行）と文。realH：もとの原稿で「## …」だった見出しの名前（空なら、▸ の行はぜんぶ見出し）
  //   → { rest：本文に同じ見出しがない行（今までどおり）, secs：[{ head, mark, parts: [{ sub, kind（''＝見出しのすぐ下・'sub'＝小見出し・'line'＝区切りの行）, lines }] }] }
  const bkKey = x => String(x || '').replace(/\[\[|\]\]/g, '');
  const subKey = x => bkKey(tHeadKey(String(x).trim().replace(/^\*\*(.*)\*\*$/, '$1')));
  const BODY_SKIP = x => REL_SEC.test(x) || MEMB_SEC.test(x) || STAFF_SEC.test(x) || LIST_SEC.test(x) || STAT_HEAD.test(x);   // 関係・所属・人員・魔法の一覧・ステータスは、それぞれの読み方のまま
  const ITEM_SEC = /^(装備品?|所持品|持ち物|アイテム|インベントリ)([・／\/と](装備品?|所持品|持ち物|アイテム))*$/;
  const marksIn = x => (String(x).match(/\{\{[^}]*\}\}/g) || []).join(' ');
  const markLine = x => /^(\{\{[^}]*\}\}\s*)+$/.test(String(x).trim());
  // ===== 34.17：「▸ 攻略」の欄（状態・好感度・関係・出来事など）は、人物の本文の「## ▸ 攻略」へ。時点の印つきで足し、今と同じ値は入れない =====
  const RT_SEC = /^(攻略|好感度)(状態|状況|情報|の?記録|メモ)?$/, RT_MK = /\{\{\s*第?\s*(\d{1,4})\s*話\s*から\s*\}\}/, rtEp = x => Number((String(normMarks(x)).match(RT_MK) || [])[1]) || 0;
  const rtKey = x => (stripMarks(String(x)).replace(/^\s*(?:- |[・●*]\s*)/, '').match(/^([^：:\s][^：:]{0,15}?)\s*[：:]/) || [])[1] || '', rtVal = x => normText(stripMarks(String(x)).replace(/^\s*(?:- |[・●*]\s*)/, '').replace(/^[^：:]{1,16}[：:]\s*/, ''));
  const RT_SUB = /^(状態|現在|今|いま|状況|進み|進捗|関係|気持ち|感情|好感度|数値|出来事|できごと|イベント|履歴|変化|推移|記録|条件|次の条件|メモ|まとめ|概要|ルート)(の?(状態|状況|進み|変化|推移|履歴|記録|一覧|条件))?$/;
  const rtWho = (lines, i) => { for (let j = i + 1; j < lines.length; j++) { const t = String(lines[j]).trim(); if (/^(#{1,2}\s|[▸▶►])/.test(t)) break; if (subHeadOf(t) !== null && !RT_SUB.test(subKey(t))) return true; } return false; };   // 34.26
  function pickRtLines(lines) {
    const out = { rest: [], rows: [] }; let on = false, mark = '', blk = '', label = '';
    for (const [i, x] of lines.entries()) {
      const t = String(x).trim();
      if (/^(#{1,6}\s|[▸▶►])/.test(t)) { on = RT_SEC.test(bkKey(tHeadKey(t))) && !rtWho(lines, i); mark = on ? marksIn(t) : ''; blk = label = ''; if (!on) out.rest.push(x); continue; }
      if (!on) { out.rest.push(x); continue; }
      if (!t) continue; if (markLine(t)) { blk = t; continue; }
      if (subHeadOf(t) !== null) { blk = marksIn(t); label = /出来事|できごと|イベント/.test(t) ? '出来事' : ''; continue; }
      const b = t.replace(/^(?:- |[・●*]\s*)/, '').trim(), k = rtKey(b); if (k && !rtVal(b)) { label = k; continue; }   // 「出来事：」だけの行：下の行の名前
      if (k) label = /^(出来事|できごと|イベント)$/.test(k) ? k : '';
      out.rows.push({ t: k || !label ? b : label + '：' + b, mark: marksIn(b) ? '' : blk || mark });
    }
    return out;
  }
  function addRtBody(entry, rows, ep) {
    const L = String(entry.basic || '').replace(/\s+$/, '').split('\n'), isH = l => /^\s{0,3}#{1,4}\s/.test(l), n0 = L.length; let h = L.findIndex(l => isH(l) && RT_SEC.test(bkKey(tHeadKey(l)))), n = 0;
    for (const r of rows) {
      const line = '- ' + r.t + (marksIn(r.t) ? '' : r.mark ? ' ' + r.mark : ep > 0 ? ' ' + markOf(ep) : ''), k = rtKey(line), v = rtVal(line), at = rtEp(line);
      if (h < 0) { if (L.length === 1 && !L[0].trim()) L.length = 0; else L.push(''); L.push('## ▸ 攻略'); h = L.length - 1; }
      let e = h + 1; while (e < L.length && !isH(L[e])) e++; let z = e; while (z > h + 1 && !L[z - 1].trim()) z--;
      let same = -1, now = null, blk = 0, dup = false;
      for (let i = h + 1; i < z; i++) { const t = L[i].trim(); if (!t) { blk = 0; continue; } if (markLine(t)) { blk = rtEp(t); continue; } if (rtKey(t) !== k) continue; same = i; const p = rtEp(t) || blk; if (rtVal(t) === v && (p === at || /^(出来事|できごと|イベント)$/.test(k))) dup = true; if (p <= at && (!now || p >= now.p)) now = { p, v: rtVal(t) }; }
      if (dup || (k && !/^(出来事|できごと|イベント)$/.test(k) && now && now.v === v)) continue;
      L.splice(same >= 0 ? same + 1 : z, 0, line); n++;
    }
    if (n) entry.basic = L.join('\n') + '\n'; return n;
  }
  // ===== 34.24：「▸ ルート」の欄（状態・原作・現在・イベント完了・恋愛など、主人公のページなら「[[名前]]：進行中・友情」）は、人物の本文の「## ▸ ルート」へ。▸ 攻略と同じく、時点の印つきで足し、今と同じ値は入れない =====
  const RMB_SEC = /^ルート(?:の?(?:進み|進捗|一覧|状況|状態|情報|分岐|記録|メモ))?$/, RMB_EV = /^(?:ルート)?(?:固有)?イベント|^(?:出来事|できごと|発生|進行中?|完了|達成|解決|改変|変化|回避|未発生|予定)$/, RMB_KEY = /^(?:状態|状況|突入.{0,4}|きっかけ|原作.{0,5}|(?:現在|いま|今).{0,5}|ずれ|ズレ|恋愛.{0,4}|関係性?|気持ち|好感度|親密度|愛情度|信頼度|仮説|確定|否定|推測|予想|相手)$/;
  const RMB_WORD = /^(?:進行中|攻略中|未(?:発生|登場|確認|突入|攻略)|完了|終了|中断|脱落|友情|信頼|好意|片想い|両想い|恋人|婚約|敵対|警戒|[\d０-９]+\s*[%％])$/, rmbTitle = l => stripMarks(String(l).replace(/^\s*#{1,6}\s*/, '').replace(/^[▸▶►]\s*/, '')).trim(), rmbOk = t => RMB_SEC.test(t) || /^ルート\s*[:：]\s*\S/.test(t), rmbB = x => String(x).replace(/^\s*(?:- |[・●*]\s*)/, '').trim();
  function pickRmLines(lines) {
    const out = { rest: [], secs: [] }; let cur = null; const end = () => { if (!cur) return; if (cur.ok) out.secs.push(cur); else out.rest.push(...cur.src); cur = null; };
    let sub = '', who = '', blk = '', label = '';
    for (const [i, x] of lines.entries()) {
      const t = String(x).trim();
      if (/^(#{1,2}\s|[▸▶►])/.test(t)) { end(); const tt = rmbTitle(t); if (!rmbOk(tt) && !(RT_SEC.test(bkKey(tHeadKey(t))) && rtWho(lines, i))) { out.rest.push(x); continue; } cur = { title: tt, mark: marksIn(t), rows: [], src: [x], ok: /[:：]/.test(tt) }; sub = who = blk = label = ''; continue; }
      if (!cur) { out.rest.push(x); continue; } cur.src.push(x); if (!t) continue; if (markLine(t)) { blk = t; continue; }
      const sh = subHeadOf(t) !== null ? subHeadOf(t) : /^#{3,6}\s/.test(t) ? rmbTitle(t) : null; if (sh !== null) { sub = sh.trim(); who = blk = label = ''; continue; }
      let b = rmbB(t); const k = rtKey(b), kb = bkKey(k); if (/^\[\[[^\]]+\]\]\s*[：:]?$/.test(b)) { who = b.replace(/\s*[：:]$/, ''); cur.ok = true; continue; }
      if (k && !rtVal(b)) { label = k; continue; } if (k) { label = ''; if (/^\[\[/.test(k)) who = ''; } else if (label) b = label + '：' + b;
      if (RMB_EV.test(kb) || RMB_KEY.test(kb) || /^\[\[/.test(k) || (label && RMB_EV.test(label)) || RMB_WORD.test(stripMarks(b).replace(/^[^：:]{1,16}[：:]\s*/, '').split(/[・、]/)[0].trim())) cur.ok = true;
      cur.rows.push({ sub, t: who && !/^\[\[/.test(k) && !/^(仮説|確定|否定)$/.test(kb) ? who + '：' + b : b, mark: marksIn(b) ? '' : blk || cur.mark });
    }
    end(); return out;
  }
  function addRmBody(entry, sec, ep) {
    const L = String(entry.basic || '').replace(/\s+$/, '').split('\n'), hd = l => l.match(/^\s{0,3}(#{1,4})\s*([^#\s].*)$/), lv = l => (hd(l) || [, '#####'])[1].length, nk = t => bkKey(t).replace(/[\s　]+/g, '').replace(/:/g, '：'), tt = l => hd(l) ? rmbTitle(l) : '', K = l => bkKey(rtKey(l)), V = l => bkKey(rtVal(l)); let n = 0;
    let h = L.findIndex(l => tt(l) && (RMB_SEC.test(sec.title) ? RMB_SEC.test(tt(l)) : nk(tt(l)) === nk(sec.title)));
    const make = () => { if (h >= 0) return; if (L.length === 1 && !L[0].trim()) L.length = 0; else L.push(''); L.push('## ▸ ' + sec.title + (sec.mark ? ' ' + sec.mark : '')); h = L.length - 1; n++; }; if (!sec.rows.length) make();
    for (const r of sec.rows) {
      make(); const line = '- ' + r.t + (marksIn(r.t) ? '' : r.mark ? ' ' + r.mark : ep > 0 ? ' ' + markOf(ep) : ''), k = K(line), v = V(line), at = rtEp(line); let end = h + 1; while (end < L.length && lv(L[end]) > lv(L[h])) end++;
      let s = h, e = h + 1; while (e < end && !hd(L[e])) e++;
      if (r.sub) { s = L.findIndex((l, i) => i > h && i < end && hd(l) && nk(tt(l)) === nk(r.sub)); if (s < 0) { let z = end; while (z > h + 1 && !L[z - 1].trim()) z--; L.splice(z, 0, '### ' + r.sub); s = z; end++; } e = s + 1; while (e < end && !hd(L[e])) e++; }
      let z = e; while (z > s + 1 && !L[z - 1].trim()) z--; let same = -1, now = null, blk = 0, dup = false;
      for (let i = s + 1; i < z; i++) { const t = L[i].trim(); if (!t) { blk = 0; continue; } if (markLine(t)) { blk = rtEp(t); continue; } if (K(t) !== k) continue; same = i; const p = rtEp(t) || blk; if (V(t) === v && (p === at || !k || RMB_EV.test(k))) dup = true; if (p <= at && (!now || p >= now.p)) now = { p, v: V(t) }; }
      if (dup || (k && !RMB_EV.test(k) && now && now.v === v)) continue; L.splice(same >= 0 ? same + 1 : z, 0, line); n++;
    }
    if (n) entry.basic = L.join('\n') + '\n';
    // 前の版で追記に入った同じ「▸ ルート」は、ぜんぶの行が本文へ移ったときだけ、追記から外す
    const have = new Set(sec.src.map(x => normText(bkKey(noBullet(String(x).trim().replace(/^\*\*(.*)\*\*$/, '$1'))))).filter(Boolean)); let m = 0;
    entry.notes = (entry.notes || []).map(o => { const T = String(o.text || '').split('\n'), i = T.findIndex(l => /^[▸▶►]/.test(l) && nk(rmbTitle(l)) === nk(sec.title)); if (i < 0) return o; let j = i + 1; while (j < T.length && !/^[▸▶►]/.test(T[j])) j++; if (!T.slice(i + 1, j).every(l => !l.trim() || have.has(normText(bkKey(noBullet(l.trim().replace(/^\*\*(.*)\*\*$/, '$1'))))))) return o; m++; T.splice(i, j - i); return { ...o, text: T.join('\n').trim() }; }).filter(o => String(o.text || '').trim());
    return n + m;
  }
  function pickBodySecs(entry, lines, realH) {
    const heads = new Set(String(entry.basic || '').split('\n').filter(l => /^\s{0,3}#{1,2}\s/.test(l)).map(l => bkKey(tHeadKey(l))).filter(Boolean));
    const out = { rest: [], secs: [] }; let cur = null;
    for (const x of lines) {
      const hash = /^#{1,6}\s/.test(x);
      if (hash || /^[▸▶►]/.test(x)) {
        const k = bkKey(tHeadKey(x));
        if (hash || !realH.size || realH.has(k)) {   // 見出し
          cur = k && heads.has(k) && (!BODY_SKIP(k) || (MEMB_SEC.test(k) && !/人物|キャラ/.test(entry.category || ''))) ? { head: k, mark: marksIn(x), parts: [{ sub: '', kind: '', lines: [] }] } : null;
          if (cur) out.secs.push(cur); else out.rest.push(x);
          continue;
        }
        if (cur) { cur.parts.push({ sub: x, kind: 'line', lines: [] }); continue; }   // 見出しでない区切りの行（「▸ 2巻CHAPTER5」）
        out.rest.push(x); continue;
      }
      if (!cur) { out.rest.push(x); continue; }
      if (subHeadOf(x) !== null) { cur.parts.push({ sub: x, kind: 'sub', lines: [] }); continue; }
      cur.parts[cur.parts.length - 1].lines.push(x);
    }
    return out;
  }
  // 34.20：本文の見出しの行（heads）のキー。「## 」は、このあとの読み取りで外れるので、先に取っておく
  const realHeads = lines => new Set(lines.map(x => String(x).trim()).filter(x => /^#{1,6}\s/.test(x)).map(x => bkKey(tHeadKey(x))).filter(Boolean));
  // 34.20：見出し（「## ▸ 作中での行跡」）のすぐ下が「▸ 1巻1章」なら、その中の小見出し（**1巻1章**）にする。上の見出しが「中身なし」として外れないように
  function nestSubs(lines, realH) {
    const tri = x => /^[▸▶►]/.test(String(x || '')), real = x => /^#{1,6}\s/.test(x) || (tri(x) && realH.has(bkKey(tHeadKey(x)))); let on = false;
    return lines.map((x, i, a) => { if (real(x)) { on = tri(a[i + 1]) && !real(a[i + 1]); return x; } const t = on && tri(x) ? x.replace(/^[▸▶►]\s*/, '').replace(/\*\*/g, '').trim() : ''; return t ? '**' + t + '**' : x; });
  }
  // 本文の見出しの下へ足す。同じ小見出し・区切りの行があればその下へ、なければ見出しの終わりに作る。同じ行がもうあれば入れない
  //   → { n：足した行の数, moved：[{ ctx, text }]（本文に入った行・もうあった行。追記に同じ行が残っていたら外すため） }
  function addBodySec(entry, sec, ep, bul, ind) {
    const I = new Set(ind || []), plainLab = x => isLabLine(stripMarks(x)), keyOf = x => ((stripMarks(noBullet(x)).match(/^([^：:]{1,20})[：:]/) || [])[1] || '').trim();
    const B = new Set(bul || []), L = String(entry.basic || '').split('\n'), res = { n: 0, moved: [] };
    const isH2 = l => /^\s{0,3}#{1,2}\s/.test(l), isH3 = l => /^\s{0,3}#{3,6}\s/.test(l), isSubB = l => subHeadOf(String(l).trim()) !== null, isLn = l => /^[▸▶►]/.test(String(l).trim()), isCut = l => isH3(l) || isSubB(l) || isLn(l);
    const kind = t => /^\|/.test(t) ? '|' : /^\s*- /.test(t) ? '-' : 'p';
    const h = L.findIndex(l => isH2(l) && bkKey(tHeadKey(l)) === sec.head); if (h < 0) return res;
    const dflt = sec.mark || (ep > 0 ? markOf(ep) : '');
    const secEnd = () => { let e = h + 1; while (e < L.length && !isH2(L[e])) e++; return e; };
    const back = (i, lo) => { while (i > lo && !String(L[i - 1]).trim()) i--; return i; };
    for (const p of sec.parts) {
      const e = secEnd(), ctx = p.kind === 'sub' ? subKey(p.sub) : p.kind === 'line' ? bkKey(tHeadKey(p.sub)) : sec.head;
      // 入れる場所：a〜z が、今ある同じ欄（なければ -1）
      let a = -1, z = -1;
      if (!p.kind) { a = h + 1; z = a; while (z < e && !isCut(L[z])) z++; }
      else {
        for (let i = h + 1; i < e; i++) { if (p.kind === 'sub' ? (isH3(L[i]) || isSubB(L[i])) && subKey(String(L[i]).replace(/^\s*#{1,6}\s*/, '')) === ctx : isLn(L[i]) && bkKey(tHeadKey(L[i])) === ctx) { a = i + 1; break; } }
        if (a >= 0) { z = a; while (z < e && !isCut(L[z])) z++; }
      }
      const have = new Map(), seen = l => { const k = normNB(l); if (k) have.set(k, (have.get(k) || []).concat(l)); }; if (a >= 0) L.slice(a, z).forEach(seen);
      // 34.29：「言葉：」の行と、その下に並べた行（kids）に分ける。字下げした行と、「弱点：」だけの行の下の、言葉のない行
      const rows = []; let blk = '', top = null, open = false;
      for (const x of p.lines) {
        if (markLine(x)) { blk = x.trim(); if (!open) top = null; continue; }
        if (top && (I.has(top.x + '\u0001' + x) || (open && !KEY_ROW.test(x) && !/^(\||!\[\[|>|[※＊])/.test(x)))) { top.kids.push({ x, blk }); continue; }
        rows.push(top = { x, blk, kids: [] }); if (!KEY_ROW.test(x)) { top = null; open = false; } else open = plainLab(x) && !ONE_LAB.test(stripMarks(x));
      }
      const kidText = (r, k, pre) => { const mk = marksIn(k.x) ? '' : k.blk || marksIn(r.x) || dflt; return pre + k.x + (mk ? ' ' + mk : ''); };
      // 今ある行 at の下へ、並べた行を足す
      const putKids = (at, r) => {
        const wl = indW(L[at]), lab = plainLab(L[at]); let j = at + 1; for (; j < z; j++) { const t = L[j].trim(); if (!t || isCut(L[j])) break; if (indW(L[j]) >= wl + 2) continue; if (lab && !KEY_ROW.test(t) && !/^(\||!\[\[|>|[※＊])/.test(t)) continue; break; }
        const old = L.slice(at + 1, j), last = old.filter(l => !markLine(l)).pop(), pre = last ? last.match(/^[\s　]*(?:[-*・●•]\s+)?/)[0] : ' '.repeat(wl + 2) + '- ', add = [];
        for (const k of r.kids) {
          const key = normNB(k.x); if (!key) continue; res.moved.push({ ctx, text: key });
          const same = old.concat(add).filter(l => normNB(l) === key), t = kidText(r, k, pre); if (same.length && !again(k.x + ' ' + k.blk, same)) continue;
          // 前の版で、別の行の下に入ってしまった同じ行は、こちらへ移す
          for (let q = z - 1; q >= a; q--) if ((q < at || q >= j) && indW(L[q]) <= wl && normNB(L[q]) === key && marksIn(L[q]) === marksIn(t)) { let u = q - 1; while (u >= a && L[u].trim() && !KEY_ROW.test(L[u].trim()) && !isCut(L[u])) u--; if (u >= a && plainLab(L[u])) break; L.splice(q, 1); z--; if (q < at) { at--; j--; } res.n++; break; }
          add.push(t);
        }
        L.splice(j, 0, ...add); z += add.length; res.n += add.length; add.forEach(seen);
      };
      const put = [];
      for (const r of rows) {
        const x = r.x; blk = r.blk;
        if (r.kids.length) {
          const kk = keyOf(x), lab = plainLab(x), kx = normNB(x), hit = a < 0 ? [] : L.map((l, i) => i).filter(i => i >= a && i < z && KEY_ROW.test(L[i].trim()) && (lab ? keyOf(L[i]) === kk : normNB(L[i]) === kx)), at = hit.filter(i => plainLab(L[i])).pop() ?? hit.pop();
          if (at !== undefined) { res.moved.push({ ctx, text: kx }); putKids(at, r); continue; }
          if (lab) { res.moved.push({ ctx, text: kx }); if (put.length && kind(put[put.length - 1]) !== '-') put.push(''); put.push('- ' + stripMarks(x)); for (const k of r.kids) { res.moved.push({ ctx, text: normNB(k.x) }); put.push(kidText(r, k, '  - ')); } continue; }
        }
        const k = normNB(x); if (!k) continue;
        res.moved.push({ ctx, text: k });
        if (have.has(k) && !again(x + ' ' + blk, have.get(k))) continue;   // 34.29
        seen(x);
        let t = (B.has(x) && !/^(- |\||!\[\[)/.test(x) ? '- ' : '') + x;
        if (!/\{\{[^}]*\}\}/.test(x) && (blk || dflt) && !/^\|/.test(x)) t += ' ' + (blk || dflt);
        if (put.length && kind(put[put.length - 1]) !== kind(t)) put.push('');
        put.push(t); for (const k2 of r.kids) { res.moved.push({ ctx, text: normNB(k2.x) }); put.push(kidText(r, k2, '  - ')); }
      }
      if (!put.length) continue;
      res.n += put.filter(Boolean).length;
      const hm = marksIn(p.sub) || marksIn(put[0]) || dflt;
      let ins, blockLines;
      if (a >= 0) {   // 今ある欄の終わりへ
        ins = back(z, a);
        const prev = ins > a ? String(L[ins - 1]) : '';
        blockLines = (prev.trim() && kind(prev.trim()) !== kind(put[0]) ? [''] : []).concat(put);
      } else {   // 新しい小見出し・区切りの行を、見出しの終わりへ
        ins = back(e, h + 1);
        const starStyle = p.kind === 'sub' && !L.slice(h + 1, e).some(isH3) && L.slice(h + 1, e).some(isSubB);
        const headLine = p.kind === 'line' ? p.sub + (marksIn(p.sub) || !hm ? '' : ' ' + hm) : starStyle ? '**' + stripMarks(p.sub.replace(/^\*\*(.*)\*\*$/, '$1')) + '**' : '### ' + stripMarks(p.sub.replace(/^\*\*(.*)\*\*$/, '$1')) + (hm ? ' ' + hm : '');
        blockLines = (ins > h + 1 ? [''] : []).concat([headLine, ''], put);
      }
      if (ins < L.length && String(L[ins]).trim()) blockLines.push('');   // 次の行（小見出し・見出し）との間を空ける
      L.splice(ins, 0, ...blockLines);
    }
    if (res.n) entry.basic = L.join('\n');
    return res;
  }
  // 本文へ入れた行が、前の取り込みで追記に入っていたら、追記からは外す（同じ見出し・小見出しの下の行だけ）。空になった小見出し・見出し・追記も外す
  function dropNoteMoved(entry, moved) {
    if (!moved.length || !Array.isArray(entry.notes)) return 0;
    const kill = new Set(moved.map(m => m.ctx + '\u0001' + m.text)), isH = x => /^[▸▶►]/.test(x), isS = x => subHeadOf(x) !== null;
    let n = 0;
    entry.notes = entry.notes.map(nt => {
      const ls = String(nt.text || '').split('\n'); let hk = '', sk = '';
      const keep = ls.filter(l => { const t = l.trim(); if (isH(t)) { hk = bkKey(tHeadKey(t)); sk = ''; return true; } if (isS(t)) { sk = subKey(t); return true; } const k = normNB(t); return !(k && (kill.has((sk || hk) + '\u0001' + k))); });
      if (keep.length === ls.length) return nt;
      n += ls.length - keep.length;
      let out = keep;
      for (const test of [isS, isH]) {   // 空になった小見出し、それから空になった見出し
        const o2 = [];
        for (let i = 0; i < out.length; i++) {
          const t = out[i].trim();
          if (test(t)) { let j = i + 1; while (j < out.length && (markLine(out[j]) || !out[j].trim())) j++; if (j >= out.length || isH(out[j].trim()) || (test === isS && isS(out[j].trim()))) { i = j - 1; continue; } }
          o2.push(out[i]);
        }
        out = o2;
      }
      return Object.assign({}, nt, { text: out.join('\n') });
    }).filter(nt => String(nt.text || '').trim());
    return n;
  }
  // 34.22：前の版で追記の文として入っていた、同じ時点の関係・能力の行を、追記から外す（ページの欄へ移るので、2か所に残さない）
  function dropNoteAt(entry, lines, gone, ep) {
    let k = ''; const mv = lines.flatMap(x => { if (/^[▸▶►]/.test(x)) { k = bkKey(tHeadKey(x)); return []; } return gone.has(x) ? [{ ctx: k, text: normNB(x) }] : []; });
    if (!mv.length || !Array.isArray(entry.notes)) return 0;
    let n = 0; entry.notes = entry.notes.flatMap(x => { if ((Number(x.ep) || 0) !== ep) return [x]; const box = { notes: [x] }; n += dropNoteMoved(box, mv); return box.notes; }); return n;
  }
  // 34.22：「▸ スキル」「▸ 魔法」の下の行を除く。「風切り Lv1」を、その人の Lv と読まないように
  const offList = lines => { let on = false; return lines.filter(x => { if (/^[▸▶►]/.test(x)) { on = LIST_SEC.test(tHeadKey(x)); return true; } return !on; }); };
  // 「▸ 装備・所持品」の下のアイテムの小見出し（**[[名前]]**）→ { name, rank, mark }
  function pickItemSubs(lines, realH) {
    const out = []; let on = false, hmark = '', cur = null;
    for (const x of lines) {
      const hash = /^#{1,6}\s/.test(x);
      if (hash || /^[▸▶►]/.test(x)) { const k = bkKey(tHeadKey(x)); if (hash || !realH.size || realH.has(k)) { on = ITEM_SEC.test(k); hmark = marksIn(x); cur = null; } continue; }
      if (!on) continue;
      if (subHeadOf(x) !== null) { const name = subKey(x); cur = name && name.length <= 40 && !/[。、：:]/.test(name) ? { name, rank: '', mark: marksIn(x) || hmark } : null; if (cur) out.push(cur); continue; }
      if (!cur) continue;
      if (!cur.mark) cur.mark = marksIn(x);
      const m = noBullet(stripMarks(x)).match(/^(?:等級|ランク|レア度)\s*[：:]\s*([^。、（(\s]{1,12})/); if (m && !cur.rank) cur.rank = m[1];
    }
    return out;
  }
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
    try { return applyPlan0(parsed, opts); } finally { normMarks = x => x; labelOf = null; }   // 作品ごとの決まりを、ほかの呼び出しへ持ちこさない
  }
  function applyPlan0(parsed, opts) {
    const entries = JSON.parse(JSON.stringify(opts.existing || []));
    const ep = Number(opts.ep) || 0, ov = opts.overrides || {}, memoSkip = opts.memoSkip || new Set();
    normMarks = typeof opts.normMarks === 'function' ? opts.normMarks : (x => x); labelOf = typeof opts.labelOf === 'function' ? opts.labelOf : null;
    const created = [], updated = new Set(), warnings = [], cats = new Set(), notesAdded = [], replaced = [], wholeDone = new Map(), rpSecs = new Map();   // rpSecs（38.2）：見出しを選んで入れかえたページ → 見出し
    const newEntry = (name, category) => {
      const e = { id: opts.newId(), at: Date.now(), name, aliases: [], category: category || '未分類', groups: [], sections: [], basic: '', notes: [], rels: [], events: [] };
      entries.push(e); created.push(e); cats.add(e.category); return e;
    };
    let resolve = makeResolver(entries);
    // 関係の相手：今ある項目と、この取り込みで作る項目。「ギヨン」のような名だけでも、1人に決まればその人
    const relFind = (() => {
      const all = entries.concat((parsed.items || []).filter(it => !(ov[it.name] || {}).skip && !resolve(it.name)).map(it => ({ name: it.name, aliases: it.aliases || [] }))), rs = makeResolver(all);
      return name => { const k = String(name || '').trim(); if (!k) return null; const x = rs(k); if (x) return x.name; const hits = all.filter(e => String(e.name || '').split(/[・･\s]/).slice(1).includes(k)); return hits.length === 1 ? hits[0].name : null; };
    })();
    // 項目（人物・組織・場所・アイテム・用語）
    for (let it of parsed.items) {
      const o = ov[it.name] || {};
      if (o.skip) continue;
      let e = resolve(it.name);
      if (e && e.name !== it.name && !(e.aliases || []).includes(it.name) && String(e.name).split(/[・･\s]/)[0] !== it.name) e = null;
      if (!e) { e = newEntry(it.name, o.category || it.category || guessCategory(it.name)); resolve = makeResolver(entries); }
      for (const a of it.aliases || []) if (a && a !== e.name && !(e.aliases || []).includes(a)) { (e.aliases = e.aliases || []).push(a); if (!created.includes(e)) updated.add(e); }
      const isNew = created.includes(e), nid = () => 'n_' + Date.now() + Math.random().toString(36).slice(2, 7);
      if (!isNew && o.recat && o.category && o.category !== e.category) { e.category = o.category; cats.add(o.category); updated.add(e); }   // 30.9：取り込みの一覧で、今ある項目の種類を変えた
      const whole = !!opts.whole && !!it.full && !(opts.noWhole && opts.noWhole.has(e.name));   // 38.3：noWhole（前のファイルで置きかえたページ）。33：置きかえる。「【名前】」のまとまりがある項目だけ
      if (whole) {
        const w = wholeDone.get(e);
        if (w) { w.full += '\n\n' + it.full; e.basic = wholeBody(w.full, w.olds); }
        else {
          const olds = isNew ? [] : [e.basic].concat(opts.keepNotes ? [] : (e.notes || []).map(n => n.text));
          wholeDone.set(e, { full: it.full, olds });
          if (isNew) e.basic = it.full + '\n';
          else { replaceWhole(e, it, !!opts.keepNotes); updated.add(e); replaced.push(e.name); }
        }
      }
      if (!whole && !isNew && o.replace && o.replace.length) { const rp = replaceSecs(e, it, o.replace); if (rp.n) { it = rp.it; updated.add(e); rpSecs.set(e, new Set(o.replace.map(secKeyOf))); } }   // 32：選んだ見出しは、足さずに入れかえる
      if (!whole) {   // 34.28
        const r = putEnds(e, it.lines), js = (it.jobSecs || []).map(j => { const y = putEnds(e, j.lines, j.title); r.n += y.n; return y.lines === j.lines ? j : { ...j, lines: y.lines }; });
        it = { ...it, lines: r.lines, jobSecs: js }; if (r.n && !isNew) updated.add(e);
      }
      // まとめのページ（魔法・アイテム・モブなどを見出しで並べたページ）：見出しごとに、本文の同じ見出しへ（「##」と「- 」を残す）。見出しの前の文は、今までどおり
      let lines0 = whole ? [] : it.lines;
      if (!whole && (it.digest || (e.category || '') === 'まとめ')) {
        const dg = splitDigest(it.lines, it.bul);
        if (dg.secs.length) {
          lines0 = dg.intro;
          for (const sc of dg.secs) { if (!isNew && dropMovedLines(e, sc)) updated.add(e); if (addPostBody(e, sc, isNew ? 0 : ep) && !isNew) updated.add(e); }
          if ((e.category || '') !== 'まとめ') warnings.push('「' + e.name + '」は、見出しごとに使用者や説明を書いたページです。種類を「まとめ」にすると、見出しが小さい項目になります（今の種類：' + (e.category || '未分類') + '）');
        }
      }
      let rtRows = [];
      if (lines0.length && !it.digest && (e.category || '') === '人物') { const rt = pickRtLines(lines0); if (rt.rows.length) { rtRows = rt.rows; lines0 = rt.rest; } }   // 34.17：「▸ 攻略」
      let rmSecs = []; if (lines0.length && !it.digest && (e.category || '') === '人物') { const rm = pickRmLines(lines0); if (rm.secs.length) { rmSecs = rm.secs; lines0 = rm.rest; } }   // 34.24：「▸ ルート」
      if (lines0.length) {
        // かぎかっこのステータスの行は、書いたとおりの形でステータスの欄へ（追記・本文には入れない）
        // 人物の表は、見出しごと本文へ（追記に入れると、つながりにならないので）
        const ptb = pickPersonTables(lines0); for (const tb of ptb.tables) if (addPersonTable(e, tb, ep) && !isNew) updated.add(e);
        const ss = pickStatSec(ptb.rest);   // 「ステータス」の見出しの下：かぎかっこの行は名前を問わずステータスへ、「名前：値」の行もステータスへ
        const relPick = pickRelLines(itemLines(ss.lines), e.name, relFind), postPick = pickPostLines(relPick.rest, e.name, relFind, (e.category || '') === '人物', it.bul), its = postPick.rest;   // 「▸ 人間関係」の、相手が項目の行は、本文の「## ▸ 人間関係」へ
        const pk = pickStatBr(its, statKeysOf(e).concat(ss.keys)), brKeys = new Set(pk.groups.map(g => g.key)), hasBr = pk.groups.some(g => STAT_KEYS.includes(g.key));
        for (const x of ss.kv) brKeys.add(x.key);
        histGroups(e, pk, ss.hist);   // 30.9
        if (isNew) for (const g of pk.groups) { g.mark = ''; for (const b of g.body || []) b.mk = ''; }   // 新しい項目：はじめの値（今までの人と同じ形）
        if (addStatAll(e, pk, isNew ? 0 : ep, isNew) && !isNew) updated.add(e);
        if (addStatKv(e, ss.kv, ep, isNew, new Set(pk.groups.map(g => g.key))) && !isNew) updated.add(e);
        if (!isNew && dropNoteLines(e, pk.groups)) updated.add(e);
        if (!isNew && hasBr && dropAbilStats(e, ep)) updated.add(e);
        const isSubHead = x => x.length > 4 && x.startsWith('**') && x.endsWith('**') && x.indexOf('**', 2) === x.length - 2;   // 項目の中の小見出し（**…**）
        const markOnly = x => /^(\{\{[^}]*\}\}\s*)+$/.test(x);
        const all0 = pk.rest.map(x => String(x).trim()).filter((x, i, a) => x && !(x.length <= 2 && !/[。、]/.test(x) && (parsed.html ? !isLabLine(a[i - 1]) : !/[\p{L}\p{N}]/u.test(x)))).filter((x, i, a) => !(markOnly(x) && (i === a.length - 1 || /^[▸▶►]/.test(a[i + 1]) || markOnly(a[i + 1]))));
        let all = all0;
        if (!isNew && !it.digest && (e.category || '') !== 'まとめ' && e.name !== opts.bookTitle) {
          const realH = realHeads(lines0);
          // 本文に同じ見出しがある欄は、本文のその見出しの下へ（追記には入れない）
          const bs = pickBodySecs(e, all0, realH), moved = [];
          for (const sc of bs.secs) { const r = addBodySec(e, sc, ep, it.bul, it.ind); if (r.n) updated.add(e); moved.push(...r.moved); }
          if (dropNoteMoved(e, moved)) updated.add(e);
          all = nestSubs(bs.rest, realH);
          // 「装備・所持品」の下のアイテム：ステータスの欄にまだ名前がなければ、所持品の行として足す（装備しているかは、文からは決めない）
          if ((e.category || '') === '人物' && statKeysOf(e).length) {
            for (const im of pickItemSubs(all0, realH)) {
              if (String(e.basic || '').split('\n').some(l => /^\s*[\[［]/.test(l) && l.includes(im.name))) continue;
              const g = pickStatBr(['[所持品 - ' + im.name + (im.rank ? '-' + im.rank : '') + ']' + (im.mark ? ' ' + im.mark : '')], statKeysOf(e).concat(['所持品']));
              if (addStatBr(e, g.groups, ep)) updated.add(e);
            }
          }
        }
        const abil = all.filter(x => isAbilityLine(x, k => !!resolve(k)) && !(hasBr && isStatProse(x)));
        const RH = isNew ? realHeads(lines0) : new Set(), upper = (x, y) => RH.has(bkKey(tHeadKey(x))) && !RH.has(bkKey(tHeadKey(y)));   // 34.26：「## ▸ 作中での行跡」のすぐ下が「▸ 1〜3話」：上の見出しを残す
        const rest = all.filter(x => !abil.includes(x)).filter((x, i, a) => !(/^[▸▶►]/.test(x) && (i === a.length - 1 || (/^[▸▶►]/.test(a[i + 1]) && !upper(x, a[i + 1])))) || !(abil.length || relPick.rels.length || postPick.secs.length)).filter((x, i, a) => !(isSubHead(x) && (i === a.length - 1 || isSubHead(a[i + 1]) || /^[▸▶►]/.test(a[i + 1]))));   // 能力の行を抜いて空になった「▸ 見出し」は入れない
        if (isNew) {
          // 新しく作る項目：説明は本文へ（今までどおり）
          // 36.9：「取り込んだ説明」の箱にしない。書いたままの見出し（## ▸ 概要 など）で本文へ。「- 」の行は「- 」のまま。見出しのない書き方のときは、はじめの説明に
          // 36.12：「##」の見出しが1つもない書き方：「▸ 名前」の行を見出しに（話・章などの数のある行は、中の区切り）。「- 」のない短い行は「- 」の行に（概要・説明などの中の文はそのまま）
          if (rest.length) { const noH = !RH.size, Bs = new Set(it.bul || []);
            e.basic = putBodyParts(e.basic, bodyParts(rest, x => /^#{1,6}\s/.test(x) || (/^[▸▶►]/.test(x) && (noH ? !BOX_SUB.test(x) : RH.has(bkKey(tHeadKey(x))))), it.bul, it.ind,
              noH ? (x, cur) => Bs.has(x) || (!!cur && !BOX_PARA.test(tHeadKey(cur.head)) && (/^[^：:。]{1,20}[：:]\S/.test(x) || !/[。！？」）]$/.test(x))) : null)); }
          if (abil.length) addSectionLines(e, '能力', abil, 0);
        } else {
          // すでにある項目：説明は、取り込んだ時点の追記へ（本文の上にためない）。能力の行は「能力」の欄へ
          const inBody = new Set(String(e.basic || '').split('\n').map(l => normNB(l)).filter(Boolean)), rest2 = keepLab(rest, x => /^[▸▶►]/.test(x) || isSubHead(x) || !inBody.has(normNB(x)) || again(x, String(e.basic || '').split('\n').filter(l => normNB(l) === normNB(x))));   // 本文にもうある文（前に新しく作ったときの説明）は、追記に入れない
          if (rest2.length && addNote(e, rest2, ep, nid, opts.from, opts.fromOne)) { updated.add(e); notesAdded.push({ name: e.name, ep }); }
          if (abil.length && addSectionLines(e, '能力', abil, ep)) updated.add(e);
        }
        if (addStats(e, statsIn(rest.join('\n'), statKeysOf(e)).filter(s => !brKeys.has(s.key)), isNew ? 0 : ep) && !isNew) updated.add(e);
        for (const r of relPick.rels) if (addRelBody(e, r, isNew ? 0 : ep) && !isNew) updated.add(e);
        for (const sc of postPick.secs) { if (!isNew && dropMovedLines(e, sc)) updated.add(e); if (addPostBody(e, sc, isNew ? 0 : ep) && !isNew) updated.add(e); }   // 「▸ 人員・役職」「▸ 所属」の行は、本文の同じ見出しへ
      }
      if (rtRows.length && addRtBody(e, rtRows, ep) && !isNew) updated.add(e);
      for (const sc of rmSecs) if (addRmBody(e, sc, ep) && !isNew) updated.add(e);
      for (const js of whole ? [] : it.jobSecs || []) {
        // 30.6：前の版で追記に入った同じ行は、追記から外す（本文の見出しへ移るので、2か所に残さない）
        if (!isNew && dropMovedLines(e, { head: js.title, lines: js.lines.filter(l => !/^(\{\{[^}]*\}\}\s*)+$/.test(String(l).trim()) && !/^\s{0,3}#{1,6}\s/.test(String(l))).map(l => ({ orig: l })) })) updated.add(e);
        if (js.lines.length && mergeJobSec(e, js.title, js.lines) && !isNew) updated.add(e);
      }
      for (let n of it.notes || []) {
        if (whole && (n.bare || n.raw)) continue;   // 置きかえるときは、本文に書いたまま入っている
        let nep = ep, nfrom = opts.from || 0;
        if (n.tp) { const x = opts.epOf ? opts.epOf(n.tp) : 0; if (x) { nep = x; nfrom = opts.epOf(n.tp.start || n.tp, true) || 0; } else if (n.bare) n = { ...n, lines: ['**' + (n.tpText || n.tp.text) + '**', ...n.lines] }; if (!x) warnings.push('「' + it.name + '」の追記の時点（' + (n.tpText || n.tp.text) + '）が見つからないので、取り込む時点に入れました'); }
        if (!whole) { const r = putEnds(e, n.lines); if (r.n && !isNew) updated.add(e); if (r.lines !== n.lines) n = { ...n, lines: r.lines }; }   // 34.28
        if ((e.category || '') === '人物') { const rt = pickRtLines(n.lines); if (rt.rows.length) { if (addRtBody(e, rt.rows, nep) && !isNew) updated.add(e); n = { ...n, lines: rt.rest }; } const rm = pickRmLines(n.lines); if (rm.secs.length) { for (const sc of rm.secs) if (addRmBody(e, sc, nep) && !isNew) updated.add(e); n = { ...n, lines: rm.rest }; } }
        const ptn = pickPersonTables(n.lines); for (const tb of ptn.tables) if (addPersonTable(e, tb, nep) && !isNew) updated.add(e);
        const ssN = pickStatSec(ptn.rest);
        const linesN = itemLines(ssN.lines), relN = n.turn ? pickRelLines(linesN, e.name, relFind) : null, postN = relN ? pickPostLines(relN.rest, e.name, relFind, (e.category || '') === '人物', n.bul, true) : null;   // 34.21
        const pk = pickStatBr(postN ? postN.rest : linesN, statKeysOf(e).concat(ssN.keys)), brKeys = new Set(pk.groups.map(g => g.key));
        if (postN) {
          for (const r of relN.rels) if (addRelBody(e, r, nep) && !isNew) updated.add(e);
          for (const sc of postN.secs) { if (!isNew && dropMovedLines(e, sc)) updated.add(e); if (addPostBody(e, sc, nep) && !isNew) updated.add(e); }
          const hb = pk.groups.some(g => STAT_KEYS.includes(g.key)), ab = pk.rest.filter(x => isAbilityLine(x, k => !!resolve(k)) && !(hb && isStatProse(x)));
          if (ab.length) { pk.rest = pk.rest.filter(x => !ab.includes(x)); if (addSectionLines(e, '能力', ab, nep) && !isNew) updated.add(e); }
          const left = new Set(relN.rest), gone = new Set(linesN.filter(x => !left.has(x)).concat(ab)); if (!isNew && gone.size && dropNoteAt(e, linesN, gone, nep)) updated.add(e);
        }
        histGroups(e, pk, ssN.hist);   // 30.9
        if (addStatAll(e, pk, nep, isNew) && !isNew) updated.add(e);
        if (addStatKv(e, ssN.kv, nep, false, new Set(pk.groups.map(g => g.key))) && !isNew) updated.add(e);
        for (const x of ssN.kv) brKeys.add(x.key);
        if (dropNoteLines(e, pk.groups) && !isNew) updated.add(e);
        if (!isNew && pk.groups.some(g => STAT_KEYS.includes(g.key)) && dropAbilStats(e, nep)) updated.add(e);
        if (addNote(e, nestSubs(pk.rest, realHeads(n.lines)), nep, nid, nfrom, n.tp ? !n.tp.start : opts.fromOne)) { if (!isNew) updated.add(e); notesAdded.push({ name: e.name, ep: nep }); }
        if (addStats(e, statsIn(offList(pk.rest).join('\n'), statKeysOf(e)).filter(s => !brKeys.has(s.key)), nep) && !isNew) updated.add(e);
      }
    }
    // 関係（両方の項目に入れる）
    const skipped = new Set(Object.keys(ov).filter(k => ov[k] && ov[k].skip));
    for (const r of parsed.relations || []) {
      if (skipped.has(r.a) || skipped.has(r.b)) {
        const sa = skipped.has(r.a), a0 = resolve(r.a), b0 = resolve(r.b), hit = sa ? b0 : a0; if (sa && skipped.has(r.b)) continue;
        if (!(sa ? a0 : b0) && hit && addRelLine(hit, sa ? r.bLabel || r.label : r.label, sa ? r.a : r.b, r.note, ep, true) && !created.includes(hit)) updated.add(hit);
        continue;
      }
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
    {
      // 前の取り込みで、作品名の項目に入ってしまった行（人物の「人員・役職」「所属」など）：各ページへ入れたのと同じ行を消す
      const B0 = resolve(String(opts.bookTitle || '作品'));
      if (B0 && !created.includes(B0)) {
        const its = (parsed.items || []).filter(it => !(ov[it.name] || {}).skip && resolve(it.name) !== B0);
        const n = dropTitleStray(B0, its, new Set(['図', '伏線', 'ストーリーの進み具合'].concat(use.map(([t]) => String(t).replace(/^[▸▶►]\s*/, '').trim()))));
        if (n) { updated.add(B0); warnings.push('作品名の項目「' + B0.name + '」から、各ページへ入れたのと同じ行を ' + n + ' 行消しました（前の取り込みで入っていたもの）'); }
      }
    }
    if (use.length) {
      const title = String(opts.bookTitle || '作品');
      let B = resolve(title); if (!B) B = newEntry(title, '未分類');
      for (const [t, ls] of use) if (addSectionLines(B, t, ls, created.includes(B) ? 0 : ep) && !created.includes(B)) updated.add(B);
    }
    for (const e of new Set(created.concat(entries.filter(x => replaced.includes(x.name))))) { const t = inlineMarks(e.basic); if (t) e.basic = t.basic; }   // 38.2
    for (const [e, ks] of rpSecs) { const t = inlineMarks(e.basic, ks); if (t) e.basic = t.basic; }
    for (const e of new Set([...created, ...updated])) { const t = tidyHeads(e.basic, /人物|キャラ/.test(e.category || '')); if (t) e.basic = t.basic; }   // 36.11
    return { entries, created: created.map(e => e.name), updated: [...updated].map(e => e.name), warnings, cats: [...cats], notes: notesAdded, replaced };
  }

  // ---- 34.8：いらない項目を作らない。覚えたこと（mem）：{ no: [作らない名前], to: { 名前: 足す先の項目の名前（'' は、新しく作る） } }
  const NW_LABEL = /^(性別|年齢|身分|地位|立場|職業|役職|役割|所属|家族|家族構成|種族|出身|国籍|誕生日|身長|体重|外見|容姿|見た目|性格|人柄|特徴|能力|能力値|技能|特技|スキル|ステータス|レベル|称号|肩書き?|口調|口ぐせ|口癖|別名|別の呼び方|呼び名|名前|正体|目的|動機|過去|現在|未来|原作|現代|前世|今世|来世|伏線|謎|出来事|行跡|あらすじ|結末|登場人物|人物|組織|場所|用語|アイテム|世界観|種類|分類|説明|補足|時点|主人公|ヒロイン|ヒーロー|悪役|脇役|モブ|敵|味方|不明|未判明|なし)$/;
  const NW_PERSON = /(両親|父|母|父親|母親|お父さん|お母さん|兄|姉|弟|妹|兄弟|姉妹|夫|妻|夫婦|息子|娘|子ども|子供|祖父|祖母|祖父母|親戚|友人|友だち|友達|同僚|上司|部下|知人|恋人|店員|店主|医者|医師|使用人|召使い|侍女|侍女長|メイド|執事|護衛|兵士|騎士|御者|客|通行人|村人|町人|住民|家族|仲間|先生|教師|生徒|男性|女性|少年|少女|青年|老人|老婆|男の子|女の子|人物|人々|者たち|人たち)$/;
  const NW_WHO = /^(中年|初老|高齢|若い?|謎|見知らぬ|知らない|黒|白|赤|青|金髪|銀髪|黒髪|茶髪|仮面|フード|ある|その|この|あの|隣|近所|別|他|ほか|一人|1人|見習い|新人|年配|小柄|大柄)(の|い|な)?/;
  const NW_VER = /^(現在|今|現代|原作|本来|元|もと|若い?ころ|若い?頃|幼い?ころ|幼少期|過去|前世|憑依前|憑依後|回帰前|回帰後|転生前|転生後|ゲーム|小説)(版|中|内)?の?/;
  const NW_ROLE = /^(皇帝|皇后|皇太子|皇子|皇女|国王|王|王様|王妃|王太子|王子|王女|姫|公爵|侯爵|伯爵|子爵|男爵|公爵夫人|伯爵夫人|令嬢|貴族|司祭|神官|聖職者|商人|門番|衛兵|店主|主人|女将|村長|町長|団長|隊長|社長|部長|課長|先輩|後輩|師匠|弟子|神|悪魔|魔物|モンスター|怪物|司会|記者|運転手|看護師|警察|警官|刑事)(たち|ら)?$/;   // 関係の相手としてだけ出てきたときに外す（【皇帝】のように説明があるものは、外さない）
  const nwParts = n => String(n || '').replace(/[（(].*?[)）]/g, '').split(/[・･=＝\s]+/).filter(Boolean);
  // 見くらべ用：訳のゆれ（ヴァ・バ、のばす音、小さい字）をならした名前
  function nwFlat(n) {
    const V = { ァ: 'バ', ィ: 'ビ', ェ: 'ベ', ォ: 'ボ' }, S = { ァ: 'ア', ィ: 'イ', ゥ: 'ウ', ェ: 'エ', ォ: 'オ', ャ: 'ヤ', ュ: 'ユ', ョ: 'ヨ', ヮ: 'ワ' };
    return String(n || '').normalize('NFKC').replace(/ヴ([ァィェォ])/g, (m, a) => V[a]).replace(/ヴ/g, 'ブ').replace(/[ァィゥェォャュョヮ]/g, c => S[c]).replace(/[ー・\s=（）()ッ]/g, '').toLowerCase();
  }
  function nwDist(a, b) { let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } return p[b.length]; }
  // 項目にしなくてよさそうな名前なら、その理由。よければ ''。known(name) は、名前の分かっている項目（今ある項目と、この取り込みの項目）
  function weakName(name, known, rel) {
    const n = String(name || '').trim(), kn = typeof known === 'function' ? known : () => null;
    if (!n || /^[▸▶►#＃*・\-－—]/.test(n) || /^第?\s*[0-9０-９]+\s*(巻|章|話|部)/.test(n) || /^CHAPTER\s*\d/i.test(n)) return '見出しの言葉';
    if (NW_LABEL.test(n)) return '整理のための言葉';
    if (/…|\.{3}|「[^」]*$/.test(n) || (n.length >= 10 && /(は|が|を|に|で|と|です|ます|した|する|である)$/.test(n))) return '文のとちゅう';
    if (/([0-9０-９]+|[一二三四五六七八九十]|数|複数の?)\s*(人|名|匹|体)(たち|の.{0,8})?$/.test(n)) return '人数をまとめた名前';
    const v = n.match(NW_VER); if (v && n.length > v[0].length) { const k = kn(n.slice(v[0].length)); if (k || NW_LABEL.test(n.slice(v[0].length))) return k ? '「' + k + '」のページに書けるもの' : '整理のための言葉'; }
    const pm = n.match(NW_PERSON); if (pm) { const pre = n.slice(0, n.length - pm[0].length); if (!pre || /(の|な|い)$/.test(pre) || NW_WHO.test(pre)) return '名前のない人'; }
    if (rel && NW_ROLE.test(n)) return '名前のない人';
    if (/^.{0,8}(の|い|な|年)(男|女)$/.test(n) || /^(男|女)$/.test(n)) return '名前のない人';
    return '';
  }
  // 取り込む名前を、どの今ある項目（か、この取り込みの項目）に足すか。{ 名前: 足す先の名前 }。mem.to で覚えたものが先
  function guessTo(parsed, existing, mem) {
    const ex = existing || [], items = parsed.items || [], to = {}, mt = (mem && mem.to) || {}, has = new Set(ex.map(e => e.name)), inP = new Set(items.map(i => i.name)), exact = new Map(), dup = new Set();
    for (const e of ex) for (const n of [e.name].concat(e.aliases || [])) { const k = String(n || '').trim(); if (!k) continue; if (exact.has(k) && exact.get(k) !== e) dup.add(k); else exact.set(k, e); }
    const pool = ex.map(e => e.name).concat(items.map(i => i.name).filter(n => !has.has(n)));
    const byPart = n => { const h = pool.filter(x => x !== n && nwParts(x).length > 1 && nwParts(x).includes(n)), w = h.filter(x => !/[（(]/.test(x)); return h.length === 1 ? h[0] : w.length === 1 ? w[0] : null; };
    const names = items.map(i => i.name), seen = new Set(names); for (const r of parsed.relations || []) for (const n of [r.a, r.b]) if (n && !seen.has(n)) { seen.add(n); names.push(n); }
    for (const n of names) {
      if (exact.has(n)) continue;
      if (Object.prototype.hasOwnProperty.call(mt, n)) { if (mt[n] && has.has(mt[n])) { to[n] = mt[n]; continue; } if (mt[n] === '') continue; }
      const it = items.find(i => i.name === n), al = it ? it.aliases || [] : [];
      // 別の呼び方が、今ある項目1つだけに当たる（種類がちがうもの・その項目もこの取り込みにあるものは、合わせない）
      const hit = new Set(); for (const a of al) if (a.length > 1 && exact.has(a) && !dup.has(a)) hit.add(exact.get(a));
      if (hit.size === 1) { const e = [...hit][0]; if (!inP.has(e.name) && !(it.category && e.category && e.category !== '未分類' && it.category !== e.category)) { to[n] = e.name; continue; } }
      const bp = nwParts(n).length === 1 && n.length > 1 ? byPart(n) : null; if (bp && !(it && it.category && it.category !== '人物')) { to[n] = bp; continue; }
      const v = n.match(NW_VER); if (v && n.length > v[0].length) {
        const r = n.slice(v[0].length), t = exact.has(r) && !dup.has(r) ? exact.get(r).name : inP.has(r) ? r : byPart(r), tag = v[1];
        const sib = t && pool.find(x => x !== n && x.startsWith(t) && new RegExp('[（(].*' + tag).test(x.slice(t.length)));
        if (sib) to[n] = sib; else if (t && /^(現在|今)$/.test(tag)) to[n] = t;
      }
    }
    for (const n in to) { let t = to[n], k = 0; while (to[t] && k++ < 5) t = to[t]; if (t === n) delete to[n]; else to[n] = t; }
    return to;
  }
  // 今ある項目の中で、名前がよく似ているもの（訳のゆれ）。なければ null
  function nearName(name, existing) {
    const a = nwFlat(name); if (a.length < 3) return null; let best = null, bd = 99;
    for (const e of existing || []) for (const n of [e.name].concat(e.aliases || [])) {
      const b = nwFlat(n); if (b.length < 3 || n === name) continue;
      const d = nwDist(a, b), lim = Math.max(a.length, b.length) >= 7 ? 2 : 1;
      if (d <= lim && d < Math.min(a.length, b.length) / 2 && /[ァ-ヶ]/.test(name + '') === /[ァ-ヶ]/.test(n + '') && (a[0] === b[0]) && d < bd) { bd = d; best = e.name; }
    }
    return best;
  }
  // 名前をまとめて読みかえた写しを返す（項目の名前・関係の相手・本文の [[名前]]）。同じ名前になった項目は1つに合わせる
  function renameItems(parsed, to) {
    const ks = Object.keys(to || {}).filter(k => to[k] && to[k] !== k); if (!ks.length) return parsed;
    const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), rx = ks.map(k => [new RegExp('\\[\\[' + esc(k) + '(?=\\]\\]|\\|)', 'g'), '[[' + to[k], new RegExp('^(\\s*[-*・●]\\s*[^：:\\n]{1,20}[：:]\\s*)' + esc(k) + '(?=\\s*($|[（(]))', 'gm'), to[k]]);
    const tx = s => { for (const [a, b, c, d] of rx) s = s.replace(a, () => b).replace(c, (m, x) => x + d); return s; };
    const deep = v => typeof v === 'string' ? tx(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v;
    const o = Object.assign({}, parsed), by = new Map();
    for (const k of ['synopsis', 'synopses', 'memo', 'foreshadow', 'progress', 'rawTop', 'fullTop', 'alt']) if (o[k] != null && k !== 'alt') o[k] = deep(o[k]);
    o.relations = (parsed.relations || []).map(r => Object.assign({}, deep(r), { a: to[r.a] || r.a, b: to[r.b] || r.b })).filter(r => r.a !== r.b);
    o.items = [];
    for (const it0 of parsed.items || []) {
      const it = Object.assign(deep(it0), { name: to[it0.name] || it0.name }); it.aliases = (it0.aliases || []).filter(a => a !== it.name);
      if (it0.name !== it.name) it.from = [it0.name];
      const p = by.get(it.name); if (!p) { by.set(it.name, it); o.items.push(it); continue; }
      for (const k in it) { if (Array.isArray(it[k])) p[k] = (p[k] || []).concat(k === 'aliases' ? it[k].filter(a => !(p[k] || []).includes(a)) : it[k]); else if (k === 'full' && it.full) p.full = p.full ? p.full + '\n\n' + it.full : it.full; else if (p[k] == null) p[k] = it[k]; }
    }
    return o;
  }
  // AI に渡す、名前の一覧（今ある項目・作らない名前）
  function namesForAi(existing, mem, title) {
    const by = new Map(); for (const e of existing || []) { const c = e.category || '未分類'; if (!by.has(c)) by.set(c, []); by.get(c).push(e); }
    const L = ['今ある項目の名前の一覧' + (title ? '（' + title + '）' : ''), 'この名前の人や物は、新しい項目にしないで、ここに書いた名前のとおりに書いてください。'];
    for (const [c, es] of by) { L.push('', '■' + c); for (const e of es) { const al = (e.aliases || []).filter(a => a && a !== e.name); L.push('- ' + e.name + (al.length ? '（別の呼び方：' + al.join('、') + '）' : '')); } }
    const mt = (mem && mem.to) || {}, has = new Set((existing || []).map(e => e.name)), tos = Object.keys(mt).filter(k => mt[k] && has.has(mt[k]));
    if (tos.length) { L.push('', '■読みかえる名前（左の名前は使わず、右の名前で書く）'); for (const k of tos) L.push('- ' + k + ' → ' + mt[k]); }
    const no = ((mem && mem.no) || []).filter(n => !has.has(n) && !/^(見出しの言葉|文のとちゅう)$/.test(weakName(n)));
    if (no.length) { L.push('', '作らない名前の一覧', 'この名前は、項目にしないでください。書くことがあれば、関わりのある項目のページの中に書いてください。'); for (const n of no) L.push('- ' + n); }
    return L.join('\n') + '\n';
  }

  // 取り込む前の一覧（新規か更新か）。mem があれば、はじめから外しておく理由（off）と、似た名前の今ある項目（near）も付ける
  function previewItems(parsed, existing, mem) {
    const resolve = makeResolver(existing || []);
    const rows = parsed.items.map(it => {
      const e = resolve(it.name), hit = e && (e.name === it.name || (e.aliases || []).includes(it.name) || String(e.name).split(/[・･\s]/)[0] === it.name);
      return { name: it.name, category: (hit ? e.category : null) || it.category || guessCategory(it.name), isNew: !hit, lines: it.lines.length, notes: (it.notes || []).filter(n => n.lines.length).map(n => n.tpText || (n.tp && n.tp.text) || ''), noteTps: (it.notes || []).filter(n => n.lines.length).map(n => n.tp || null) };
    });
    // 関係の相手で、項目がまだないもの（「両親」「皇帝」など）も、一覧に出して外せるようにする
    const kn = new Map(); for (const e of (existing || []).concat(parsed.items.map(i => ({ name: i.name, aliases: i.aliases || [] })))) if (e && e.name && !kn.has(e.name)) kn.set(e.name, e);   // 同じ名前は1つに（名だけの呼び方を、1人に決められるように）
    const known = makeResolver([...kn.values()]);
    const seen = new Set(rows.map(r => r.name));
    for (const r of parsed.relations || []) for (const n of [r.a, r.b]) { if (!n || seen.has(n) || known(n)) continue; seen.add(n); rows.push({ name: n, category: '人物', isNew: true, rel: true, lines: 0 }); }
    if (mem !== undefined) {
      const no = new Set((mem && mem.no) || []), all = (existing || []).concat(parsed.items.map(i => ({ name: i.name, aliases: i.aliases || [] }))), rs = makeResolver([...new Map(all.map(e => [e.name, e])).values()]);
      const knows = self => n => { const x = rs(n); if (x && x.name !== self) return x.name; const h = all.filter(e => e.name !== self && nwParts(e.name).length > 1 && nwParts(e.name).includes(n)); return h.length ? h[0].name : null; };
      for (const r of rows) {
        const it = parsed.items.find(i => i.name === r.name); r.from = (it && it.from) || null;
        if (!r.isNew) continue;
        const w = weakName(r.name, knows(r.name), r.rel), same = it && (it.lines || []).some(l => /同一人物/.test(l));   // 「同一人物」と書いてあるページは、わざと分けたもの
        r.off = no.has(r.name) ? '前に外した名前' : same ? '' : w || (it && !it.lines.length && !(it.notes || []).some(n => n.lines.length) && !(it.jobSecs || []).length && !(parsed.relations || []).some(q => q.a === it.name || q.b === it.name) ? '説明がない' : '');
        r.near = nearName(r.name, existing);
      }
    }
    return rows;
  }
  // 「【名前】」のない文を、選んだページ（name）に入れる：作品名の項目に入れるはずだった見出しと行を、その項目の行にする（skip の見出しは入れない）
  function memoToItem(parsed, name, skip) {
    skip = skip || new Set();
    const use = (parsed.memo || []).filter(m => !skip.has(m.title || 'メモ')), lines = [], notes = []; let nc = null;
    const open = h => { if (!h || !h.tp) return false; nc = { tp: h.tp, tpText: h.tpText, lines: h.text ? [h.text] : [], raw: true }; notes.push(nc); return true; };
    for (const m of use) {
      const t = String(m.title || '').replace(/^[▸▶►]\s*/, '').trim(); if (t && !open(noteHead(t) || timeHead(t))) { nc = null; lines.push('## ▸ ' + t); }
      for (const l of m.lines) if (!open(noteHead(l))) (nc ? nc.lines : lines).push(l);
    }
    if (!lines.length && !notes.length) return parsed;
    const items = (parsed.items || []).slice(), it = items.find(x => x.name === name);
    const raws = (parsed.rawTop || []).filter(r => !skip.has(r.title) && !skip.has('▸ ' + r.title));
    const full = dropHeads(parsed.fullTop || '', skip);
    if (it) { const i = items.indexOf(it); items[i] = Object.assign({}, it, { lines: it.lines.concat(lines), notes: (it.notes || []).concat(notes), rawSecs: (it.rawSecs || []).concat(raws), full: it.full || full }); }
    else items.push({ name, category: null, lines, aliases: [], pri: 2, notes, rawSecs: raws, full });
    return Object.assign({}, parsed, { items, memo: (parsed.memo || []).filter(m => !use.includes(m)) });
  }
  // 38.3：何個ものファイルの読み取り結果を、確かめる画面で見せる1つにまとめる（入れるのは、ファイルごと）。同じ名前の項目は1つに。srcs：どのファイルにあったか（list の番号）、_k：図やあらすじの持ち主
  function mergeParsed(list) {
    const o = { items: [], relations: [], memo: [], foreshadow: [], progress: [], rawTop: [], fullTop: '', synopsis: { sub: '', story: [], points: [] }, synopses: [], figures: [], routes: [], zipImgs: [], zipSums: [], zipPins: [], images: [] }, by = new Map(), rel = new Set();
    list.forEach((p, i) => {
      if (!p) return; const own = x => Object.assign({}, x, { _k: i });
      for (const it of p.items || []) {
        const q = by.get(it.name); if (!q) { const c = Object.assign({}, it, { srcs: [i] }); by.set(it.name, c); o.items.push(c); continue; }
        if (!q.srcs.includes(i)) q.srcs.push(i);
        for (const k in it) { if (Array.isArray(it[k])) q[k] = (q[k] || []).concat(k === 'aliases' || k === 'from' ? it[k].filter(a => !(q[k] || []).includes(a)) : it[k]); else if (k === 'full' && it.full) q.full = q.full ? q.full + '\n\n' + it.full : it.full; else if (q[k] == null) q[k] = it[k]; }
      }
      for (const r of p.relations || []) { const k = [r.a, r.b, r.label].join('|'); if (!rel.has(k)) { rel.add(k); o.relations.push(r); } }
      for (const k of ['memo', 'foreshadow', 'progress', 'rawTop', 'synopses', 'routes', 'zipPins']) o[k].push(...(p[k] || []));
      for (const k of ['figures', 'zipImgs', 'zipSums']) o[k].push(...(p[k] || []).map(own));
      if (p.fullTop) o.fullTop += (o.fullTop ? '\n\n' : '') + p.fullTop;
      const s = p.synopsis || {}; if (s.sub) o.synopsis.sub = o.synopsis.sub || s.sub; o.synopsis.story.push(...(s.story || [])); o.synopsis.points.push(...(s.points || []));
    });
    return o;
  }
  function memoTitles(parsed) {
    const t = [];
    if ((parsed.foreshadow || []).length) t.push(['伏線', parsed.foreshadow.length]);
    if ((parsed.progress || []).length) t.push(['ストーリーの進み具合', parsed.progress.length]);
    for (const m of parsed.memo || []) { const k = m.title || 'メモ'; const x = t.find(y => y[0] === k); if (x) x[1] += m.lines.length; else t.push([k, m.lines.length]); }
    return t;
  }

  // 読み込み：ファイルの種類（拡張子）と中身から、読み取り方を選ぶ
  async function readFile(file, pick) {
    const name = String(file && file.name || '').toLowerCase();
    if (name.endsWith('.zip')) return readZip(await file.arrayBuffer(), typeof pick === 'string' ? pick : '');
    if (name.endsWith('.docx')) { const r = await docxRead(await file.arrayBuffer()), p = parseText(r.text); p.images = r.images; return p; }
    return readText(await file.text(), name);
  }
  // ZIP：Wiki の文書（HTML → Word → JSON → そのほかの文章）を読み、図・画像と、あらすじの文書（summary.md など）は別に持つ
  // ---- SVG の図から、地図のピンを置く場所を読む ----
  // 図の名前が、配置図・地図らしいか（取り込みの画面で、最初からチェックを入れる）
  const MAP_NAME = /配置図|間取り|見取り?図|平面図|フロア|地図|マップ|\bmap\b|floor\s*plan/i;
  function isMapName(name) { return MAP_NAME.test(String(name || '')); }
  // 「3巻CHAPTER1_パランギルドハウス」→「パランギルドハウス」（前が時点のときだけ外す）
  function figTitle(name) {
    const n = String(name || '').trim(), m = n.match(/^(.{1,24}?)[_＿]\s*(.+)$/);
    return m && /巻|話|章|chapter|ch\.?\s*\d|vol/i.test(m[1]) && /\d|[０-９一二三四五六七八九十]/.test(m[1]) ? m[2].trim() : n;
  }
  const svgDec = t => String(t).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const svgNum = (v, whole) => { const m = String(v == null ? '' : v).trim().match(/^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)\s*(%|px|em)?/i); if (!m) return null; const n = Number(m[1]); return m[2] === '%' ? n / 100 * (whole || 0) : n; };
  // transform の書き方（translate・scale・matrix）を、行列 [a,b,c,d,e,f] に。回転などは null（その下の文字や箱は、見ない）
  function svgMat(t) {
    let M = [1, 0, 0, 1, 0, 0]; const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g; let m;
    while ((m = re.exec(String(t || '')))) {
      const a = m[2].split(/[\s,]+/).filter(Boolean).map(Number); if (a.some(x => !isFinite(x))) return null; let N;
      if (m[1] === 'translate') N = [1, 0, 0, 1, a[0] || 0, a[1] || 0];
      else if (m[1] === 'scale') N = [a[0], 0, 0, a.length > 1 ? a[1] : a[0], 0, 0];
      else if (m[1] === 'matrix' && a.length === 6) N = a;
      else return null;
      M = svgMul(M, N);
    }
    return M;
  }
  const svgMul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
  const svgPt = (M, x, y) => [M[0] * x + M[2] * y + M[4], M[1] * x + M[3] * y + M[5]];
  // SVG の文字 → { w, h, texts: [{ t, x, y, size, anchor }], rects: [{ x, y, w, h }] }（位置は、絵の左上から 0〜1）。読めなければ null
  function svgLayout(svg) {
    const src = String(svg || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[^>]*>/gi, '');
    const re = /<(\/?)([A-Za-z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/g, SKIP = /^(defs|style|script|symbol|clipPath|mask|pattern|marker|title|desc|metadata|foreignObject|filter|linearGradient|radialGradient)$/;
    const attrs = a => { const o = {}, r = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g; let m; while ((m = r.exec(a))) o[m[1]] = svgDec(m[2] != null ? m[2] : m[3]); return o; };
    const sizeOf = (a, cur) => { const st = (String(a.style || '').match(/font-size\s*:\s*([^;]+)/) || [])[1]; const v = svgNum(a['font-size'] != null ? a['font-size'] : st); return v != null ? v : cur; };
    let vb = null, skip = 0, T = null, m;
    const stack = [{ M: [1, 0, 0, 1, 0, 0], size: 16, anchor: 'start' }], texts = [], rects = [];
    const top = () => stack[stack.length - 1];
    const flush = () => { if (!T || !T.cur) return; const t = T.cur.t.replace(/\s+/g, ' ').trim(); if (t && T.cur.M) { const p = svgPt(T.cur.M, T.cur.x, T.cur.y); texts.push({ t, x: p[0], y: p[1], size: T.cur.size * Math.abs(T.cur.M[3] || 1), anchor: T.cur.anchor }); } T.cur = null; };
    while ((m = re.exec(src))) {
      if (m[4] != null) { if (!skip && T && T.cur) T.cur.t += svgDec(m[4]); continue; }
      const close = !!m[1], name = m[2].replace(/^svg:/, ''), self = /\/\s*$/.test(m[3]);
      if (skip) { if (SKIP.test(name) && !self) skip += close ? -1 : 1; continue; }
      if (close) {
        if (name === 'text') { flush(); T = null; }
        else if (name === 'tspan' && T && T.tsPos) { flush(); T.cur = { t: '', x: T.x, y: T.y, M: T.M, size: T.size, anchor: T.anchor }; T.tsPos = false; }
        if (name === 'g' || name === 'svg' || name === 'a' || name === 'text') { if (stack.length > 1) stack.pop(); }
        continue;
      }
      if (SKIP.test(name)) { if (!self) skip = 1; continue; }
      const a = attrs(m[3]), P = top();
      const own = a.transform != null ? svgMat(a.transform) : [1, 0, 0, 1, 0, 0], M = P.M && own ? svgMul(P.M, own) : null;
      if (name === 'svg' && !vb) {
        const v = String(a.viewBox || '').trim().split(/[\s,]+/).map(Number);
        if (v.length === 4 && v.every(isFinite) && v[2] > 0 && v[3] > 0) vb = { x: v[0], y: v[1], w: v[2], h: v[3] };
        else { const w = svgNum(a.width), h = svgNum(a.height); if (w > 0 && h > 0 && !/%/.test(String(a.width) + a.height)) vb = { x: 0, y: 0, w, h }; }
        if (!vb) return null;
      }
      if (!vb) continue;
      const ctx = { M, size: sizeOf(a, P.size), anchor: a['text-anchor'] || (String(a.style || '').match(/text-anchor\s*:\s*(\w+)/) || [])[1] || P.anchor };
      if (name === 'rect' && M) {
        const x = svgNum(a.x, vb.w) || 0, y = svgNum(a.y, vb.h) || 0, w = svgNum(a.width, vb.w), h = svgNum(a.height, vb.h);
        if (w > 0 && h > 0) { const p = svgPt(M, x, y), q = svgPt(M, x + w, y + h); rects.push({ x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), w: Math.abs(q[0] - p[0]), h: Math.abs(q[1] - p[1]) }); }
      } else if (name === 'text') {
        const x = svgNum(String(a.x || '0').split(/[\s,]+/)[0]) || 0, y = svgNum(String(a.y || '0').split(/[\s,]+/)[0]) || 0;
        T = { x, y, M, size: ctx.size, anchor: ctx.anchor, cur: null };
        T.cur = { t: '', x, y, M, size: ctx.size, anchor: ctx.anchor };
        if (self) { T = null; continue; }
      } else if (name === 'tspan' && T) {
        // 自分の x・y・dy があれば、別の行。なければ、同じ行の続き
        const hasPos = a.x != null || a.y != null || a.dy != null; T.tsPos = hasPos;
        const sz = sizeOf(a, T.size);
        if (hasPos) {
          const keep = T.cur && !T.cur.t.trim() ? null : T.cur; if (keep) flush();
          const dy = a.dy != null ? (/em\s*$/.test(a.dy) ? (svgNum(a.dy) || 0) * sz : (svgNum(a.dy) || 0)) : 0;
          const nx = a.x != null ? (svgNum(String(a.x).split(/[\s,]+/)[0]) || 0) : T.x, ny = (a.y != null ? (svgNum(String(a.y).split(/[\s,]+/)[0]) || 0) : T.y) + dy;
          T.x = nx; T.y = ny; T.cur = { t: '', x: nx, y: ny, M: T.M, size: sz, anchor: a['text-anchor'] || T.anchor };
        } else if (!T.cur) T.cur = { t: '', x: T.x, y: T.y, M: T.M, size: sz, anchor: T.anchor };
        continue;
      }
      if ((name === 'g' || name === 'svg' || name === 'a' || name === 'text') && !self) stack.push(ctx);
    }
    if (!vb) return null;
    const nx = v => (v - vb.x) / vb.w, ny = v => (v - vb.y) / vb.h;
    return { w: vb.w, h: vb.h, texts: texts.map(t => ({ t: t.t, x: nx(t.x), y: ny(t.y), size: t.size / vb.h, anchor: t.anchor })), rects: rects.map(r => ({ x: nx(r.x), y: ny(r.y), w: r.w / vb.w, h: r.h / vb.h })) };
  }
  // 図の中の文字 → 項目（名前・別名がそのまま。人は「・」で分けた片方、場所や組織は名前の終わり、が1つだけ合うとき）
  function figResolver(entries, opts) {
    const o = opts || {}, skip = new Set(o.skip || []), K = v => String(v || '').replace(/[\s　]+/g, '').replace(/^[「『【\[［（(]+|[」』】\]］）)]+$/g, '');
    const es = (entries || []).filter(e => e && e.name && !skip.has(e.id) && e.name !== o.bookTitle && (e.category || '') !== 'まとめ');
    const exact = new Map(); for (const e of es) for (const n of [e.name].concat(e.aliases || [])) { const k = K(n); if (k && !exact.has(k)) exact.set(k, e); }
    return text => {
      const k = K(text); if (!k) return null;
      if (exact.has(k)) return exact.get(k);
      if (k.length < 2) return null;
      const ppl = es.filter(e => (e.category || '') === '人物' && String(e.name).split(/[・･\s　]+/).length > 1 && String(e.name).split(/[・･\s　]+/).some(p => K(p) === k));
      if (ppl.length === 1) return ppl[0];
      if (ppl.length || k.length < 3) return null;
      const tail = es.filter(e => (e.category || '') !== '人物' && K(e.name).length > k.length && K(e.name).endsWith(k));
      return tail.length === 1 ? tail[0] : null;
    };
  }
  // 図の名前から「どの場所の地図か」（名前に入っている、場所か組織の項目。いちばん長い名前）。なければ null
  function figPlace(name, entries, bookTitle) {
    const n = figTitle(name).replace(/[\s　]+/g, ''); let best = null, bl = 0;
    for (const e of entries || []) {
      if (!e || !e.name || e.name === bookTitle || !/^(場所|組織)$/.test(e.category || '')) continue;
      for (const v of [e.name].concat(e.aliases || [])) { const k = String(v || '').replace(/[\s　]+/g, ''); if (k.length >= 2 && n.includes(k) && (k.length > bl || (k.length === bl && best && best.category !== '場所' && e.category === '場所'))) { best = e; bl = k.length; } }
    }
    return best;
  }
  // 箱の文字が項目の名前と合う箱に、ピンを置く場所 → [{ to, name, x, y }]（x・y は 0〜1。同じ項目は、最初の1つだけ）
  function svgPins(lay, entries, opts) {
    if (!lay || !(lay.texts || []).length) return [];
    const res = figResolver(entries, opts), seen = new Set(), hits = [];
    const boxOf = t => { let b = null; for (const r of lay.rects) { if (r.w * r.h > 0.5 || r.w < 0.03 || r.h < 0.03) continue; if (t.x >= r.x && t.x <= r.x + r.w && t.y >= r.y && t.y <= r.y + r.h && (!b || r.w * r.h < b.w * b.h)) b = r; } return b; };
    for (const t of lay.texts) { const e = res(t.t); if (!e || seen.has(e.id)) continue; seen.add(e.id); hits.push({ e, t, box: boxOf(t) }); }
    const cl = v => Math.min(0.99, Math.max(0.01, v)), r4 = v => Number(cl(v).toFixed(4));
    return hits.map(h => {
      const alone = h.box && hits.filter(x => x.box === h.box).length === 1;
      // 箱に名前が1つなら、箱の下のふち寄りのまん中（文字にかぶらないように）。そうでなければ、その文字の左（まん中そろえなら上）
      const x = alone ? h.box.x + h.box.w / 2 : h.t.anchor === 'middle' ? h.t.x : h.t.anchor === 'end' ? h.t.x + h.t.size * 0.7 * (lay.h / lay.w) : h.t.x - h.t.size * 0.7 * (lay.h / lay.w);
      const y = alone ? h.box.y + h.box.h * 0.86 : h.t.anchor === 'middle' ? h.t.y - h.t.size * 1.3 : h.t.y - h.t.size * 0.35;
      return { to: h.e.id, name: h.e.name, x: r4(x), y: r4(y) };
    });
  }

  // ---- ピンの場所のファイル（pins.txt・地図ピン.txt など）----
  //   1行に「図の名前｜項目の名前｜左から何％｜上から何％」。図の名前を見出し（■・#・【】）に書いて、下に「項目の名前｜左｜上」を並べてもよい
  const isPinDoc = d => /^(map[-_ ]?)?pins?$|^(地図)?の?ピン(の場所)?$/i.test(String(d.base || '').trim()) && /^(txt|md|markdown)$/.test(d.ext);
  function parsePinDoc(text) {
    const out = []; let fig = '';
    const num = v => { const m = String(v || '').replace(/[０-９．％]/g, c => c === '．' ? '.' : c === '％' ? '%' : String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).match(/(\d+(?:\.\d+)?)\s*(%)?/); if (!m) return null; const n = Number(m[1]); return m[2] || n > 1 ? n / 100 : n; };
    const clean = v => String(v || '').replace(/^\s*[-・*＊]\s+/, '').replace(/^\[\[|\]\]$/g, '').replace(/^!\[\[|\]\]$/g, '').replace(/\.(svg|png|webp|jpe?g|gif)$/i, '').trim();
    for (const raw of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
      const l = raw.trim(); if (!l) continue;
      const h = l.match(/^(?:#{1,6}\s+|[■◆●▼▸▶►]\s*|図\s*[:：]\s*)(.+)$/) || l.match(/^【(.+)】$/);
      if (h && !/[|｜\t]/.test(l)) { fig = clean(h[1]); continue; }
      const f = l.replace(/^\s*[-・*＊]\s+/, '').split(/\s*[|｜\t]\s*/).map(x => x.trim()).filter(x => x !== '');
      if (f.length < 3 || /^[-:\s]+$/.test(f.join(''))) continue;
      const y = num(f[f.length - 1]), x = num(f[f.length - 2]); if (x == null || y == null || x < 0 || x > 1 || y < 0 || y > 1) continue;
      const name = clean(f[f.length - 3]), fg = f.length >= 4 ? clean(f[f.length - 4]) : fig;
      if (!name || !fg) continue;
      out.push({ fig: fg, name, x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) });
    }
    return out;
  }
  // ピンの行が、どの図のものか（名前がそのまま・時点を外した名前が同じ・片方がもう片方を含む、が1つだけ）
  function pinFigOf(figName, names) {
    const K = v => String(v || '').replace(/[\s　]+/g, ''), k = K(figName), kt = K(figTitle(figName)); if (!k) return null;
    const eq = names.filter(n => K(n) === k); if (eq.length) return eq[0];
    const tl = names.filter(n => K(figTitle(n)) === kt || K(figTitle(n)) === k || K(n) === kt); if (tl.length === 1) return tl[0];
    const inc = names.filter(n => kt.length >= 2 && (K(n).includes(kt) || (K(figTitle(n)).length >= 2 && kt.includes(K(figTitle(n)))))); return inc.length === 1 ? inc[0] : null;
  }
  // その図のピン → [{ to, name, x, y }]（項目の名前と合えばつなぐ。合わなければ、名前だけのピン。同じ名前は最初の1つ）
  function docPins(zipPins, figName, names, entries, opts) {
    const res = figResolver(entries, opts), seen = new Set(), out = [];
    for (const p of zipPins || []) {
      if (pinFigOf(p.fig, names) !== figName) continue;
      const e = res(p.name), key = e ? 'e:' + e.id : 'n:' + p.name; if (seen.has(key)) continue; seen.add(key);
      out.push({ to: e ? e.id : '', name: e ? e.name : p.name, x: Math.min(0.99, Math.max(0.01, p.x)), y: Math.min(0.99, Math.max(0.01, p.y)) });
    }
    return out;
  }

  // 38.9：照合メモ・試験や検品の記録（Wiki の文ではない）・確定版・読書解説の見分け
  const DOC_META = /review|照合|試験|検品|監査|audit/i, DOC_VIEW = /view[ _-]?only|preview|閲覧|見る用|プレビュー/i, DOC_FINAL = /(?:^|[^a-z])final(?:[^a-z]|$)|(?:^|[^未不])確定|最終版|完成版/i;
  const docFinal = b => DOC_FINAL.test(String(b || ''));
  // 名前の範囲（wiki_delta__range-ep-0011--ep-0020__r0001 → range-ep-0011--ep-0020）。この形でなければ ''
  const docUnit = b => { const s = String(b || '').split('__'); return s.length >= 2 && /^(range-|vol-?\d|ch-?\d|ep-?\d)/i.test(s[1]) ? s[1].toLowerCase() : ''; };
  // 外すわけ（名前だけで決める）。なければ ''。old：旧・控えなども見る（ZIP の中）
  const docWhy = (b, old) => { b = String(b || ''); return DOC_VIEW.test(b) && old ? '閲覧用' : DOC_META.test(b) ? (/試験|検品/.test(b) ? '試験・検品の記録' : '照合メモ') : old && /旧|前の|古い|old|backup|控え|見本|sample/i.test(b) ? '前の版・控え' : ''; };
  // 読書解説のファイル → その話の「メモ」へ入れる形（■20話 / メモ：…）。範囲の名前なら、範囲の終わりの話
  const isExplName = b => /^reading_explanation__|読書解説/i.test(String(b || ''));
  function explText(b, text) {
    let u = docUnit(b); const r = /^range-(.+?)--(.+)$/i.exec(u); if (r) u = r[2];
    const x = /^(?:vol-?(\d+))?(?:-?ch-?(\d+))?(?:-?ep-?(\d+))?$/i.exec(u), m = String(b || '').match(/(\d{1,4})\s*話/g);
    const lb = x && (x[1] || x[2] || x[3]) ? [x[1] && Number(x[1]) + '巻', x[2] && Number(x[2]) + '章', x[3] && Number(x[3]) + '話'].filter(Boolean).join(' ') : m ? Number(m[m.length - 1].replace(/\D/g, '')) + '話' : '';
    text = String(text || '').replace(/^\uFEFF/, '').trim(); return lb ? '■' + lb + '\nメモ：' + text + '\n' : text;
  }
  // ZIP の文書の、読む順。名前に wiki がある → 「【名前】」の行がある文 → 今までの順。見るための HTML は、いちばん後ろ
  function zipDocRank(d) {
    const tx = /^(txt|md|markdown)$/.test(d.ext), i = ['txt', 'md', 'markdown', 'json', 'docx', 'html', 'htm'].indexOf(d.ext);
    if (/wiki|ウィキ/i.test(d.base) && !/(prompt|プロンプト|説明|使い方|書き方)/i.test(d.base) && !DOC_META.test(d.base)) return i;   // 38.9：照合メモ（wiki_review）は Wiki の文にしない
    if (tx && !/^(fate|system|progress|運命|システム|進み具合|目次|index)/i.test(d.base) && !DOC_META.test(d.base)) { const n = (new TextDecoder('utf-8').decode(d.data.subarray(0, 60000)).match(/^\s*【(?!\s*\d+\s*[PＰ])(?!あらすじ|ポイント|一行|メモ|今回|要点|感想)[^】\n]{1,24}】\s*$/gm) || []).length; if (n) return 10 + i; }
    return 20 + ['html', 'htm', 'docx', 'json', 'md', 'markdown', 'txt'].indexOf(d.ext) + (/^html?$/.test(d.ext) && /(view[ _-]?only|preview|閲覧|見る用|プレビュー)/i.test(d.base) ? 20 : 0);
  }
  async function readZip(buf, pick) {
    const z = await zipBundle(buf, pick), td = new TextDecoder('utf-8');
    z.docs = z.docs.filter(d => !/^read[ _-]?me$/i.test(d.base));   // 30.10：README（ZIP の中身の説明）は、Wiki の文として読まない
    const pinDocs = z.docs.filter(isPinDoc); z.docs = z.docs.filter(d => !isPinDoc(d));
    const isExpl = d => /^(md|markdown|txt)$/.test(d.ext) && isExplName(d.base);   // 38.9：読書解説 → あらすじのメモ欄へ
    const sums = z.docs.filter(d => isSumDoc(d) && !isExpl(d)), expl = z.docs.filter(isExpl), rest = z.docs.filter(d => !isSumDoc(d) && !isExpl(d));
    const isMd = d => /^(md|markdown)$/.test(d.ext), epName = d => d.ext === 'txt' && !/wiki|ウィキ/i.test(d.base) && (/^translation__/i.test(d.base) || /[0-9０-９一二三四五六七八九十]\s*(?:話|章)|^[0-9０-９]+$/.test(d.base)), hasMd = rest.some(d => isMd(d) && zipDocRank(d) < 20);
    const rk = new Map(rest.map(d => [d, zipDocRank(d) + (hasMd && epName(d) ? 40 : 0)]));   // 34.8。38.3：.md の Wiki があるとき、「1話.txt」のような本文は、Wiki の文として選ばない
    rest.sort((a, b) => rk.get(a) - rk.get(b));
    let main = (pick && rest.find(d => d.path === pick)) || rest[0]; const more = (z.more || []).filter(d => !isSumDoc(d) && !isPinDoc(d) && !isExpl(d) && !/^read[ _-]?me$/i.test(d.base));
    const readDoc = async d => { if (d.ext !== 'docx') return readText(td.decode(d.data), d.name.toLowerCase()); const r = await docxRead(d.data.buffer.slice(d.data.byteOffset, d.data.byteOffset + d.data.byteLength)), q = parseText(r.text); q.images = r.images; return q; };
    let on = null; const why = new Map();
    if (main && !pick) {   // 38.3
      const tier = d => rk.get(d) < 10 ? 0 : rk.get(d) < 20 ? 1 : 2, fam = d => isMd(d) || d.ext === 'txt' ? 'text' : d.ext, off = /旧|前の|古い|old|backup|控え|見本|sample|view|閲覧|見る用|preview|プレビュー/i, seen = new Set();
      on = rest.filter(d => { if (tier(d) > 1 || tier(d) !== tier(main) || fam(d) !== fam(main) || (d !== main && off.test(d.base))) return false; const k = d.path.replace(/\.[^.]+$/, ''); return !seen.has(k) && seen.add(k); });
      // 38.9：確定版があれば、同じ範囲の下書き（候補・前の原稿）は、はじめは外す。確定版を、はじめに読む文にする
      const key = d => d.path.replace(/[^/]*$/, '') + '|' + docUnit(d.base), fin = on.filter(d => docFinal(d.base) && docUnit(d.base)), ks = new Set(fin.map(key));
      if (fin.length) { for (const d of on) if (!docFinal(d.base) && ks.has(key(d))) why.set(d, '確定版があるので外しました'); on = on.filter(d => !why.has(d)); if (!on.includes(main)) main = fin[0]; }
      for (const d of rest.concat(more)) if (!on.includes(d) && !why.has(d)) { const t = docWhy(d.base, true); if (t) why.set(d, t); }
    }
    const p = main ? await readDoc(main) : parseText('');
    if (on && (on.length > 1 || (on.length && [...why.values()].some(t => /確定版|照合|試験/.test(t))))) { p.zipAll = []; for (const d of rest.concat(more)) { let q = null; if (d !== main) { try { q = await readDoc(d); } catch (e) { continue; } } p.zipAll.push({ path: d.path, name: d.name, on: on.includes(d), why: on.includes(d) ? '' : why.get(d) || '', p: q }); } }   // 38.9：外したわけ。確定版・照合メモ・試験の記録で外したときは、入れるのが1つでも一覧にする（閲覧用・控えだけなら、今までどおり）
    p.zipMain = main ? main.name : ''; p.zipPath = main ? main.path : ''; p.zipDocs = rest.concat(more).map(d => ({ path: d.path, name: d.name }));
    p.zipImgs = z.imgs;
    p.zipSums = sums.map(d => ({ name: d.name, text: td.decode(d.data) })).concat(expl.map(d => ({ name: d.name, text: explText(d.base, td.decode(d.data)), off: true, why: '読書解説' })));
    p.zipPins = []; p.zipPinDocs = pinDocs.map(d => d.name);
    for (const d of pinDocs) p.zipPins.push(...parsePinDoc(td.decode(d.data)));
    return p;
  }
  function readText(text, name) {
    const t = String(text || ''), n = String(name || '');
    if (/\.html?$/.test(n) || /^\s*(<!doctype html|<html|<body|<div|<article|<section)/i.test(t)) return parseHtml(t);
    if (/\.json$/.test(n) || /^\s*[{[]/.test(t)) { try { return parseJson(JSON.parse(t)); } catch (e) { if (/\.json$/.test(n)) throw e; } }
    return parseText(t);
  }

  global.WikiImport = { docOf, htmlToDoc, textToDoc, docxToDoc, mergeParsed, inlineMarks, tidyHeads, nobleRank, weakName, guessTo, nearName, renameItems, namesForAi, wholeFor, wholeMemo, sameSecs, sameSecsFor, sameSecsMemo, parsePinDoc, pinFigOf, docPins, svgLayout, svgPins, figPlace, figTitle, isMapName, figResolver, relOfLine, pickRelLines, pickPostLines, splitDigest, pickStatSec, dropTitleStray, memoToItem, pickPersonTables, addPersonTable, unzipAll, zipBundle, readZip, pickStatBr, addStatBr, dropNoteLines, docxRead, htmlToLines, statsIn, addStats, statKeysOf, addNote, parseText, parseHtml, parseJson, parseRelation, splitLabel, detectTimepoint, guessCategory, docxToText, applyPlan, previewItems, memoTitles, updateIntro, addRelLine, addImported, importedSec, writeImported, boxToBody, isAbilityLine, addSectionLines, IMP_HEAD, readFile, readText, REL_REVERSE, _unzipOne: unzipOne, docFinal, docUnit, docWhy, isExplName, explText };
})(typeof window !== 'undefined' ? window : globalThis);
