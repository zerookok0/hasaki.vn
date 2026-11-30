/**
 * 把「特惠专区引流款」的价格覆盖写进全部数据分片（秒级增量，不必重跑 20 分钟的 parse）
 *
 *   覆盖范围：data/index.json / data/p/<bucket>.json / data/cat/*.json / data/home.json
 *   覆盖字段：market_price（划线价 = 源站售价）、sale（站内售价 = 源站售价 × discount）
 *             price（详情页同 sale）、is_special / special_discount / source_price
 *
 * 前置：先跑 node scripts/special.mjs 生成 data/special.json + scripts/special.override.json
 * 用法：node scripts/apply-special.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'data');

const sp = JSON.parse(fs.readFileSync(path.join(DATA, 'special.json'), 'utf8'));
const items = sp.items || [];
if (!items.length) { console.error('data/special.json 为空，先跑 scripts/special.mjs'); process.exit(1); }

const ov = new Map();
for (const it of items) {
  ov.set(String(it.id), {
    market_price: Number(it.market_price),
    sale: Number(it.sale),
    source_price: Number(it.source_price) || Number(it.market_price),
    discount: Number(sp.discount) || 1,
    /* 同时刷新易过期字段：源站会改名（Nước Hoa Hồng → Nước Cân Bằng Da）、换主图、改销量 */
    name: it.name || '',
    brandName: it.brandName || '',
    img: it.img || '',
    gallery: Array.isArray(it.gallery) ? it.gallery : null,
    cat: it.cat || '',
    rate: Number(it.rate) || 0,
    rateCount: Number(it.rateCount) || 0,
    popular: Number(it.popular) || 0,
    stock: Number(it.stock) || 0,
  });
}
console.log('覆盖 SKU:', [...ov.keys()].join(', '));

let hitIndex = 0, hitBuckets = 0, hitCats = 0, hitHome = 0;

/* ---------- 1. index.json ---------- */
{
  const f = path.join(DATA, 'index.json');
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const r of j.rows) {
    const o = ov.get(String(r[0]));
    if (!o) continue;
    r[3] = o.market_price;
    r[4] = o.sale;
    if (o.name) r[1] = o.name;
    if (o.brandName) r[2] = o.brandName;
    if (o.img) r[5] = o.img;
    if (o.cat) r[6] = o.cat;
    if (o.rate) r[7] = o.rate;
    if (o.rateCount) r[8] = o.rateCount;
    if (o.popular) r[9] = o.popular;
    hitIndex++;
  }
  if (!j.special_skus) j.special_skus = [];
  j.special_skus = [...new Set(j.special_skus.concat([...ov.keys()].map(Number)))];
  fs.writeFileSync(f, JSON.stringify(j));
  console.log('index.json 命中', hitIndex);
}

/* ---------- 2. data/p/<bucket>.json ---------- */
{
  const dir = path.join(DATA, 'p');
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    const fp = path.join(dir, f);
    let j;
    try { j = JSON.parse(fs.readFileSync(fp, 'utf8')); } catch (e) { continue; }
    let touched = 0;
    for (const k of Object.keys(j)) {
      const o = ov.get(String(k));
      if (!o) continue;
      const d = j[k];
      d.market_price = o.market_price;
      d.sale = o.sale;
      d.price = o.sale;
      d.is_special = true;
      d.special_discount = o.discount;
      d.source_price = o.source_price;
      d.discount_percent = Math.round((1 - o.sale / o.source_price) * 100);
      if (o.name) d.name = o.name;
      if (o.brandName) d.brand = Object.assign({}, d.brand || {}, { name: o.brandName });
      if (o.img) d.img = o.img;
      if (o.gallery && o.gallery.length) d.gallery = o.gallery;
      if (o.cat) d.cat_name = o.cat;
      if (o.rate || o.rateCount) d.rating = { avg: o.rate || (d.rating && d.rating.avg) || 0, total: o.rateCount || (d.rating && d.rating.total) || 0 };
      if (o.popular) d.bought_count = o.popular;
      if (o.stock) d.quantity = o.stock;
      touched++;
    }
    if (touched) { fs.writeFileSync(fp, JSON.stringify(j)); hitBuckets += touched; }
  }
  console.log('data/p 命中', hitBuckets);
}

/* ---------- 3. data/cat/*.json（行数组，位置 3/4 是 market/sale） ---------- */
{
  const dir = path.join(DATA, 'cat');
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    const fp = path.join(dir, f);
    let j;
    try { j = JSON.parse(fs.readFileSync(fp, 'utf8')); } catch (e) { continue; }
    let touched = 0;
    for (const r of j.rows || []) {
      const o = ov.get(String(r[0]));
      if (!o) continue;
      r[3] = o.market_price;
      r[4] = o.sale;
      if (o.name) r[1] = o.name;
      if (o.brandName) r[2] = o.brandName;
      if (o.img) r[5] = o.img;
      if (o.cat) r[6] = o.cat;
      if (o.rate) r[7] = o.rate;
      if (o.rateCount) r[8] = o.rateCount;
      if (o.popular) r[9] = o.popular;
      touched++;
    }
    if (touched) { fs.writeFileSync(fp, JSON.stringify(j)); hitCats += touched; }
  }
  console.log('data/cat 命中', hitCats);
}

/* ---------- 4. data/home.json（deals / flash / topSearch 里的商品卡） ---------- */
{
  const f = path.join(DATA, 'home.json');
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  const fix = (p) => {
    const o = p && ov.get(String(p.id));
    if (!o) return;
    p.market_price = o.market_price;
    p.sale = o.sale;
    p.is_special = true;
    hitHome++;
  };
  (j.deals || []).forEach(fix);
  (j.flash || []).forEach(fix);
  (j.topSearch || []).forEach((s) => (s.items || []).forEach(fix));
  fs.writeFileSync(f, JSON.stringify(j));
  console.log('home.json 命中', hitHome);
}

/* ---------- 自检 ---------- */
{
  const j = JSON.parse(fs.readFileSync(path.join(DATA, 'index.json'), 'utf8'));
  console.log('\n自检（index.json）:');
  for (const r of j.rows) {
    if (!ov.has(String(r[0]))) continue;
    const o = ov.get(String(r[0]));
    const okP = r[3] === o.market_price && r[4] === o.sale;
    console.log(`  ${String(r[0]).padStart(7)} ${okP ? 'OK ' : 'BAD'} sale=${r[4]} market=${r[3]}  ${String(r[1]).slice(0, 40)}`);
  }
}
console.log('\napply-special done');
