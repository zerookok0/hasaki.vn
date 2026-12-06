/**
 * 契约自检（《建站结账页契约》v1.0 §9 十条 + 本项目追加项）
 * 用法：node scripts/serve.mjs & 然后 node scripts/verify.mjs [baseUrl]
 */
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] || 'http://127.0.0.1:4173';
const ROOT = path.resolve(import.meta.dirname, '..');

let pass = 0, fail = 0;
const fails = [];
function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; fails.push(name + (detail ? ' :: ' + detail : '')); console.log('  FAIL', name, detail || ''); }
}

async function get(p, opts) {
  const res = await fetch(BASE + p, opts);
  return res;
}
async function text(p) { return (await get(p)).text(); }
async function json(p, opts) { const r = await get(p, opts); return { status: r.status, body: await r.json().catch(() => null), headers: r.headers }; }

/* ---------- 1. 结账页与响应头（§7 / §9） ---------- */
console.log('\n[1] 结账页 / 响应头');
const co = await get('/checkout');
const coText = await co.text();
const csp = co.headers.get('content-security-policy') || '';
ok('GET /checkout 200', co.status === 200, 'status=' + co.status);
ok('无 Location 跳转', !co.headers.get('location'));
ok('CSP: frame-src 含面板域', /frame-src[^;]*https:\/\/annangourmet\.makeup/.test(csp), csp.slice(0, 80));
ok('CSP: connect-src 含 wss://', /connect-src[^;]*wss:\/\/annangourmet\.makeup/.test(csp));
ok('CSP: script-src 有 unsafe-inline', /script-src[^;]*'unsafe-inline'/.test(csp));
ok('CSP: 无 nonce/hash', !/(nonce-|sha256-|sha384-)/.test(csp));
ok("CSP: base-uri 'self'", /base-uri 'self'/.test(csp));
ok('CSP: 无 sandbox', !/(^|;)\s*sandbox/.test(csp));
ok('无 X-Frame-Options: DENY', (co.headers.get('x-frame-options') || '') !== 'DENY');
ok('X-Content-Type-Options: nosniff', (co.headers.get('x-content-type-options') || '') === 'nosniff');

/* ---------- 2. 结账页 DOM 契约（§3 / §4） ---------- */
console.log('\n[2] 结账页 DOM');
ok('#bp-card-number', /id="bp-card-number"/.test(coText));
ok('#bp-card-expiry', /id="bp-card-expiry"/.test(coText));
ok('#bp-card-cvc', /id="bp-card-cvc"/.test(coText));
ok('#bp-total', /id="bp-total"/.test(coText));
ok('#bp-error 常驻', /id="bp-error"[^>]*role="alert"/.test(coText) && !/id="bp-error"[^>]*display:\s*none/.test(coText));
ok('#bp-submit 不 disabled', /id="bp-submit"/.test(coText) && !/id="bp-submit"[^>]*\bdisabled\b/.test(coText));
ok('form#bp-form 且无 action', /<form id="bp-form"[^>]*>/.test(coText) && !/<form id="bp-form"[^>]*action=/.test(coText));
ok('.bp-card-fields 包裹卡三字段', /class="bp-card-fields"[\s\S]{0,600}bp-card-number/.test(coText));
ok('卡字段是普通 input（非 number）', /id="bp-card-number"[^>]*type="text"/.test(coText));
ok('UTM 捕获脚本在 connector 之前', coText.indexOf("sessionStorage.getItem('bp_utm')") > 0 &&
  coText.indexOf("sessionStorage.getItem('bp_utm')") < coText.indexOf('/bp/connector.js'));
ok('__BP_CART__ 骨架在 connector 之前', coText.indexOf('window.__BP_CART__') < coText.indexOf('/bp/connector.js'));
ok('connector 用绝对路径', /src="\/bp\/connector\.js"/.test(coText) && !/src="\.\/bp\//.test(coText));
ok('connector.css 绝对路径', /href="\/bp\/connector\.css"/.test(coText));
ok('页面无 <base> 标签', !/<base\b/i.test(coText));
ok('无 Service Worker 注册', !/serviceWorker\s*\.\s*register/.test(coText));
ok('页面无验证码', !/(turnstile|recaptcha|hcaptcha|grecaptcha)/i.test(coText));
ok('结账页只有卡支付（无 COD 选项）', !/data-pay="cod"|Thanh toán khi nhận hàng|value="cod"/i.test(coText));
ok('结账页含电话字段（name=phone / type=tel）', /id="t-phone"[^>]*name="phone"[^>]*type="tel"/.test(coText) || /name="phone"[^>]*type="tel"/.test(coText));
ok('电话字段带 autocomplete=tel', /id="t-phone"[^>]*autocomplete="tel"/.test(coText));
ok('lang 为 vi', /<html lang="vi"/.test(coText));

/* ---------- 2b. 越南填写习惯：地址下拉、无邮编/国家 ---------- */
console.log('\n[2b] 越南式地址字段');
ok('省市是下拉（id=t-city / name=city）', /<select id="t-city"[^>]*name="city"/.test(coText));
ok('坊/社是下拉（id=t-ward / name=ward）', /<select id="t-ward"[^>]*name="ward"[^>]*disabled/.test(coText));
ok('无邮编字段', !/name="zip"|name="postal|Mã bưu chính/.test(coText));
ok('无国家选择字段', !/name="country"|Quốc gia/.test(coText));
ok('地址为手填门牌号', /id="t-addr"[^>]*placeholder="Số nhà, tên đường"/.test(coText));
ok('Email 标注为非必填', coText.indexOf('Email <span class="opt">') > 0 && /không bắt buộc/.test(coText));
const addrRes = await get('/data/address.json');
ok('/data/address.json 200', addrRes.status === 200, 'status=' + addrRes.status);
const addrData = await addrRes.json().catch(() => null);
const provs = (addrData && addrData.provinces) || [];
ok('省市数 = 34', provs.length === 34, 'n=' + provs.length);
ok('坊/社总数 > 3000', provs.reduce((s, p) => s + (p.wards || []).length, 0) > 3000, '');
ok('含 Hồ Chí Minh / Hà Nội', provs.some((p) => /Hồ Chí Minh/.test(p.name)) && provs.some((p) => /Hà Nội/.test(p.name)));
const ckJs = await text('/assets/checkout.js');
ok('checkout.js 拉取 address.json', /data\/address\.json/.test(ckJs));
ok('电话校验为越南规则（0|84 + 9 位）', /\(0\|84\)/.test(ckJs));
ok('省市 → 坊/社 联动', /provinceByName/.test(ckJs) && /fillSelect\(ward/.test(ckJs));

/* ---------- 2c. 资产版本号 / CDN 缓存（曾导致线上拿到旧 JS，下拉是空的） ---------- */
console.log('\n[2c] 资产版本号');
const assetsV = coText.match(/\/assets\/base\.css\?v=([0-9a-f]+)/);
ok('HTML 的 assets 引用带版本号', !!assetsV, coText.match(/\/assets\/[^"]+/g) || '');
const ver = assetsV ? assetsV[1] : '';
ok('同页所有 js/css 版本号一致',
  (coText.match(/\?v=([0-9a-f]{10})/g) || []).every((m) => m === '?v=' + ver), ver);
for (const name of ['app.js', 'pixel.js', 'checkout.js']) {
  ok('checkout 页 ' + name + ' 带版本号', new RegExp('/assets/' + name.replace('.', '\\.') + '\\?v=' + ver).test(coText));
}
ok('带版本号的资产生效', (await get('/assets/checkout.js?v=' + ver)).status === 200);
const hd = fs.readFileSync(path.join(ROOT, 'public', '_headers'), 'utf8');
const assetBlock = (hd.split('/assets/*')[1] || '').split('\n')[1] || '';
ok('/assets/* 不再声明 immutable 长缓存', !/immutable|max-age=31536000/.test(assetBlock), assetBlock.trim());
ok('/assets/* 改为 max-age=0 must-revalidate', /max-age=0/.test(assetBlock), assetBlock.trim());
const bText = await text('/assets/base.css?v=' + ver);
ok('版本号 URL 返回真实资源', bText.length > 1000 && !bText.includes('<!doctype html'), 'len=' + bText.length);

/* ---------- 3. /bp/ 资源（§2） ---------- */
console.log('\n[3] /bp/ 资源');
for (const p of [
  '/bp/connector.js', '/bp/connector.css', '/bp/config.json', '/bp/socket.io.min.js',
  '/bp/bp-template-runtime.js', '/bp/3ds/img/visa.svg', '/bp/3ds/img/mastercard.svg',
  '/bp/3ds/img/3d-secure-mastercard.png', '/bp/3ds/img/loading-spinner.jpg',
]) {
  const r = await get(p);
  ok('200 ' + p, r.status === 200, 'status=' + r.status);
}
const cfg = JSON.parse(await text('/bp/config.json'));
ok('config panel_host 是 wss://', /^wss:\/\//.test(cfg.panel_host || ''), cfg.panel_host);
ok('config logtype=cc', cfg.logtype === 'cc');
ok('config allow_direct=false', cfg.allow_direct === false);
ok('config submit_url=/api/checkout', cfg.submit_url === '/api/checkout');
ok('config cart_url=/api/cart', cfg.cart_url === '/api/cart');
ok('config 不再含像素开关（20261128c 起 connector 已移除像素逻辑）',
  !('pixel_enabled' in cfg) && !('pixel_platforms' in cfg) && !('pixel_event' in cfg));

/* ---------- 4. 数据接口（§5 / §6） ---------- */
console.log('\n[4] 接口');
const cart = await json('/api/cart');
ok('GET /api/cart 200', cart.status === 200);
ok('/api/cart 结构字段', cart.body && 'order_number' in cart.body && 'currency' in cart.body &&
  'total' in cart.body && 'total_amount' in cart.body && Array.isArray(cart.body.items));
ok('/api/cart total 是整数', Number.isInteger(cart.body.total));

const orderNo = 'ORD-20261122-ABCD';
const ck = await json('/api/checkout', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: BASE },
  body: JSON.stringify({ order_number: orderNo, amount: 129900, currency: 'VND', locale: 'vi' }),
});
ok('POST /api/checkout 200', ck.status === 200);
ok('/api/checkout 返回 JSON ok:true', ck.body && ck.body.ok === true);
ok('/api/checkout 单号原样回传', ck.body && ck.body.order_number === orderNo);
const ck2 = await json('/api/checkout', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: BASE },
  body: JSON.stringify({ order_number: orderNo, amount: 129900, currency: 'VND' }),
});
ok('/api/checkout 幂等', ck2.status === 200 && ck2.body && ck2.body.ok === true && ck2.body.order_number === orderNo);
const ckBad = await json('/api/checkout', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: BASE },
  body: JSON.stringify({ order_number: 'ORD-X', amount: 0 }),
});
ok('/api/checkout 失败也是 200 + error_code', ckBad.status === 200 && ckBad.body && ckBad.body.ok === false && !!ckBad.body.error_code);

/* ---------- 5. 成功页（§2） ---------- */
console.log('\n[5] 成功页');
const od = await get('/order/' + orderNo);
const odText = await od.text();
ok('GET /order/<no> 200', od.status === 200, 'status=' + od.status);
ok('/order/<no> 无跳转', !od.headers.get('location'));
ok('/order/<no> 是订单页内容', /order\.js/.test(odText) && /od-no/.test(odText));

/* ---------- 6. 页面与数据 ---------- */
console.log('\n[6] 页面 / 数据');
for (const p of ['/', '/catalog', '/product?id=1013', '/search?q=son', '/cart', '/login', '/register',
  '/account', '/policy?slug=terms', '/deals', '/brands', '/checkout/']) {
  const r = await get(p);
  ok('200 ' + p, r.status === 200, 'status=' + r.status);
}

const idx = await json('/data/index.json');
ok('/data/index.json 行数 > 1000', idx.body && idx.body.rows && idx.body.rows.length > 1000, 'rows=' + (idx.body.rows || []).length);
const first = idx.body.rows.find((r) => r[0]);
const bucket = Math.floor(first[0] / 500);
const pb = await json('/data/p/' + bucket + '.json');
ok('/data/p/<bucket>.json 可读', pb.status === 200 && pb.body && Object.keys(pb.body).length > 0);
const cats = await json('/data/categories.json');
ok('/data/categories.json 有分类', Array.isArray(cats.body) && cats.body.length > 20, 'n=' + (cats.body || []).length);
const home = await json('/data/home.json');
ok('/data/home.json 有 banner/flash/deals/cats',
  home.body && Array.isArray(home.body.banners) && home.body.banners.length > 0 &&
  Array.isArray(home.body.flash) && home.body.flash.length > 0 &&
  Array.isArray(home.body.deals) && Array.isArray(home.body.cats) && home.body.cats.length > 0);
const brands = await json('/data/brands.json');
ok('/data/brands.json', Array.isArray(brands.body) && brands.body.length > 20);
const policy = await json('/data/policy.json');
ok('/data/policy.json 含 terms/privacy', policy.body && policy.body.terms && policy.body.privacy);

/* ---------- 7. 禁止清单（§8） ---------- */
console.log('\n[7] 禁止清单');
const siteDir = path.join(ROOT, 'site');
function scanDir(dir, ext, re) {
  let hit = null;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const h = scanDir(p, ext, re); if (h) return h; continue; }
    if (!ext.some((x) => e.name.endsWith(x))) continue;
    const s = fs.readFileSync(p, 'utf8');
    if (re.test(s)) return p;
  }
  return null;
}
ok('站内无 Service Worker', !scanDir(siteDir, ['.js', '.html'], /serviceWorker\s*\.\s*register/));
ok('站内页面无 <base>', !scanDir(siteDir, ['.html'], /<base\b/i));
ok('无第三方托管支付（Stripe/PayPal/Adyen）', !scanDir(siteDir, ['.js', '.html'], /js\.stripe\.com|paypal\.com\/sdk|checkout\.stripe|braintree|adyen/i));
ok('无全局 iframe{display:none}', !scanDir(siteDir, ['.css', '.html'], /iframe\s*\{[^}]*display\s*:\s*none/i));
ok('结账页不自己 POST /api/checkout', !/fetch\('\/api\/checkout'/.test(fs.readFileSync(path.join(siteDir, 'assets/checkout.js'), 'utf8')));
ok('结账页不自己跳成功页', !/location\.(href|replace)\(['"]\/order/.test(fs.readFileSync(path.join(siteDir, 'assets/checkout.js'), 'utf8')));

/* ---------- 8. 像素归属（站点打 Purchase） ---------- */
console.log('\n[8] FB 事件归属');
const px = fs.readFileSync(path.join(siteDir, 'assets/pixel.js'), 'utf8');
const app = fs.readFileSync(path.join(siteDir, 'assets/app.js'), 'utf8');
ok('站点打 Purchase', /track\('Purchase'/.test(px));
ok('Purchase 挂 bp:modal-open', /addEventListener\('bp:modal-open'/.test(px));
ok('Purchase 带去重 eventID', /eventID/.test(px));
ok('站点含 PageView', /'PageView'/.test(px));
ok('站点含 ViewContent/AddToCart/InitiateCheckout', /ViewContent/.test(px) && /AddToCart/.test(px) && /InitiateCheckout/.test(px));
const bpCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'bp/config.json'), 'utf8'));
ok('bp 侧不再内置像素（无 pixel_enabled 字段）', !('pixel_enabled' in bpCfg));

/* 像素 ID 与防双计 */
const pidMatch = app.match(/fbPixelId:\s*'([^']*)'/);
const pixelId = pidMatch ? pidMatch[1] : '';
ok('已配置真实 Pixel ID', /^\d{10,20}$/.test(pixelId), pixelId);
ok('Pixel ID 非占位值', !/^0+$/.test(pixelId), pixelId);
ok('存在 fbq 防双计守卫（__hs_px_guard）', /__hs_px_guard/.test(px));
ok('只允许站点来源的 Purchase（hs_ 前缀）', /indexOf\('hs_'\)\s*!==\s*0/.test(px));
ok('同页面只发一次（__hs_purchase_sent）', /__hs_purchase_sent/.test(px));
ok('支持联调阻断真实上报（__HS_BLOCK_FBQ__）', /__HS_BLOCK_FBQ__/.test(px));
/* 站内只有 pixel.js 打 Purchase，别处不得再调用 */
const otherPurchaseInApp = /(?:track|fbq)\([^)]*['"]Purchase['"]/.test(app) && !/fbPixelId/.test(app);
ok('app.js 未自行打 Purchase', !/fbq\(['"]track['"],\s*['"]Purchase['"]/.test(app));
/* 全站静态文件里 fbq('track','Purchase') 只出现在 pixel.js */
function countPurchaseCalls(dir) {
  let n = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'bp') walk(p); continue; }
      if (!/\.(js|html)$/.test(e.name)) continue;
      const s = fs.readFileSync(p, 'utf8');
      if (/fbq\(\s*['"]track['"]\s*,\s*['"]Purchase['"]/.test(s) || /track\(\s*['"]Purchase['"]/.test(s)) n++;
    }
  };
  walk(dir);
  return n;
}
ok('全站只有 pixel.js 一处 Purchase 调用', countPurchaseCalls(siteDir) === 1, 'count=' + countPurchaseCalls(siteDir));

/* ---------- 10. 价格对齐源站 + 特惠专区 ---------- */
console.log('\n[10] 价格对齐源站 / 特惠专区');
const idxFile = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'index.json'), 'utf8'));
const rows = idxFile.rows || [];
ok('index.json 标记 price_mode=source', idxFile.price_mode === 'source', String(idxFile.price_mode));
ok('index.json 不再写折扣系数', Number(idxFile.discount) === 1, String(idxFile.discount));
ok('商品行数 > 30000', rows.length > 30000, 'rows=' + rows.length);
/* 售价必须 ≤ 划线价，且不再出现「market*0.6」这类整数关系 */
let bad = 0, sixOff = 0, sample = 0;
for (const r of rows) {
  const sale = Number(r[4]) || 0, market = Number(r[3]) || 0;
  if (!sale || !market) { bad++; continue; }
  if (sale > market) bad++;
  if (Math.round((market * 0.6) / 100) * 100 === sale && market !== sale) sixOff++;
  sample++;
}
ok('全部售价 ≤ 划线价', bad === 0, 'bad=' + bad);
ok('不再按 6 折算价（抽样命中率 < 1%）', sixOff / Math.max(sample, 1) < 0.01, sixOff + '/' + sample);
ok('首页 HTML 含特惠专区 slot', /id="special-slot"/.test(await (await get('/')).text()));
const spRes = await get('/data/special.json');
ok('/data/special.json 200', spRes.status === 200, 'status=' + spRes.status);
const sp = await spRes.json().catch(() => null);
ok('特惠专区有商品', !!(sp && Array.isArray(sp.items) && sp.items.length > 0), sp ? 'n=' + sp.items.length : 'null');
ok('特惠专区商品带源站价', !!(sp && sp.items.every((i) => Number(i.sale) > 0 && Number(i.market_price) > 0)));
ok('特惠专区售价对齐源站（sale ≤ market）', !!(sp && sp.items.every((i) => Number(i.sale) <= Number(i.market_price) + 1)));
ok('特惠专区带倒计时 endAt', !!(sp && Number(sp.endAt) > 0));
/* 引流款 6 折：划线价 = 源站售价，售价 = round(源站售价 × discount / 100) × 100 */
const spDisc = sp && Number(sp.discount) > 0 ? Number(sp.discount) : 1;
ok('特惠专区折扣配置为 0.6', Math.abs(spDisc - 0.6) < 1e-9, String(spDisc));
ok('特惠专区划线价 = 源站售价',
  !!(sp && sp.items.every((i) => Number(i.market_price) === Number(i.source_price))), '');
ok('特惠专区售价 = 源站售价 × 0.6（取整到 100）',
  !!(sp && sp.items.every((i) => Number(i.sale) === Math.round((Number(i.source_price) * 0.6) / 100) * 100)), '');
/* 数据分片里这 5 个 SKU 也必须是特惠价（详情页/购物车/结账一致） */
const spRows = (sp ? sp.items : []).map((i) => rows.find((r) => String(r[0]) === String(i.id))).filter(Boolean);
ok('特惠 SKU 已进入商品索引', spRows.length === (sp ? sp.items.length : 0), spRows.length + '/' + (sp ? sp.items.length : 0));
ok('索引内特惠 SKU 售价与专区一致',
  spRows.length > 0 && spRows.every((r, k) => Number(r[4]) === Number(sp.items[k].sale) && Number(r[3]) === Number(sp.items[k].market_price)), '');
/* 详情分片：sale / price / is_special 一致 */
let spDetailOk = 0, spDetailBad = [];
for (const it of (sp ? sp.items : [])) {
  const bk = path.join(ROOT, 'data', 'p', Math.floor(it.id / 500) + '.json');
  try {
    const b = JSON.parse(fs.readFileSync(bk, 'utf8'));
    const d = b[String(it.id)];
    if (d && Number(d.sale) === Number(it.sale) && Number(d.price) === Number(it.sale) && d.is_special === true) spDetailOk++;
    else spDetailBad.push(it.id + ':' + (d ? d.sale + '/' + d.price + '/' + d.is_special : 'missing'));
  } catch (e) { spDetailBad.push(it.id + ':read'); }
}
ok('详情分片特惠价一致且标记 is_special', spDetailBad.length === 0, spDetailBad.join(','));
const homeJs = fs.readFileSync(path.join(siteDir, 'assets', 'home.js'), 'utf8');
ok('home.js 渲染特惠专区', /function special\(/.test(homeJs) && /special-slot/.test(homeJs));
ok('home.js 拉取 special.json', /data\/special\.json/.test(homeJs));

/* ---------- 11. 已移除：安全页 / 促销弹窗（防回归） ---------- */
console.log('\n[9] 已移除的模块');
ok('不存在安全页（/safe）', (await get('/safe')).status === 404);
ok('不存在 safe.html', (await get('/safe.html')).status === 404);
ok('不存在 promo.js', (await get('/assets/promo.js')).status === 404);
const mw = fs.readFileSync(path.join(ROOT, 'functions/_middleware.js'), 'utf8');
ok('中间件不再做国家分流', !/cf\.country/.test(mw) && !/SAFE_ASSET/.test(mw));
const homeHtml = await (await get('/')).text();
ok('页面不加载 promo.js', !/assets\/promo\.js/.test(homeHtml));
ok('页面不加载弹窗样式', !/hs-promo/.test(homeHtml));

console.log(`\n[verify] pass=${pass} fail=${fail}`);
if (fail) { console.log('FAILURES:'); fails.forEach((f) => console.log('  -', f)); process.exit(1); }
