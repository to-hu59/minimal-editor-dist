// 画像の棚：作品ごとの画像（PNG・JPEG・SVG・WebP）を、ブラウザの中の別の入れ物（IndexedDB）に置く。
// 作品や Wiki の文字（起動のときに全部読む入れ物）とは分けるので、画像が増えても開くのは重くならない。
// Drive の同期には入れない（この端末だけ）。バックアップの JSON には、書き出すときに選んで入れられる。
(function (global) {
  'use strict';
  const DBN = 'yomimono_images', ST = 'imgs';
  let dbp = null;
  const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  function db() {
    if (!dbp) dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DBN, 1);
      r.onupgradeneeded = () => { const s = r.result.createObjectStore(ST, { keyPath: 'id' }); s.createIndex('book', 'bookId'); };
      r.onsuccess = () => res(r.result); r.onerror = () => { dbp = null; rej(r.error); };
    });
    return dbp;
  }
  const done = t => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });

  function cleanName(name) { return String(name || '').replace(/\[\[|\]\]|!\[/g, '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60) || '画像'; }
  function uniqueName(items, nm) { let n = 2, t = nm; while (items.some(x => x.name === t)) t = nm + '（' + (n++) + '）'; return t; }

  // 画像（Blob）をそのまま入れられないブラウザもあるので、そのときは中身のバイト列（buf）で入れる。読むときは、どちらも Blob にそろえる
  const norm = r => { if (r && !r.blob && r.buf) r.blob = new Blob([r.buf], { type: r.type || '' }); if (r) delete r.buf; return r; };
  // 中身から画像の種類を見分ける（iPad などで種類が空のファイルが来る。SVG を PNG として入れると出ない）
  async function sniff(blob) {
    try {
      const h = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
      if (h[0] === 0x89 && h[1] === 0x50 && h[2] === 0x4e && h[3] === 0x47) return 'image/png';
      if (h[0] === 0xff && h[1] === 0xd8) return 'image/jpeg';
      if (h[0] === 0x47 && h[1] === 0x49 && h[2] === 0x46) return 'image/gif';
      if (h[0] === 0x52 && h[1] === 0x49 && h[8] === 0x57 && h[9] === 0x45) return 'image/webp';
      if (/<svg[\s>]/i.test(new TextDecoder().decode(h))) return 'image/svg+xml';
    } catch (e) {}
    return '';
  }
  async function fixType(blob) { if (!blob) return blob; const t = await sniff(blob); return t && t !== blob.type ? new Blob([blob], { type: t }) : blob; }
  async function list(bookId) {
    const d = await db();
    const all = (await reqP(d.transaction(ST, 'readonly').objectStore(ST).index('book').getAll(String(bookId)))).map(norm);
    // 前に種類をまちがえて入った SVG を直す
    for (const r of all) {
      if (!r.blob || /svg/i.test(r.type || '')) continue;
      if (await sniff(r.blob) !== 'image/svg+xml') continue;
      r.blob = new Blob([r.blob], { type: 'image/svg+xml' }); r.type = 'image/svg+xml'; clearUrl(r.bookId, r.name);
      try { await putRec(r); } catch (e) {}
    }
    return all.sort((a, b) => (a.at || 0) - (b.at || 0));
  }
  async function get(id) { const d = await db(); return norm(await reqP(d.transaction(ST, 'readonly').objectStore(ST).get(id))); }
  async function putRec(rec) {
    const d = await db(), copy = Object.assign({}, rec); delete copy.buf;
    try { const t = d.transaction(ST, 'readwrite'); t.objectStore(ST).put(copy); await done(t); return rec; }
    catch (e) {
      if (!rec.blob) throw e;
      const alt = Object.assign({}, copy, { buf: await rec.blob.arrayBuffer() }); delete alt.blob;
      const t = d.transaction(ST, 'readwrite'); t.objectStore(ST).put(alt); await done(t); return rec;
    }
  }

  // 足す。opt.replace：同じ名前があれば、中身を入れかえる（なければ「名前（2）」のように別の名前にする）
  async function add(bookId, name, blob, opt) {
    opt = opt || {}; blob = await fixType(blob);
    const items = await list(bookId); let nm = cleanName(name);
    const same = items.find(x => x.name === nm);
    if (same && opt.replace && !opt.keepOrig) await dropOrig(bookId, nm);   // 中身が入れかわるので、前の「元の大きさの絵」は捨てる
    if (same && opt.replace) { same.blob = blob; same.type = blob.type || same.type; same.size = blob.size; same.at = Date.now(); clearUrl(bookId, nm); return putRec(same); }
    if (same) nm = uniqueName(items, nm);
    return putRec({ id: 'img_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), bookId: String(bookId), name: nm, type: blob.type || 'image/png', blob, size: blob.size, at: Date.now() });
  }
  async function rename(id, name) {
    const rec = await get(id); if (!rec) return null;
    const nm = cleanName(name); if (nm === rec.name) return rec;
    const items = await list(rec.bookId); if (items.some(x => x.id !== id && x.name === nm)) throw new Error('同じ名前の画像があります');
    const o = await origGet(rec.bookId, rec.name); if (o) { clearUrl(OB(rec.bookId), o.name); o.name = nm; await putRec(o); }
    clearUrl(rec.bookId, rec.name); rec.name = nm; return putRec(rec);
  }
  async function remove(id) {
    const rec = await get(id); if (!rec) return false;
    const d = await db(), t = d.transaction(ST, 'readwrite'); t.objectStore(ST).delete(id); await done(t);
    clearUrl(rec.bookId, rec.name); await dropOrig(rec.bookId, rec.name); return true;
  }
  async function removeBook(bookId) { for (const r of await list(bookId)) await remove(r.id); for (const o of await origList(bookId)) await dropOrig(bookId, o.name); }

  // 元の大きさの絵（地図など）：ほかの端末へ届けるために小さくした絵とは別に、入れた端末にだけ、元のまま残す。
  // 同じ入れ物の中で、作品の番号に印を付けて分ける（棚の一覧や枚数には出ない）
  const OB = b => String(b) + String.fromCharCode(1) + 'orig';
  async function origList(bookId) { const d = await db(); return (await reqP(d.transaction(ST, 'readonly').objectStore(ST).index('book').getAll(OB(bookId)))).map(norm); }
  async function origGet(bookId, name) { return (await origList(bookId)).find(x => x.name === name) || null; }
  async function putOrig(bookId, name, blob) {
    blob = await fixType(blob); const old = await origGet(bookId, name); clearUrl(OB(bookId), name);
    return putRec({ id: old ? old.id : 'org_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), bookId: OB(bookId), name, type: blob.type || 'image/png', blob, size: blob.size, at: Date.now() });
  }
  async function dropOrig(bookId, name) {
    const o = await origGet(bookId, name); if (!o) return false;
    const d = await db(), t = d.transaction(ST, 'readwrite'); t.objectStore(ST).delete(o.id); await done(t); clearUrl(OB(bookId), name); return true;
  }
  // 表示用のアドレス：元の大きさの絵があればそれ、なければ棚の絵
  async function urlBest(bookId, name) {
    const k = key(OB(bookId), name); if (urls.has(k)) return urls.get(k);
    const o = await origGet(bookId, name); if (!o) return urlOf(bookId, name);
    const u = URL.createObjectURL(o.blob); urls.set(k, u); return u;
  }

  // 表示用のアドレス（同じ画像は、作り直さない）
  const urls = new Map();
  const key = (b, n) => String(b) + '\n' + n;
  function clearUrl(bookId, name) { const k = key(bookId, name), u = urls.get(k); if (u) { try { URL.revokeObjectURL(u); } catch (e) {} urls.delete(k); } }
  async function urlOf(bookId, name) {
    const k = key(bookId, name); if (urls.has(k)) return urls.get(k);
    const it = (await list(bookId)).find(x => x.name === name); if (!it) return null;
    const u = URL.createObjectURL(it.blob); urls.set(k, u); return u;
  }

  // バックアップ：画像を文字（data URL）にして書き出す／読み込む
  const toDataUrl = blob => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
  async function exportBooks(bookIds) {
    const out = [];
    for (const b of bookIds) for (const r of await list(b)) { const it = { bookId: r.bookId, name: r.name, type: r.type, at: r.at, data: await toDataUrl(r.blob) }, o = await origGet(b, r.name); if (o) it.orig = await toDataUrl(o.blob); out.push(it); }
    return out;
  }
  async function countBooks(bookIds) { let n = 0; for (const b of bookIds) n += (await list(b)).length; return n; }
  async function importItems(items, onlyBooks) {
    let n = 0;
    for (const it of items || []) {
      if (!it || !it.bookId || !it.data) continue;
      if (onlyBooks && !onlyBooks.includes(it.bookId)) continue;
      const blob = await (await fetch(it.data)).blob();
      const rec = await add(it.bookId, it.name, blob, { replace: true }); n++;
      if (it.orig && rec) { try { await putOrig(it.bookId, rec.name, await (await fetch(it.orig)).blob()); } catch (e) {} }
    }
    return n;
  }

  global.ImgShelf = { sniff, fixType, list, get, add, rename, remove, removeBook, urlOf, exportBooks, countBooks, importItems, cleanName, putOrig, dropOrig, origGet, urlBest };
})(typeof window !== 'undefined' ? window : globalThis);
