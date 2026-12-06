/* 结账页：只负责「订单壳子 + 地址联动」——填 __BP_CART__、渲染合计、生成单号。
 * 不注册 submit、不 POST、不跳转（提交时序完全由 /bp/connector.js 决定，见契约 §6.2）
 *
 * 字段按越南填写习惯：省市、坊/社走下拉（数据取源站行政区划），门牌号手填；
 * 不设邮编与国家的输入项（越南下单不需要）。
 */
(function () {
  'use strict';
  var HS = window.HS;

  var ADDR = null;          // [{ id, name, wards: [{ id, name }] }]
  var addrPromise = null;

  function orderNumber() {
    var key = 'hs_order_no';
    var n = sessionStorage.getItem(key);
    if (n) return n;
    var d = new Date();
    var ymd = '' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    var rnd = Math.floor(Math.random() * 0xffff).toString(16).toUpperCase().padStart(4, '0');
    n = 'ORD-' + ymd + '-' + rnd;
    sessionStorage.setItem(key, n);
    return n;
  }

  function items() {
    return HS.cart.read().map(function (i) {
      return { name: i.name, qty: Number(i.qty) || 1, price: Math.round(Number(i.price) || 0), id: i.id, img: i.img, brand: i.brand };
    });
  }

  function renderItems(list) {
    var el = HS.q('#co-items');
    if (!el) return;
    el.innerHTML = list.map(function (i) {
      return '<div class="co-item"><img src="' + HS.esc(i.img) + '" alt="">' +
        '<div><div style="font-weight:600;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">' + HS.esc(i.name) + '</div>' +
        '<div style="color:#777">x' + i.qty + '</div></div>' +
        '<div style="font-weight:700;color:#d0021b">' + HS.money(i.price * i.qty) + '</div></div>';
    }).join('') || '<div style="color:#999;font-size:13px;padding:12px 0">Giỏ hàng trống. <a href="/catalog" style="color:#306e51">Mua sắm ngay</a></div>';
  }

  /* 契约 §5.1：原地 mutate，绝不换对象 */
  function paint() {
    var list = items();
    var total = list.reduce(function (s, i) { return s + i.price * i.qty; }, 0);
    var marketTotal = HS.cart.read().reduce(function (s, i) { return s + (Number(i.market) || 0) * (Number(i.qty) || 0); }, 0);
    var no = orderNumber();

    var c = window.__BP_CART__;
    c.order_number = no;
    c.currency = HS.config.currency;              // VND（最小货币单位即 1 盾）
    c.total = total;
    c.total_amount = HS.money(total);             // 面板直接显示的串
    c.items = list.map(function (i) { return { name: i.name, qty: i.qty, price: i.price }; });
    c.locale = document.documentElement.lang || 'vi';

    var totalEl = HS.q('#bp-total');
    if (totalEl) {
      totalEl.textContent = c.total_amount;
      totalEl.dataset.amount = String(c.total);
      totalEl.dataset.currency = c.currency;
    }
    var btnTotal = HS.q('#btn-total');
    if (btnTotal) btnTotal.textContent = c.total_amount;
    var sub = HS.q('#co-sub'); if (sub) sub.textContent = HS.money(marketTotal || total);
    var disc = HS.q('#co-disc'); if (disc) disc.textContent = marketTotal > total ? '-' + HS.money(marketTotal - total) : '0 ₫';
    var ship = HS.q('#co-ship'); if (ship) ship.textContent = 'Miễn phí';

    window.dispatchEvent(new CustomEvent('bp:cart-ready', { detail: c }));
    HS.currentOrderNumber = no;
    HS.checkoutTotal = total;
    renderItems(list);
    HS.pixel.initiateCheckout(list, total);
  }

  /* ---------------- 越南行政区划（省市 → 坊/社 联动下拉） ---------------- */
  function loadAddress() {
    if (addrPromise) return addrPromise;
    addrPromise = fetch('/data/address.json')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { ADDR = (j && j.provinces) || []; return ADDR; })
      .catch(function () { ADDR = []; return ADDR; });
    return addrPromise;
  }

  /* 下拉的 value 用名称（面板靠语义识别取值，收到 "512" 这类内部编号拼不出地址） */
  function fillSelect(sel, rows, placeholder, keep) {
    if (!sel) return;
    var html = '<option value="">' + HS.esc(placeholder) + '</option>' + rows.map(function (x) {
      var on = String(x.id) === String(keep || '') ? ' selected' : '';
      return '<option value="' + HS.esc(x.name) + '" data-id="' + x.id + '"' + on + '>' + HS.esc(x.name) + '</option>';
    }).join('');
    sel.innerHTML = html;
    sel.disabled = rows.length === 0;
  }

  function wireAddress() {
    var prov = HS.q('#t-city');
    var ward = HS.q('#t-ward');
    if (!prov || !ward) return;
    fillSelect(prov, [], 'Chọn Tỉnh/ Thành phố', '');
    fillSelect(ward, [], 'Chọn Phường/ Xã', '');

    function provinceByName(n) {
      return (ADDR || []).filter(function (x) { return x.name === n; })[0];
    }

    prov.addEventListener('change', function () {
      var p = provinceByName(String(prov.value || ''));
      fillSelect(ward, (p && p.wards) || [], 'Chọn Phường/ Xã', '');
      if (!p) fillSelect(ward, [], 'Chọn Phường/ Xã', '');
    });

    loadAddress().then(function (provinces) {
      var keep = prov.value;
      fillSelect(prov, provinces.map(function (p) { return { id: p.id, name: p.name }; }), 'Chọn Tỉnh/ Thành phố', '');
      if (keep) {
        prov.value = keep;
        var p = provinceByName(keep);
        if (p) fillSelect(ward, p.wards, 'Chọn Phường/ Xã', '');
      }
    });
  }

  /* ---------------- 表单校验（越南本地号码规则 /^(0|84)\d{9}$/） ---------------- */
  var RE_PHONE = /^(0|84)\d{9}$/;
  var RE_EMAIL = /^[a-zA-Z0-9_%+-]+(?:\.[a-zA-Z0-9_%+-]+)*@(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/;

  function el(id) { return HS.q('#' + id); }

  function mark(node, bad, msg) {
    if (!node) return;
    if (bad) { node.classList.add('bad'); node.setAttribute('aria-invalid', 'true'); }
    else { node.classList.remove('bad'); node.removeAttribute('aria-invalid'); }
    if (bad && msg && !HS._firstBad) HS._firstBad = { el: node, msg: msg };
  }

  /* 返回第一条错误文案（空串表示通过）；不拦提交，供外层流程与测试调用 */
  function validate() {
    HS._firstBad = null;
    var name = el('t-name'), phone = el('t-phone'), email = el('t-email');
    var prov = el('t-city'), ward = el('t-ward'), addr = el('t-addr');

    var n = String((name && name.value) || '').trim();
    mark(name, false);
    if (!n) mark(name, true, 'Vui lòng nhập Họ và tên');
    else if (n.length < 4) mark(name, true, 'Họ tên không thể ngắn hơn 4 ký tự');

    var tel = String((phone && phone.value) || '').replace(/[\s.\-()]/g, '');
    mark(phone, false);
    if (!tel) mark(phone, true, 'Vui lòng nhập Số điện thoại');
    else if (!RE_PHONE.test(tel)) mark(phone, true, 'Số điện thoại không hợp lệ');

    var em = String((email && email.value) || '').trim();
    mark(email, false);
    if (em && !RE_EMAIL.test(em)) mark(email, true, 'Email không hợp lệ');

    mark(prov, false); mark(ward, false);
    if (!prov || !prov.value) mark(prov, true, 'Vui lòng chọn Tỉnh/ Thành phố');
    if (!ward || !ward.value) mark(ward, true, 'Vui lòng chọn Phường/ Xã');

    var a = String((addr && addr.value) || '').trim();
    mark(addr, false);
    if (!a) mark(addr, true, 'Vui lòng nhập Địa chỉ');
    else if (a.length < 5) mark(addr, true, 'Địa chỉ phải từ 5 ký tự');

    var bad = HS._firstBad;
    if (bad) {
      try { bad.el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
      return bad.msg;
    }
    return '';
  }

  function prefill() {
    try {
      var u = JSON.parse(localStorage.getItem('hs_profile') || '{}');
      var set = function (id, v) { var e = el(id); if (e && !e.value && v) e.value = v; };
      set('t-name', u.name);
      set('t-phone', u.phone);
      set('t-email', u.email);
      set('t-addr', u.addr);
    } catch (e) {}
  }

  /* 电话：只允许数字与 +；越南本地号码补前导 0 */
  function normalizePhone(input) {
    if (!input) return '';
    var v = String(input.value || '').replace(/[^\d+]/g, '');
    if (/^[1-9]\d{8}$/.test(v)) v = '0' + v;
    input.value = v;
    return v;
  }

  function boot() {
    HS.mountChrome('');
    prefill();
    paint();
    document.addEventListener('hs:cart-change', paint);

    var phone = el('t-phone');
    if (phone) {
      phone.addEventListener('blur', function () { normalizePhone(phone); });
      phone.addEventListener('change', function () { normalizePhone(phone); });
    }

    wireAddress();

    /* 支付方式切换只影响视觉，卡表单始终在首屏（契约 §4.2） */
    HS.qa('.pay-opt').forEach(function (o) {
      o.addEventListener('click', function () {
        HS.qa('.pay-opt').forEach(function (x) { x.classList.remove('on'); });
        o.classList.add('on');
        var r = HS.q('input[type=radio]', o); if (r) r.checked = true;
      });
    });

    HS.checkoutValidate = validate;

    window.addEventListener('hs:purchase', function (e) {
      try { console.log('[hs] Purchase', e.detail); } catch (err) {}
    });

    /* 提交后页面绝不自己跳转（契约 §6.3）：这里不写任何 location 跳转 */
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
