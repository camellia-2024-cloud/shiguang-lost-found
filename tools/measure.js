// 复现实测数据：用 Node 加载 index.html 中的原始函数并输出全部指标
// 用法：node tools/measure.js > results/measured.raw.json
// 说明：脚本用空实现替换了 DOM，只执行与算法相关的函数。

﻿const fs = require('fs');
const vm = require('vm');

const HTML = require('path').join(__dirname, '..', 'index.html');
const html = fs.readFileSync(HTML, 'utf8');

const seedMatch = html.match(/<script id="seedData" type="application\/json">([\s\S]*?)<\/script>/);
const seedJson = seedMatch[1];

const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
const appScript = scripts[scripts.length - 1][1];

const cache = {};
function mkEl(id) {
  return {
    id,
    textContent: id === 'seedData' ? seedJson : '',
    innerHTML: '',
    value: '',
    src: '',
    dataset: {},
    style: {},
    onclick: null,
    scrollTop: 0,
    scrollHeight: 0,
    lastElementChild: { textContent: '' },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild() {},
    removeChild() {},
    remove() {},
    focus() {},
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getContext() {
      const grad = { addColorStop() {} };
      return new Proxy({}, {
        get(t, p) {
          if (p in t) return t[p];
          if (p === 'canvas') return { width: 600, height: 340 };
          return () => grad;
        },
        set(t, p, v) { t[p] = v; return true; }
      });
    },
    getBoundingClientRect() { return { width: 600, height: 340 }; }
  };
}

const documentStub = {
  getElementById(id) {
    if (!cache[id]) cache[id] = mkEl(id);
    return cache[id];
  },
  createElement(tag) { return mkEl('created-' + tag); },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
  visibilityState: 'visible',
  body: mkEl('body')
};

const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  setInterval: () => 0,
  clearInterval: () => {},
  JSON,
  Math,
  Date,
  Promise,
  Array,
  Object,
  String,
  Number,
  Map,
  Set,
  RegExp,
  Error,
  isNaN,
  parseInt,
  parseFloat,
  document: documentStub,
  window: { addEventListener() {}, devicePixelRatio: 1 },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  fetch: () => Promise.reject(new Error('offline')),
  AbortSignal: { timeout: () => null },
  Image: class { set src(v) { this._s = v; } get src() { return this._s; } },
  URL,
  Blob: class {},
  FileReader: class { readAsDataURL() {} }
};
sandbox.globalThis = sandbox;
sandbox.window.document = documentStub;

const probe = `
;(function(){
  const out = {};
  out.n_items = items.length;
  out.cls_of_item = items.map(i => ({ id: i.id, cls: (i.tags||[])[0]||null, hasVec: !!(i.vec && i.vec.length), dim: i.vec ? i.vec.length : null }));
  const withVec = items.filter(i => i.vec && i.vec.length);
  out.n_withVec = withVec.length;
  out.vec_sample = withVec[0] ? withVec[0].vec.map(v => +v.toFixed(4)) : null;
  out.vec_sum = withVec[0] ? +withVec[0].vec.reduce((a,b)=>a+b,0).toFixed(4) : null;

  const M = [];
  for (const a of withVec) { const row = []; for (const b of withVec) row.push(+cos(a.vec, b.vec).toFixed(4)); M.push(row); }
  out.simIds = withVec.map(i => i.id);
  out.simM = M;

  let same = [], cross = [];
  for (let i = 0; i < withVec.length; i++) for (let j = i + 1; j < withVec.length; j++) {
    const c = (withVec[i].tags||[])[0] === (withVec[j].tags||[])[0];
    (c ? same : cross).push(M[i][j]);
  }
  const agg = a => ({ n: a.length, max: Math.max.apply(null,a), min: Math.min.apply(null,a), avg: +(a.reduce((x,y)=>x+y,0)/a.length).toFixed(4) });
  out.same = agg(same);
  out.cross = agg(cross);

  out.text = [];
  const queries = ['白色蓝牙耳机','保温杯','钥匙','食堂丢了钱包','黑色有线耳机','图书馆 雨伞','充电宝','手套'];
  for (const q of queries) {
    const pq = parseQuery(q);
    const scored = items.filter(i => !i.revoked)
      .map(it => { const r = scoreItem(it, pq); return { id: it.id, name: it.name, s: +r.s.toFixed(4), kw: r.kw }; })
      .sort((a,b) => b.s - a.s).slice(0,3);
    out.text.push({ q, cats: pq.cats, colors: pq.colors, place: pq.place, when: pq.when ? pq.when.text : null, top: scored });
  }

  out.photo = [];
  for (const k of Object.keys(VECS)) {
    const qv = VECS[k];
    const s = items.filter(i => i.vec && i.vec.length)
      .map(it => ({ id: it.id, name: it.name, s: +cos(qv, it.vec).toFixed(4) }))
      .sort((a,b) => b.s - a.s).slice(0,3);
    out.photo.push({ q: k, top: s });
  }

  const demoItem = items.find(i => i.id === 'demo-buds');
  if (demoItem) {
    const tests = ['充电盒盖内侧贴着一小片透明胶','白色','图书馆二层讨论区','今天上午十点二十','食堂','昨天 20:40'];
    out.verify = tests.map(t => { const p = evalParts(demoItem, t); return { said: t, feature: p.feature, where: p.where, when: p.when, colors: p.colors }; });
  }
  out.decomp = [];
  for (const q of ['白色蓝牙耳机','食堂丢了钱包']) {
    const pq = parseQuery(q);
    const rows = [];
    for (const it of items) {
      const cls = (it.tags || [])[0];
      let wCat = 0, sCat = 0, wTxt = 0, sTxt = 0, wCol = 0, sCol = 0, wPl = 0, sPl = 0, wWhen = 0, sWhen = 0;
      if (pq.cats.length) { wCat = 0.5; if (pq.cats.indexOf(cls) >= 0) sCat = 0.5; }
      if ((pq.rest && pq.rest.length >= 2) || (pq.rest2 && pq.rest2.length >= 2)) {
        wTxt = 0.3;
        const corpus = itCorpus(it);
        const g = Math.max(pq.rest && pq.rest.length >= 2 ? gramCov(pq.rest, corpus) : 0, pq.rest2 && pq.rest2.length >= 2 ? gramCov(pq.rest2, corpus) : 0);
        sTxt = 0.3 * g;
      }
      if (pq.colors.length) { wCol = 0.1; const tc = String(truthOf(it).color || ''); if (pq.colors.some(function (c) { return tc.indexOf(c) >= 0; })) sCol = 0.1; }
      if (pq.place) { wPl = 0.1; if (String(truthOf(it).where || '').indexOf(pq.place) >= 0) sPl = 0.1; }
      if (pq.when && pq.when.any) { wWhen = 0.08; sWhen = 0.08 * (whenHit(String(pq.rest || pq.place || ''), truthOf(it).when) ? 1 : 0); }
      const w = wCat + wTxt + wCol + wPl + wWhen;
      const s = sCat + sTxt + sCol + sPl + sWhen;
      rows.push({ id: it.id, name: it.name, total: +(w ? s / w : 0).toFixed(4), w: +w.toFixed(4), cat: sCat, txt: +sTxt.toFixed(4), col: sCol, pl: sPl, when: sWhen });
    }
    rows.sort(function (a, b) { return b.total - a.total; });
    out.decomp.push({ q: q, w: rows[0].w, top: rows.slice(0, 3) });
  }

  out.verifyRun = [];
  out.strikes = [];
  (function () {
    const vInput = $('verifyin-0');
    const cases = ['充电盒盖内侧贴着一小片透明胶', '图书馆二层讨论区', '今天上午十点二十',
                   '充电盒盖内侧贴着一小片透明胶，图书馆二层讨论区',
                   '白色', '食堂', '昨天 20:40', '杯身有一道划痕', '图书馆二层讨论区 今天上午十点二十', '充电盒 图书馆二层讨论区'];
    for (const t of cases) {
      unlocks['demo-buds'] = { dims: [], miss: 0, dead: false, msg: '', msgKind: '', msgHtml: '' };
      vInput.value = t;
      try { verifyUnlock('demo-buds', 'verifyin-0', 0); } catch (e) { out.verifyRun.push({ said: t, err: String(e) }); continue; }
      const u = unlocks['demo-buds'];
      out.verifyRun.push({ said: t, msg: u.msg, kind: u.msgKind, dims: (u.dims || []).slice(), miss: u.miss, dead: u.dead });
    }
    unlocks['demo-buds'] = { dims: [], miss: 0, dead: false, msg: '', msgKind: '', msgHtml: '' };
    for (let i = 1; i <= 3; i++) {
      vInput.value = '杯身有一道划痕';
      verifyUnlock('demo-buds', 'verifyin-0', 0);
      const u = unlocks['demo-buds'];
      out.strikes.push({ round: i, miss: u.miss, dead: u.dead, msg: u.msg });
    }
  })();

  out.headShape = { kernelLen: DATA.head.kernel.length, biasLen: DATA.head.bias.length, classes: DATA.classes };
  out.n_images = Object.keys(IMG).length;

  console.log(JSON.stringify(out, null, 1));
})();
`;

const ctx = vm.createContext(sandbox);
vm.runInContext(appScript + probe, ctx, { filename: 'app.js' });