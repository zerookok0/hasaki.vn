/**
 * 补抓单个/多个 SKU 并插入全部数据分片（sitemap 未收录的引流款用）
 *
 *   node scripts/add-sku.mjs 185740 123456 ...
 *
 * 做四件事：
 *   1. 抓源站详情 → raw/detail/<id>.json（结构与 fetch-detail.mjs 的 slim 一致）
 *   2. 构建 detail 对象 → data/p/<bucket>.json
 *   3. 追加 index 行（价格对齐源站）→ data/index.json
 *   4. 归属到分类路径上每一级 → data/cat/<slug>.json
 * 之后跑 scripts/apply-special.mjs 把特惠价覆盖上去。
 */
import fs from 'node:fs';
import path from 'node:path';
import { curlGet } from './fetch-lib.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const RAW = path.join(ROOT, 'raw');
const DATA = path.join(ROOT, 'data');
const ids = process.argv.slice(2).map((x) => Number(x)).filter(Boolean);
if (!ids.length) { console.error('用法: node scripts/add-sku.mjs <id> [id...]'); process.exit(1); }

/* ---------- 与 parse.mjs 一致的清洗 ---------- */
const ENT = {
  agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', auml: 'ä', aring: 'å', aelig: 'æ',
  egrave: 'è', eacute: 'é', ecirc: 'ê', euml: 'ë', igrave: 'ì', iacute: 'í', icirc: 'î', iuml: 'ï',
  ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ', ouml: 'ö', oslash: 'ø',
  ugrave: 'ù', uacute: 'ú', ucirc: 'û', uuml: 'ü', yacute: 'ý', yuml: 'ÿ',
  Agrave: 'À', Aacute: 'Á', Acirc: 'Â', Atilde: 'Ã', Auml: 'Ä', Aring: 'Å',
  Egrave: 'È', Eacute: 'É', Ecirc: 'Ê', Igrave: 'Ì', Iacute: 'Í',
  Ograve: 'Ò', Oacute: 'Ó', Ocirc: 'Ô', Otilde: 'Õ', Ouml: 'Ö',
  Ugrave: 'Ù', Uacute: 'Ú', Ucirc: 'Û', Uuml: 'Ü', Yacute: 'Ý',
  dstrok: 'đ', Dstrok: 'Đ', eth: 'ð', thorn: 'þ',
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', times: '×',
  copy: '©', reg: '®', trade: '™', deg: '°', middot: '·', bull: '•',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', dollar: '$', euro: '€', pound: '£',
};
const decodeEntities = (s) => String(s || '')
  .replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(Number(d)))
  .replace(/&([a-zA-Z][a-zA-Z0-9]*);/g, (m, n) => (ENT[n] !== undefined ? ENT[n] : m));
const sanitizeHtml = (s) => decodeEntities(s)
  .replace(/<(script|style|iframe|object|embed|form|input|button|textarea|select)\b[\s\S]*?<\/\1>/gi, '')
  .replace(/<\s*(script|style|iframe|object|embed|input|link|meta)\b[^>]*>/gi, '')
  .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
  .replace(/javascript:/gi, '')
  .replace(/style="[^"]*font-family:[^"]*"/gi, '');
function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'khac';
}
const strip = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : s || '');

/* ---------- 抓 + slim（复刻 fetch-detail.mjs） ---------- */
function fetchSlim(id) {
  const url = `https://hasaki.vn/mobile/v3/detail/product?product_id=${id}&full=1`;
  const { status, body } = curlGet(url, { timeout: 60, headers: { Referer: 'https://hasaki.vn/' } });
  if (status !== 200) return { err: 'http ' + status };
  let j;
  try { j = JSON.parse(body); } catch (e) { return { err: 'json' }; }
  if (!j || !j.data || !Array.isArray(j.data.blocks)) return { err: 'shape' };
  const ci = j.data.blocks.find((b) => b.type === 'CommonInfo');
  if (!ci || !ci.common_data) return { err: 'no CommonInfo' };
  const c = ci.common_data;
  const blk = (t) => j.data.blocks.find((x) => x.type === t);

  const descB = blk('DescriptionInfo'), specB = blk('SpecificationInfo');
  const ingrB = blk('IngredientInfo'), guideB = blk('GuideInfo');
  const rateB = blk('ShortRatingInfo');
  const descInfo = descB ? (descB.description_data && descB.description_data.info) || null : null;
  const specList = specB && specB.specification_data && Array.isArray(specB.specification_data.infos) ? specB.specification_data.infos : [];
  const ingrInfo = ingrB ? (ingrB.ingredient_data && ingrB.ingredient_data.info) || null : null;
  const guideInfo = guideB ? (guideB.guide_data && guideB.guide_data.info) || null : null;
  const rateInfo = rateB ? (rateB.short_rating_data || null) : null;

  const reviews = rateInfo && Array.isArray(rateInfo.image_reviews)
    ? rateInfo.image_reviews.slice(0, 6).map((r) => ({
        content: strip(r.content).slice(0, 600),
        user: r.user_fullname || '',
        star: (r.rating && r.rating.star) || 5,
        at: r.created_at || 0,
        reply: strip(r.answer_rating || '').slice(0, 400),
        imgs: (r.images || []).slice(0, 3).map((x) => (typeof x === 'string' ? x : x.image || x.url || '')).filter(Boolean),
      }))
    : [];

  return {
    id: c.id,
    sku: c.sku,
    name: c.name,
    en: c.english_name || '',
    cat_name: c.category_name || '',
    url: c.url,
    brand: c.brand ? { id: c.brand.id, name: c.brand.name, image: c.brand.image || '' } : null,
    market_price: c.market_price || 0,
    price: c.price || 0,
    discount_percent: c.discount_percent || 0,
    promo: strip(c.promotion_text),
    promos: Array.isArray(c.multi_promotion_text) ? c.multi_promotion_text.filter(Boolean).map(strip) : [],
    badge: c.promotion_badge || null,
    quantity: c.quantity || 0,
    bought_count: c.bought_count || 0,
    deal: c.deal ? { percent: c.deal.bought_percent || 0, qty: c.deal.quantity || 0, expired: c.deal.expired || 0, remain: c.deal.time_remain || 0 } : null,
    rating: c.rating ? { avg: c.rating.average || 0, total: c.rating.total || 0 } : null,
    rating_short: rateInfo && rateInfo.info ? { avg: rateInfo.info.average || 0, total: rateInfo.info.total || 0 } : null,
    comment_total: c.comment && c.comment.total ? c.comment.total : 0,
    now_free: !!c.now_free,
    out_of_stock: !!c.icon_out_stock,
    announce: c.announce && c.announce.number ? strip(c.announce.number) : '',
    gallery: Array.isArray(c.gallery) ? c.gallery.map((g) => g.image).filter(Boolean) : [],
    cats: Array.isArray(c.category_list) ? c.category_list.map((x) => ({ id: x.id || x.category_id || 0, name: x.name || x.category_name || '' })) : [],
    price_detail: c.price_detail ? { market: c.price_detail.market_price || '', final_price: c.price_detail.final_price || '' } : null,
    desc: ((descInfo && (descInfo.full || descInfo.short)) || '').slice(0, 120000),
    spec: specList.filter((r) => r && r.label).map((r) => [strip(r.label), strip(String(r.value == null ? '' : r.value))]).slice(0, 40),
    ingr: ((ingrInfo && (ingrInfo.full || ingrInfo.short)) || '').slice(0, 40000),
    guide: ((guideInfo && (guideInfo.full || guideInfo.short)) || '').slice(0, 20000),
    reviews,
  };
}

/* ---------- 主流程 ---------- */
const idxPath = path.join(DATA, 'index.json');
const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
let added = 0, skipped = 0;

for (const id of ids) {
  const p = fetchSlim(id);
  if (p.err) { console.log('  skip', id, p.err); skipped++; continue; }

  fs.mkdirSync(path.join(RAW, 'detail'), { recursive: true });
  fs.writeFileSync(path.join(RAW, 'detail', id + '.json'), JSON.stringify(p));

  const market = Number(p.market_price) || Number(p.price) || 0;
  const sale = Number(p.price) || market;
  if (!market || !sale) { console.log('  skip', id, 'no price'); skipped++; continue; }
  if (market >= 99999999 || sale >= 99999999) { console.log('  skip', id, 'gift placeholder'); skipped++; continue; }

  const cats = (p.cats || []).filter((c) => c && c.id && c.name);
  const leaf = cats.length ? cats[cats.length - 1] : null;
  const leafSlug = leaf ? slugify(leaf.name) : 'khac';
  const leafName = leaf ? leaf.name : 'Khác';
  const bname = (p.brand && p.brand.name) || '';
  const img = (p.gallery && p.gallery[0]) || '';
  const rating = p.rating || { avg: 0, total: 0 };
  const dealPct = p.deal && p.deal.percent ? p.deal.percent : 0;

  const row = [p.id, p.name, bname, market, sale, img, leafName, rating.avg || 0, rating.total || 0, p.bought_count || 0, dealPct];

  /* index.json */
  const at = idx.rows.findIndex((r) => String(r[0]) === String(p.id));
  if (at >= 0) idx.rows[at] = row; else { idx.rows.push(row); added++; }
  if (!idx.special_skus) idx.special_skus = [];

  /* data/p/<bucket>.json */
  const bk = String(Math.floor(p.id / 500));
  const bkPath = path.join(DATA, 'p', bk + '.json');
  let bucket = {};
  try { bucket = JSON.parse(fs.readFileSync(bkPath, 'utf8')); } catch (e) { bucket = {}; }
  bucket[String(p.id)] = {
    id: p.id, sku: p.sku, name: p.name, en: p.en || '', cat_name: leafName, cat_slug: leafSlug,
    brand: p.brand ? { name: p.brand.name, image: p.brand.image || '' } : null,
    market_price: market, sale, price: sale,
    discount_percent: Number(p.discount_percent) || (market > sale ? Math.round((1 - sale / market) * 100) : 0),
    quantity: p.quantity || 0, bought_count: p.bought_count || 0,
    deal: p.deal || null, rating, comment_total: p.comment_total || 0,
    now_free: !!p.now_free, announce: p.announce || '',
    gallery: (p.gallery || []).slice(0, 8), cats,
    promo: p.promo || '', promos: p.promos || [], badge: p.badge || null,
    desc: sanitizeHtml((p.desc || '').slice(0, 30000)).slice(0, 24000),
    spec: (p.spec || []).slice(0, 40).map((r) => [decodeEntities(r[0]), decodeEntities(r[1])]),
    ingr: sanitizeHtml((p.ingr || '').slice(0, 12000)).slice(0, 10000),
    guide: sanitizeHtml((p.guide || '').slice(0, 8000)).slice(0, 6000),
    reviews: (p.reviews || []).map((r) => ({ content: r.content || '', user: r.user || '', star: r.star || 5, at: r.at || 0, reply: r.reply || '', imgs: r.imgs || [] })),
    img,
  };
  fs.writeFileSync(bkPath, JSON.stringify(bucket));

  /* data/cat/*.json（路径上每一级 + 末级） */
  const seenSlug = new Set();
  const slugs = [];
  for (const c of cats) { const cs = slugify(c.name); if (!seenSlug.has(cs)) { seenSlug.add(cs); slugs.push({ slug: cs, name: c.name }); } }
  if (!seenSlug.has(leafSlug)) slugs.push({ slug: leafSlug, name: leafName });
  for (const s of slugs) {
    const cp = path.join(DATA, 'cat', s.slug + '.json');
    let cf;
    try { cf = JSON.parse(fs.readFileSync(cp, 'utf8')); } catch (e) { cf = { slug: s.slug, name: s.name, rows: [] }; }
    if (!Array.isArray(cf.rows)) cf.rows = [];
    const ri = cf.rows.findIndex((r) => String(r[0]) === String(p.id));
    if (ri >= 0) cf.rows[ri] = row; else cf.rows.push(row);
    fs.writeFileSync(cp, JSON.stringify(cf));
  }

  /* reviews 分片（若有） */
  if (Array.isArray(p.reviews) && p.reviews.length) {
    fs.mkdirSync(path.join(DATA, 'rv'), { recursive: true });
    const rvPath = path.join(DATA, 'rv', bk + '.json');
    let rvf = {}; try { rvf = JSON.parse(fs.readFileSync(rvPath, 'utf8')); } catch (e) { rvf = {}; }
    const bars = [5, 4, 3, 2, 1].map((star) => ({ star, count: p.reviews.filter((i) => Number(i.star) === star).length }));
    rvf[String(p.id)] = { total: p.rating_short && p.rating_short.total || p.reviews.length, bars: bars.some((b) => b.count) ? bars : null, source: 'product', from: '', items: p.reviews.slice(0, 8) };
    fs.writeFileSync(rvPath, JSON.stringify(rvf));
  }

  console.log('  ok', String(p.id).padStart(7), String(p.name).slice(0, 44).padEnd(44), market + '/' + sale, '| bucket', bk, '| cats', slugs.length);
}

fs.writeFileSync(idxPath, JSON.stringify(idx));
console.log(`add-sku done: added=${added} skipped=${skipped} total=${idx.rows.length}`);
