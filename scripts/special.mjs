/**
 * 抓取「引流特惠款」源站实时数据，落 data/special.json
 * 价格策略：划线价 = 源站当前售价（price），售价 = 源站售价 × discount（默认 0.6）
 * 即：用户点进来看到的就是「比源站便宜 40%」。
 *
 * 用法：node scripts/special.mjs
 * 配置：scripts/special.links.json（links / discount / max / hours）
 */
import fs from 'node:fs';
import path from 'node:path';
import { curlGet } from './fetch-lib.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'data');
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'special.links.json'), 'utf8'));

const DISCOUNT = Number(CFG.discount) > 0 ? Number(CFG.discount) : 1;

/* ---------- 链接 → 商品 ID ---------- */
function toId(raw) {
  const s = String(raw || '').trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return Number(s);
  let m = s.match(/[?&]product_id=(\d+)/) || s.match(/-p?(\d{3,})\.html/) || s.match(/-(\d{3,})\.html/) || s.match(/\/(\d{3,})(?:[/?#]|$)/);
  if (m) return Number(m[1]);
  m = s.match(/(\d{4,})/);
  return m ? Number(m[1]) : 0;
}

/* ---------- 可售性校验：赠品 / 优惠券 / 1₫ 占位价 ---------- */
const NON_SALE = /voucher|quà tặng|qua tang|sổ ưu đãi|so uu dai|miễn phí|mien phi|\[gift\]|phiếu|mã giảm|ma giam|đổi tem|doi tem|hóa đơn|hoa don/i;

function isSellable(p) {
  const sale = Number(p.sale) || 0;
  const market = Number(p.market_price) || 0;
  if (!sale || !market) return false;
  if (sale >= 99999999 || market >= 99999999) return false;
  if (sale < 50000) return false;
  if (NON_SALE.test(String(p.name || ''))) return false;
  if (market > 0 && sale / market < 0.08) return false;
  return true;
}

/* 6 折价：整数越南盾，取整到 100 */
function discountPrice(sourcePrice) {
  const s = Number(sourcePrice) || 0;
  if (s <= 0) return 0;
  if (DISCOUNT >= 1) return s;
  return Math.round((s * DISCOUNT) / 100) * 100;
}

/* ---------- 抓源站商品（结构对齐 fetch-detail.mjs：data.blocks[CommonInfo].common_data） ---------- */
function fetchSource(id) {
  const url = `https://hasaki.vn/mobile/v3/detail/product?product_id=${id}&full=1`;
  const { status, body } = curlGet(url, { timeout: 45, headers: { Referer: 'https://hasaki.vn/' } });
  if (status !== 200) return { id, status, err: 'http ' + status };
  let j;
  try { j = JSON.parse(body); } catch (e) { return { id, status, err: 'json' }; }
  const blocks = (j && j.data && j.data.blocks) || [];
  const ci = blocks.find((b) => b.type === 'CommonInfo');
  const c = ci && ci.common_data;
  if (!c || !c.id) return { id, status, err: 'empty' };

  const g = Array.isArray(c.gallery)
    ? c.gallery.map((x) => (typeof x === 'string' ? x : x && x.image)).filter(Boolean)
    : [];
  const images = g.filter((u) => !/top_fb_ads|top_deal|promotions-auto|facebook-dynamic|tem-phu|google-shopping/i.test(u));

  const srcMarket = Number(c.market_price) || 0;
  const srcPrice = Number(c.price) || srcMarket;
  if (!srcPrice) return { id, status, err: 'no price' };

  const rateB = blocks.find((b) => b.type === 'ShortRatingInfo');
  const rateInfo = (rateB && rateB.short_rating_data) || null;

  return {
    id: Number(c.id),
    status,
    name: c.name || '',
    brandName: (c.brand && c.brand.name) || '',
    source_price: srcPrice,          // 源站当前售价（划线价的来源）
    source_market_price: srcMarket,  // 源站原价（仅参考）
    market_price: srcPrice,          // 站内划线价 = 源站售价
    sale: discountPrice(srcPrice),   // 站内售价 = 源站售价 × discount
    discount_percent: Math.round((1 - DISCOUNT / 1) * 100), // 40
    img: images[0] || '',
    gallery: images.slice(0, 4),
    cat: (Array.isArray(c.category_list) && c.category_list.length
      ? (c.category_list[c.category_list.length - 1].name || c.category_list[c.category_list.length - 1].category_name)
      : '') || c.category_name || '',
    rate: (c.rating && c.rating.average) || (rateInfo && rateInfo.info && rateInfo.info.average) || 0,
    rateCount: (c.rating && c.rating.total) || (rateInfo && rateInfo.info && rateInfo.info.total) || 0,
    popular: c.bought_count || 0,
    dealPercent: (c.deal && c.deal.bought_percent) || 0,
    stock: c.quantity || 0,
    badge: c.promotion_badge || null,
    promo: typeof c.promotion_text === 'string' ? c.promotion_text.replace(/\s+/g, ' ').trim() : '',
    sourceUrl: 'https://hasaki.vn/' + String(c.url || ''),
  };
}

/* ---------- 兜底：没有配链接时从本地数据挑正常促销款 ---------- */
function fallbackIds(n) {
  const idx = JSON.parse(fs.readFileSync(path.join(DATA, 'index.json'), 'utf8'));
  const SEEN = new Set();
  const rows = [];
  for (const r of idx.rows || []) {
    const [id, name, brand, market, sale, img, cat, rate, rateCount, pop] = r;
    if (!id || !img || !sale || !market) continue;
    if (/top_fb_ads|top_deal|promotions-auto|facebook-dynamic|tem-phu|google-shopping/i.test(img)) continue;
    if (market <= sale) continue;
    const off = 1 - sale / market;
    if (off < 0.10 || off > 0.55) continue;
    if (!isSellable({ name, sale, market_price: market })) continue;
    const score = off * 100 * 0.5 + Math.min(pop, 800) / 800 * 30 + Math.min(rateCount, 400) / 400 * 20 + (rate >= 4.5 ? 8 : 0);
    rows.push({ id, score, cat: cat || '' });
  }
  rows.sort((a, b) => b.score - a.score);
  const byCat = new Map();
  for (const r of rows) {
    if (!byCat.has(r.cat)) byCat.set(r.cat, []);
    byCat.get(r.cat).push(r);
  }
  const out = [];
  const cats = [...byCat.keys()].sort((a, b) => byCat.get(b).length - byCat.get(a).length);
  let round = 0;
  while (out.length < n && round < 6) {
    for (const c of cats) {
      const pick = (byCat.get(c) || [])[round];
      if (!pick || SEEN.has(pick.id)) continue;
      SEEN.add(pick.id);
      out.push(pick.id);
      if (out.length >= n) break;
    }
    round++;
  }
  return out;
}

/* ---------- 主流程 ---------- */
const linked = (CFG.links || []).map(toId).filter(Boolean);
const ids = linked.length ? linked : fallbackIds(Number(CFG.max) || 12);
console.log('special ids:', ids.length, linked.length ? '(来自 special.links.json)' : '(自动挑选占位)');
console.log('discount:', DISCOUNT, DISCOUNT < 1 ? '（划线价 = 源站售价，售价 = 源站售价 × ' + DISCOUNT + '）' : '（与源站同价）');

const items = [];
for (const id of ids) {
  const r = fetchSource(id);
  if (r.err) { console.log('  skip', id, r.err); continue; }
  if (!isSellable({ name: r.name, sale: r.source_price, market_price: r.source_market_price || r.source_price })) {
    console.log('  skip', id, '不可上特惠（赠品/券/异常价）', r.name.slice(0, 30), r.source_price);
    continue;
  }
  items.push(r);
  console.log('  ok', String(id).padStart(7), r.name.slice(0, 40).padEnd(40),
    '源站', String(r.source_price).padStart(9), '→ 站内', String(r.sale).padStart(9),
    r.discount_percent ? '(-' + r.discount_percent + '%)' : '');
  await new Promise((res) => setTimeout(res, 350));
}

if (!items.length) {
  console.error('没有抓到任何商品，保留旧 data/special.json');
  process.exit(1);
}

const hours = Number(CFG.hours) || 8;
const out = {
  title: CFG.title || 'ƯU ĐÃI ĐẶC BIỆT',
  sub: CFG.sub || '',
  hours,
  discount: DISCOUNT,
  endAt: Date.now() + hours * 3600e3,
  count: items.length,
  items,
};
fs.writeFileSync(path.join(DATA, 'special.json'), JSON.stringify(out));
console.log('data/special.json ok |', items.length, 'items |', (fs.statSync(path.join(DATA, 'special.json')).size / 1024).toFixed(1), 'KB');

/* 供 parse.mjs 使用的覆盖表：这些 SKU 在详情/购物车/结账也用特惠价 */
const override = {};
for (const it of items) override[String(it.id)] = { market_price: it.market_price, sale: it.sale };
fs.writeFileSync(path.join(ROOT, 'scripts', 'special.override.json'), JSON.stringify(override, null, 0));
console.log('scripts/special.override.json ok |', Object.keys(override).length, 'skus');
