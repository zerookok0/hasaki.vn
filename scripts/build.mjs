/**
 * 构建 dist/：site + public + data + bp → dist
 * 规则：
 *  - site/*.html 复制到 dist 根，并为每个页面额外生成 <name>/index.html（尾斜杠形态也 200，契约 §2）
 *  - public/* 直接铺到 dist 根（_headers / _redirects / favicon）
 *  - data/ → dist/data，bp/ → dist/bp（一个字节不改）
 *  - 资产版本号：给 HTML 里的 /assets/*.js|css 追加 ?v=<内容哈希>，
 *    否则 CDN 上的旧缓存（曾配 immutable）会让用户拿到过期的 JS，页面功能静默失效
 *  - functions/ 由 Pages 直接读取，不参与构建
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');
const SITE = path.join(ROOT, 'site');
const PUBLIC = path.join(ROOT, 'public');
const DATA = path.join(ROOT, 'data');
const BP = path.join(ROOT, 'bp');

/* 需要同时提供 <name>/index.html 的页面（契约要求 /checkout 接受尾斜杠且不 301） */
const DIR_PAGES = [
  'checkout', 'product', 'catalog', 'search', 'cart', 'login', 'register',
  'account', 'policy', 'deals', 'brands',
];

function rm(p) { fs.rmSync(p, { recursive: true, force: true }); }
function cpDir(src, dst, filter) {
  if (!fs.existsSync(src)) return 0;
  fs.mkdirSync(dst, { recursive: true });
  let n = 0;
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) n += cpDir(s, d, filter);
    else if (!filter || filter(s, e.name)) { fs.copyFileSync(s, d); n++; }
  }
  return n;
}

rm(DIST);
fs.mkdirSync(DIST, { recursive: true });

/* 1) 页面（原样复制；不再注入任何全局脚本 / 不再有安全页） */
let pages = 0;
for (const e of fs.readdirSync(SITE, { withFileTypes: true })) {
  if (e.isFile() && e.name.endsWith('.html')) {
    fs.copyFileSync(path.join(SITE, e.name), path.join(DIST, e.name));
    pages++;
  }
}
for (const name of DIR_PAGES) {
  const src = path.join(SITE, name + '.html');
  if (!fs.existsSync(src)) continue;
  const dir = path.join(DIST, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(src, path.join(dir, 'index.html'));
  pages++;
}

/* 2) 静态资源 */
const assets = cpDir(path.join(SITE, 'assets'), path.join(DIST, 'assets'));

/* 2b) 资产版本号：按 assets 里 js/css 的内容算一个短哈希，
      再给 dist 里所有 HTML 的 /assets/*.js|css 引用加上 ?v=<hash>。
      —— 换 URL 比「指望 CDN 缓存及时失效」可靠：旧缓存再旧也命中不到新地址。 */
const versionOf = (files) => {
  const h = crypto.createHash('sha1');
  for (const f of files.sort()) h.update(f).update(fs.readFileSync(path.join(DIST, 'assets', f)));
  return h.digest('hex').slice(0, 10);
};
const assetFiles = fs.readdirSync(path.join(DIST, 'assets'))
  .filter((f) => /\.(js|css)$/.test(f));
const ASSET_V = versionOf(assetFiles);
console.log('[build] asset version =', ASSET_V, '(' + assetFiles.length + ' files)');

function versionHtml(file) {
  const before = fs.readFileSync(file, 'utf8');
  const after = before.replace(/\/assets\/([A-Za-z0-9_.-]+\.(?:js|css))(?=["')\s])/g,
    (m, name) => '/assets/' + name + '?v=' + ASSET_V);
  if (after !== before) fs.writeFileSync(file, after);
  return after !== before;
}
const walkHtml = (dir) => {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) n += walkHtml(p);
    else if (e.name.endsWith('.html')) { if (versionHtml(p)) n++; }
  }
  return n;
};
const versioned = walkHtml(DIST);
console.log('[build] html versioned =', versioned);

/* 3) public */
const pub = cpDir(PUBLIC, DIST);

/* 4) data */
const dataCount = cpDir(DATA, path.join(DIST, 'data'));

/* 5) bp（原样） */
const bpCount = cpDir(BP, path.join(DIST, 'bp'));

/* 6) robots.txt */
fs.writeFileSync(path.join(DIST, 'robots.txt'), [
  'User-agent: *',
  'Allow: /',
  'Disallow: /api/',
  'Disallow: /order/',
  'Sitemap: /sitemap.xml',
  '',
].join('\n'));

/* 7) sitemap.xml（首页/类目/品牌/政策） */
const cats = fs.existsSync(path.join(DATA, 'categories.json'))
  ? JSON.parse(fs.readFileSync(path.join(DATA, 'categories.json'), 'utf8')) : [];
const urls = ['/', '/catalog', '/deals', '/brands', '/policy?slug=terms', '/policy?slug=privacy']
  .concat(cats.filter((c) => c.level <= 2).slice(0, 300).map((c) => '/catalog?slug=' + encodeURIComponent(c.slug)));
fs.writeFileSync(path.join(DIST, 'sitemap.xml'),
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls.map((u) => '  <url><loc>' + u.replace(/&/g, '&amp;') + '</loc></url>').join('\n') +
  '\n</urlset>\n');

const total = pages + assets + pub + dataCount + bpCount;
console.log(`[build] pages=${pages} assets=${assets} public=${pub} data=${dataCount} bp=${bpCount} total=${total}`);
console.log('[build] dist =', DIST);
