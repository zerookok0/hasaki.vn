/* 首页渲染：完全按源站 /mobile/v4/main/block 的区块结构
 * 顺序：SlideBanner（轮播）→ Shortcut（快捷入口）→ DEAL ĐỈNH（Flash）→
 *       DEALS ĐANG DIỄN RA（横滑）→ TÌM KIẾM NHIỀU NHẤT（热搜词）→
 *       THƯƠNG HIỆU NỔI BẬT（品牌墙）→ DANH MỤC NGÀNH HÀNG（类目瓷片）
 */
(function () {
  'use strict';
  var HS = window.HS;

  function esc(s) { return HS.esc(s); }

  /* ---------- 1. 轮播 ---------- */
  function slider(d) {
    var el = HS.q('#hero-slot');
    if (!el) return;
    var list = d.banners || [];
    if (!list.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="hero-slider" id="hero-slider">' +
      list.map(function (b, i) {
        return '<a class="hero-slide' + (i === 0 ? ' on' : '') + '" href="' + esc(b.url) + '" data-i="' + i + '">' +
          '<img src="' + esc(b.img) + '" alt="' + esc(b.name) + '"' + (i ? ' loading="lazy"' : '') + '></a>';
      }).join('') +
      '<button class="hero-nav prev" type="button" aria-label="Trước">&#10094;</button>' +
      '<button class="hero-nav next" type="button" aria-label="Sau">&#10095;</button>' +
      '<div class="hero-dots">' + list.map(function (b, i) {
        return '<button type="button" class="' + (i === 0 ? 'on' : '') + '" data-dot="' + i + '" aria-label="Slide ' + (i + 1) + '"></button>';
      }).join('') + '</div>' +
      '</div>';

    var slides = HS.qa('.hero-slide', el);
    var dots = HS.qa('[data-dot]', el);
    var cur = 0, timer = null;

    function go(i) {
      cur = (i + slides.length) % slides.length;
      slides.forEach(function (s, k) { s.classList.toggle('on', k === cur); });
      dots.forEach(function (d, k) { d.classList.toggle('on', k === cur); });
    }
    function start() { stop(); timer = setInterval(function () { go(cur + 1); }, 5000); }
    function stop() { if (timer) { clearInterval(timer); timer = null; } }

    var prev = HS.q('.hero-nav.prev', el);
    var next = HS.q('.hero-nav.next', el);
    if (prev) prev.addEventListener('click', function (e) { e.preventDefault(); go(cur - 1); start(); });
    if (next) next.addEventListener('click', function (e) { e.preventDefault(); go(cur + 1); start(); });
    dots.forEach(function (d) {
      d.addEventListener('click', function (e) { e.preventDefault(); go(Number(d.dataset.dot)); start(); });
    });
    el.addEventListener('mouseenter', stop);
    el.addEventListener('mouseleave', start);

    /* 触摸滑动 */
    var sx = 0;
    el.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; stop(); }, { passive: true });
    el.addEventListener('touchend', function (e) {
      var dx = e.changedTouches[0].clientX - sx;
      if (Math.abs(dx) > 40) go(cur + (dx < 0 ? 1 : -1));
      start();
    }, { passive: true });

    start();
  }

  /* ---------- 2. 快捷入口 ---------- */
  function shortcuts(d) {
    var el = HS.q('#quick-slot');
    if (!el) return;
    var items = d.shortcuts || [];
    if (!items.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="quickbar">' + items.map(function (s) {
      return '<a class="quick" href="' + esc(s.url) + '"><i><img src="' + esc(s.img) + '" alt=""></i><span>' + esc(s.title) + '</span></a>';
    }).join('') + '</div>';
  }

  /* ---------- 3. 特惠专区（引流位） ---------- */
  function special(d) {
    var el = HS.q('#special-slot');
    if (!el) return;
    var items = (d && d.items) || [];
    if (!items.length) { el.innerHTML = ''; return; }

    el.innerHTML =
      '<div class="sp-wrap">' +
        '<div class="sp-head">' +
          '<span class="sp-fire">🔥</span>' +
          '<div><div class="sp-t">' + esc(d.title || 'ƯU ĐÃI ĐẶC BIỆT') + '</div>' +
          (d.sub ? '<div class="sp-sub">' + esc(d.sub) + '</div>' : '') + '</div>' +
          '<div class="sp-clock"><span class="lab">Kết thúc sau</span>' +
            '<b data-sp-h>00</b><i>:</i><b data-sp-m>00</b><i>:</i><b data-sp-s>00</b>' +
          '</div>' +
        '</div>' +
        '<div class="sp-grid">' + items.map(function (p) {
          var off = HS.offPercent(p.market_price, HS.priceOf(p));
          return '<div class="sp-cell" data-sp="' + p.id + '">' +
            (off ? '<div class="sp-tag">TIẾT KIỆM ' + off + '%</div>' : '') +
            HS.cardHTML(p) +
            '<button class="sp-buy" type="button" data-buy="' + p.id + '">Mua ngay</button>' +
            '</div>';
        }).join('') + '</div>' +
      '</div>';

    /* 列数跟随商品数（5 款就 5 列，不留空位）；响应式在 CSS 里覆盖 */
    var grid = HS.q('.sp-grid', el);
    if (grid) {
      var cols = Math.max(1, Math.min(items.length, 6));
      grid.style.setProperty('--sp-cols', String(cols));
      if (cols <= 3) grid.style.setProperty('gap', '10px');
    }

    /* 引流位图片必须立刻出，不走 lazy */
    HS.qa('#special-slot .card-media img').forEach(function (img) {
      img.setAttribute('loading', 'eager');
      img.setAttribute('fetchpriority', 'high');
    });

    /* 倒计时 */
    var hEl = HS.q('[data-sp-h]', el), mEl = HS.q('[data-sp-m]', el), sEl = HS.q('[data-sp-s]', el);
    if (hEl && mEl && sEl) {
      var end = Number(d.endAt) || (Date.now() + (Number(d.hours) || 8) * 3600e3);
      if (end < Date.now()) { end = Date.now() + (Number(d.hours) || 8) * 3600e3; }
      (function tick() {
        var left = Math.max(0, end - Date.now());
        hEl.textContent = String(Math.floor(left / 3600e3)).padStart(2, '0');
        mEl.textContent = String(Math.floor(left % 3600e3 / 60e3)).padStart(2, '0');
        sEl.textContent = String(Math.floor(left % 60e3 / 1000)).padStart(2, '0');
        if (left <= 0) {
          try { sessionStorage.removeItem('hs_special_end'); } catch (e) {}
        }
        setTimeout(tick, 1000);
      })();
    }

    /* 加购 */
    var byId = {};
    items.forEach(function (p) { byId[String(p.id)] = p; });
    el.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('[data-buy]') : null;
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      var p = byId[btn.getAttribute('data-buy')];
      if (!p) return;
      HS.cart.add(p, 1);
      HS.toast('Đã thêm vào giỏ hàng');
      var badge = btn.textContent;
      btn.textContent = 'Đã thêm ✓';
      setTimeout(function () { btn.textContent = badge; }, 1200);
    });
  }

  /* ---------- 4. Flash（DEAL ĐỈNH） ---------- */
  function flash(d) {
    var el = HS.q('#flash-slot');
    if (!el) return;
    var items = d.flash || [];
    if (!items.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="flash-wrap">' +
      '<div class="flash-head"><span class="t">' + esc(d.flashTitle || 'DEAL ĐỈNH') + '</span>' +
      '<span class="flash-clock" data-flash-clock><b>00</b>:<b>00</b>:<b>00</b></span>' +
      '<a href="' + esc(d.flashUrl || '/deals') + '" style="margin-left:auto;color:#fff;font-size:12px">Xem tất cả</a></div>' +
      '<div class="flash-cards">' + items.slice(0, 6).map(function (p) { return HS.cardHTML(p); }).join('') + '</div></div>';
    var clock = HS.q('[data-flash-clock]', el);
    if (clock) {
      var end = Date.now() + 8 * 3600e3;
      (function tick() {
        var left = Math.max(0, end - Date.now());
        var h = Math.floor(left / 3600e3), m = Math.floor(left % 3600e3 / 60e3), s = Math.floor(left % 60e3 / 1000);
        clock.innerHTML = '<b>' + String(h).padStart(2, '0') + '</b>:<b>' + String(m).padStart(2, '0') + '</b>:<b>' + String(s).padStart(2, '0') + '</b>';
        setTimeout(tick, 1000);
      })();
    }
  }

  /* ---------- 4. DEALS ĐANG DIỄN RA（横滑） ---------- */
  function deals(d) {
    var el = HS.q('#subbanner-slot');
    if (!el) return;
    var items = d.deals || [];
    if (!items.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="section-head"><div class="section-title" style="color:#ff6a00">' + esc(d.dealsTitle) + '</div>' +
      '<a class="more" href="' + esc(d.dealsUrl) + '">Xem tất cả</a></div>' +
      '<div class="hscroll" id="deals-scroll">' + items.map(function (p) {
        return '<div class="hscroll-item">' + HS.cardHTML(p) + '</div>';
      }).join('') + '</div>';
    bindScroll(HS.q('#deals-scroll'));
  }

  function bindScroll(box) {
    if (!box) return;
    var pressed = false, startX = 0, startLeft = 0, moved = false;
    box.addEventListener('mousedown', function (e) {
      pressed = true; moved = false; startX = e.pageX; startLeft = box.scrollLeft;
      box.classList.add('dragging');
    });
    window.addEventListener('mouseup', function () { pressed = false; box.classList.remove('dragging'); });
    box.addEventListener('mousemove', function (e) {
      if (!pressed) return;
      var dx = e.pageX - startX;
      if (Math.abs(dx) > 4) moved = true;
      box.scrollLeft = startLeft - dx;
    });
    box.addEventListener('click', function (e) { if (moved) { e.preventDefault(); } }, true);
  }

  /* ---------- 5. TÌM KIẾM NHIỀU NHẤT（热搜词） ---------- */
  function topSearch(d) {
    var el = HS.q('#best-slot');
    if (!el) return;
    var items = d.topSearch || [];
    if (!items.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="section-head"><div class="section-title">' + esc(d.topSearchTitle) + '</div></div>' +
      '<div class="search-grid">' + items.map(function (s) {
        return '<div class="search-card"><div class="sc-head"><b>' + esc(s.title) + '</b><span>' + esc(s.sub) + '</span></div>' +
          '<div class="sc-imgs">' + (s.images || []).slice(0, 3).map(function (u, i) {
            return '<a href="' + esc((s.urls && s.urls[i]) || s.url) + '"><img src="' + esc(u) + '" alt=""></a>';
          }).join('') + '</div>' +
          '<a class="sc-more" href="' + esc(s.url) + '">Xem tất cả &rsaquo;</a></div>';
      }).join('') + '</div>';
  }

  /* ---------- 6. THƯƠNG HIỆU NỔI BẬT ---------- */
  function brands(d) {
    var el = HS.q('#brands-slot');
    if (!el) return;
    var items = d.brands || [];
    if (!items.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="section-head"><div class="section-title">' + esc(d.brandsTitle) + '</div>' +
      '<a class="more" href="/brands">Xem tất cả</a></div>' +
      '<div class="brand-grid">' + items.map(function (b) {
        return '<a class="brand-tile" href="' + esc(b.url) + '" title="' + esc(b.name) + '">' +
          '<img src="' + esc(b.img) + '" alt="' + esc(b.name) + '"></a>';
      }).join('') + '</div>';
  }

  /* ---------- 7. DANH MỤC NGÀNH HÀNG（类目瓷片） ---------- */
  function cats(d) {
    var el = HS.q('#cats-slot');
    if (!el) return;
    var items = d.cats || [];
    if (!items.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="section-head"><div class="section-title">' + esc(d.catsTitle) + '</div>' +
      '<a class="more" href="/catalog">Xem tất cả</a></div>' +
      '<div class="tile-grid">' + items.map(function (c) {
        return '<a class="tile" href="' + esc(c.url) + '"><i><img src="' + esc(c.img) + '" alt=""></i><span>' + esc(c.name) + '</span></a>';
      }).join('') + '</div>';
  }

  /* 顶部品牌条（用 brand block 的前几个 cover） */
  function brandbar(d) {
    var el = HS.q('#brandbar');
    if (!el) return;
    var logos = (d.brands || []).slice(0, 5).map(function (b) { return '<img src="' + esc(b.img) + '" alt="">'; }).join('');
    el.innerHTML = '<div class="wrap"><div class="brandbar-logos">' + logos + '</div></div>';
  }

  function boot() {
    HS.mountChrome('DANH MỤC');
    Promise.all([
      fetch('/data/home.json').then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; }),
      fetch('/data/special.json').then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
    ]).then(function (res) {
      var d = res[0] || {};
      var sp = res[1];
      brandbar(d); slider(d); shortcuts(d); special(sp || {}); flash(d); deals(d); topSearch(d); brands(d); cats(d);
      /* 源站区块顺序：轮播 → 快捷入口 → 特惠专区 → Flash → Deals → 热搜 → 品牌 → 类目 */
      var main = HS.q('#home-main');
      if (main) {
        ['#hero-slot', '#quick-slot', '#special-slot', '#flash-slot', '#subbanner-slot', '#best-slot', '#brands-slot', '#cats-slot']
          .forEach(function (sel) {
            var n = HS.q(sel);
            if (n && n.parentNode === main) main.appendChild(n);
          });
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
