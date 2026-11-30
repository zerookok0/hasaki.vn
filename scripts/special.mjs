/**
 * 首页「特惠专区」数据构建 → data/special.json
 *
 * 用法：先在 scripts/special.links.json 的 links[] 里填源站商品链接（或商品 ID），
 *       再跑 `node scripts/special.mjs`。
 *       links 为空时自动从本地 data 里挑「源站折扣最高 + 有图 + 有销量」的商品占位，
 *       保证首页板块不空。
 *
 * 价格一律取源站实时价（price 售价 / market_price 划线价），不做任何二次打折。
 */
import fs from 'node:fs';
import path from 'node:path';
import { curlGet } from './fetch-lib.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'data');
const CFG = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'special.links.json'), 'utf8'));

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/* ---------- 链接 → 商品 ID ---------- */
function toId(raw) {
  const s = String(raw || '').trim();
  if (!s) return 0;
  if (/^\d+$/.test(s)) return Number(s);
  // /p12345.html  /xxx-12345.html  ?product_id=12345  /12345/
  let m = s.match(/[?&]product_id=(\d+)/) || s.match(/-p?(\d{3,})\.html/) || s.match(/-(\d{3,})\.html/) || s.match(/\/(\d{3,})(?:[/?#]|$)/);
  if (m) return Number(m[1]);
  m = s.match(/(\d{4,})/);
  return m ? Number(m[1]) : 0;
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

  const market = Number(c.market_price) || Number(c.price) || 0;
  const price = Number(c.price) || market;
  if (!price) return { id, status, err: 'no price' };

  const rateB = blocks.find((b) => b.type === 'ShortRatingInfo');
  const rateInfo = (rateB && rateB.short_rating_data) || null;

  return {
    id: Number(c.id),
    status,
    name: c.name || '',
    brandName: (c.brand && c.brand.name) || '',
    market_price: market,
    sale: price,
    discount_percent: Number(c.discount_percent) || (market > price ? Math.round((1 - price / market) * 100) : 0),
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

/* ---------- 可售性校验：赠品 / 优惠券 / 1₫ 占位价不进特惠专区 ---------- */
const NON_SALE = /voucher|quà tặng|qua tang|sổ ưu đãi|so uu dai|miễn phí|mien phi|\[gift\]|phiếu|mã giảm|ma giam|đổi tem|doi tem|hóa đơn|hoa don/i;

function isSellable(p) {
  const sale = Number(p.sale) || 0;
  const market = Number(p.market_price) || 0;
  if (!sale || !market) return false;
  if (sale >= 99999999 || market >= 99999999) return false;   // 源站赠品占位价
  if (sale < 50000) return false;                              // 低于 5 万盾基本是券/赠品
  if (NON_SALE.test(String(p.name || ''))) return false;
  if (market > 0 && sale / market < 0.15) return false;         // 折扣 > 85% 视为异常
  return true;
}

/* ---------- 兜底：从本地数据挑（正常促销款，带图 + 有销量） ---------- */
function fallbackIds(n) {
  const idx = JSON.parse(fs.readFileSync(path.join(DATA, 'index.json'), 'utf8'));
  const SEEN = new Set();
  const rows = [];
  for (const r of idx.rows || []) {
    const [id, name, brand, market, sale, img, cat, rate, rateCount, pop] = r;
    if (!id || !img || !sale || !market) continue;
    if (/top_fb_ads|top_deal|promotions-auto|facebook-dynamic|tem-phu|google-shopping/i.test(img)) continue;
    if (market <= sale) continue;                    // 至少要有个划线价
    const off = 1 - sale / market;
    if (off < 0.10 || off > 0.55) continue;          // 只取正常促销区间
    if (!isSellable({ name, sale, market_price: market })) continue;
    const score = off * 100 * 0.5 + Math.min(pop, 800) / 800 * 30 + Math.min(rateCount, 400) / 400 * 20 + (rate >= 4.5 ? 8 : 0);
    rows.push({ id, score, cat: cat || '', pop: pop || 0 });
  }
  rows.sort((a, b) => b.score - a.score);

  /* 类目去重：优先覆盖不同类目，凑不够再放开 */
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
      const list = byCat.get(c);
      const pick = list[round];
      if (!pick) continue;
      if (SEEN.has(pick.id)) continue;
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

const items = [];
for (const id of ids) {
  const r = fetchSource(id);
  if (r.err) { console.log('  skip', id, r.err); continue; }
  if (!isSellable(r)) {
    console.log('  skip', id, '不可上特惠（赠品/券/异常价）', r.name.slice(0, 30), r.sale);
    continue;
  }
  items.push(r);
  console.log('  ok', id, r.name.slice(0, 46), r.sale, '/', r.market_price);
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
  endAt: Date.now() + hours * 3600e3,
  count: items.length,
  items,
};
fs.writeFileSync(path.join(DATA, 'special.json'), JSON.stringify(out));
console.log('data/special.json ok |', items.length, 'items |', (fs.statSync(path.join(DATA, 'special.json')).size / 1024).toFixed(1), 'KB');
