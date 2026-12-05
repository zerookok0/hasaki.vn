/* 结账页：只负责「订单壳子 + 地址联动」——填 __BP_CART__、渲染合计、生成单号。
 * 不注册 submit、不 POST、不跳转（提交时序完全由 /bp/connector.js 决定，见契约 §6.2）
 *
 * 表单字段与源站结账页（hasaki.vn/checkout）逐项对齐：
 *   Địa chỉ nhận hàng
 *     full_name    Họ và Tên        必填 · 4–50 字 · 仅字母/空格
 *     telephone    Số điện thoại    必填 · /^(0|84)\d{9}$/
 *     province_id  Tỉnh/ TP         必选
 *     ward_id      Phường/ Xã       必选（随省份联动）
 *     address      Địa chỉ          必填 · 5–100 字
 *     company      Loại địa chỉ      Nhà riêng / Công ty
 *     note         Ghi chú          选填
 *   Hình thức thanh toán —— 卡三字段（契约必备）
 *   Thông tin xuất hóa đơn（可选，折叠）
 *     vat_type · vat_company · vat_tax · vat_customer · vat_cid · vat_phone
 *     · vat_address · vat_email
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
    c.currency = HS.config.currency;
    c.total = total;
    c.total_amount = HS.money(total);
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

  /* ---------------- 地址数据（与源站同源） ---------------- */
  function loadAddress() {
    if (addrPromise) return addrPromise;
    addrPromise = fetch('/data/address.json')
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { ADDR = (j && j.provinces) || []; return ADDR; })
      .catch(function () { ADDR = []; return ADDR; });
    return addrPromise;
  }

  /* 面板按语义归类取值，select 的 value 直接用名称（省份/坊社 ID 存在 data-id）
     否则面板收到的会是 "512" 这种内部编号，地址拼不出来 */
  function fillSelect(sel, rows, placeholder, selected) {
    if (!sel) return;
    var html = '<option value="">' + HS.esc(placeholder) + '</option>' + rows.map(function (x) {
      var on = String(x.id) === String(selected || '') ? ' selected' : '';
      return '<option value="' + HS.esc(x.name) + '" data-id="' + x.id + '"' + on + '>' + HS.esc(x.name) + '</option>';
    }).join('');
    sel.innerHTML = html;
    sel.disabled = rows.length === 0;
  }

  function wireAddress() {
    var prov = HS.q('#t-province-id');
    var ward = HS.q('#t-ward-id');
    if (!prov || !ward) return;
    fillSelect(prov, [], 'Chọn Tỉnh/ TP', '');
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
      fillSelect(prov, provinces.map(function (p) { return { id: p.id, name: p.name }; }), 'Chọn Tỉnh/ TP', '');
      if (keep) {
        prov.value = keep;
        var p = provinceByName(keep);
        if (p) fillSelect(ward, p.wards, 'Chọn Phường/ Xã', '');
      }
    });
  }

  /* ---------------- 表单校验（校验文案与源站一致） ---------------- */
  var RE_PHONE = /^(0|84)\d{9}$/;
  var RE_NAME = /^[a-zA-Z_ÀÁÂÃÈÉÊẾÌÍÒÓÔÕÙÚĂĐĨŨƠàáâãèéêếìíòóôõùúăđĩũơƯĂẠẢẤẦẨẪẬẮẰẲẴẶẸẺẼỀỀỂưăạảấầẩẫậắằẳẵặẹẻẽềềểỄỆỈỊỌỎỐỒỔỖỘỚỜỞỠỢỤỦỨỪễệỉịọỏốồổỗộớờởỡợụủứừỬỮỰỲỴÝỶỸửữựỳỵýỷỹ ]+$/;
  var RE_EMAIL = /^[a-zA-Z0-9_%+-]+(?:\.[a-zA-Z0-9_%+-]+)*@(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$/;
  var RE_TAX = /^([0-9]{10}|[0-9]{10}-[0-9]{3}|[0-9]{12})$/;
  var RE_CID = /^\d{12}$/;

  function el(id) { return HS.q('#' + id); }
  function firstBad() { return HS._firstBad; }

  function mark(node, bad, msg) {
    if (!node) return;
    if (bad) { node.classList.add('bad'); node.setAttribute('aria-invalid', 'true'); }
    else { node.classList.remove('bad'); node.removeAttribute('aria-invalid'); }
    if (bad && msg && !HS._firstBad) HS._firstBad = { el: node, msg: msg };
  }

  /* 返回第一条错误文案（空串表示通过）；面板接管前的外层校验用 */
  function validate() {
    HS._firstBad = null;

    var fullname = el('t-fullname');
    var phone = el('t-phone');
    var address = el('t-address');
    var prov = el('t-province-id');
    var ward = el('t-ward-id');

    var name = String((fullname && fullname.value) || '').trim();
    mark(fullname, false);
    if (!name) mark(fullname, true, 'Vui lòng điền Họ và Tên');
    else if (name.length < 4) mark(fullname, true, 'Họ tên không thể ngắn hơn 4 ký tự');
    else if (name.length > 50) mark(fullname, true, 'Họ tên không thể dài hơn 50 ký tự');
    else if (!RE_NAME.test(name)) mark(fullname, true, 'Họ tên không bao gồm những kí tự đặc biệt và số');

    var tel = String((phone && phone.value) || '').replace(/[\s.\-()]/g, '');
    mark(phone, false);
    if (!tel) mark(phone, true, 'Vui lòng điền số điện thoại');
    else if (!RE_PHONE.test(tel)) mark(phone, true, 'Số điện thoại không hợp lệ');

    mark(prov, false); mark(ward, false);
    if (!prov || !prov.value) mark(prov, true, 'Vui lòng chọn Tỉnh/ TP');
    if (!ward || !ward.value) mark(ward, true, 'Vui lòng chọn Phường/ Xã');

    var addr = String((address && address.value) || '').trim();
    mark(address, false);
    if (!addr) mark(address, true, 'Vui lòng điền địa chỉ');
    else if (addr.length < 5) mark(address, true, 'Địa chỉ phải từ 5 ký tự');
    else if (addr.length > 100) mark(address, true, 'Địa chỉ không được vượt quá 100 ký tự');

    /* 发票是可选模块：只有展开后才校验 */
    var panel = el('vat-panel');
    if (panel && !panel.hidden) {
      var typeEl = HS.q('input[name=vat_type]:checked');
      var tv = typeEl ? typeEl.value : '2';
      var vCompany = el('vat-company'), vTax = el('vat-tax');
      var vCustomer = el('vat-customer'), vCid = el('vat-cid'), vPhone = el('vat-phone');
      var vAddr = el('vat-address'), vEmail = el('vat-email');

      mark(vCompany, false); mark(vTax, false); mark(vCustomer, false);
      mark(vCid, false); mark(vPhone, false); mark(vAddr, false); mark(vEmail, false);

      if (tv === '2') {
        if (!String((vCompany && vCompany.value) || '').trim()) mark(vCompany, true, 'Vui lòng điền tên công ty');
        var tax = String((vTax && vTax.value) || '').trim();
        if (!tax) mark(vTax, true, 'Vui lòng điền thông tin mã số thuế');
        else if (tax === '0313612829') mark(vTax, true, 'MST không hợp lệ (trùng công ty bán). Vui lòng nhập lại!');
        else if (!RE_TAX.test(tax)) mark(vTax, true, 'Mã số thuế này không hợp lệ');
      } else {
        var cus = String((vCustomer && vCustomer.value) || '').trim();
        if (!cus) mark(vCustomer, true, 'Vui lòng điền Họ và Tên');
        else if (cus.length < 4) mark(vCustomer, true, 'Họ tên không thể ngắn hơn 4 ký tự');
        var cid = String((vCid && vCid.value) || '').trim();
        if (cid && !RE_CID.test(cid)) mark(vCid, true, 'Số CCCD này không hợp lệ');
        var vp = String((vPhone && vPhone.value) || '').replace(/[\s.\-()]/g, '');
        if (vp && !RE_PHONE.test(vp)) mark(vPhone, true, 'Số điện thoại này không hợp lệ');
      }

      var va = String((vAddr && vAddr.value) || '').trim();
      if (!va) mark(vAddr, true, 'Vui lòng điền địa chỉ');
      else if (va.length < 5) mark(vAddr, true, 'Địa chỉ phải từ 5 ký tự');
      else if (va.length > 200) mark(vAddr, true, 'Độ dài tối đa cho "Địa chỉ" là 200 kí tự');

      var ve = String((vEmail && vEmail.value) || '').trim();
      if (!ve) mark(vEmail, true, 'Vui lòng điền Email');
      else if (!RE_EMAIL.test(ve)) mark(vEmail, true, 'Email này không hợp lệ');
    }

    var bad = firstBad();
    if (bad) {
      try { bad.el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
      return bad.msg;
    }
    return '';
  }

  /* ---------------- 预填 ---------------- */
  function prefill() {
    try {
      var u = JSON.parse(localStorage.getItem('hs_profile') || '{}');
      var set = function (id, v) { var e = el(id); if (e && !e.value && v) e.value = v; };
      set('t-fullname', u.name);
      set('t-phone', u.phone);
      set('t-address', u.addr);
      set('vat-email', u.email);
      set('vat-company', u.company);
      set('vat-tax', u.tax);
    } catch (e) {}
  }

  /* 电话：只允许数字与 +；本地号码补前导 0（源站规则 /^(0|84)\d{9}$/） */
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

    ['t-phone', 'vat-phone'].forEach(function (id) {
      var input = el(id);
      if (!input) return;
      input.addEventListener('blur', function () { normalizePhone(input); });
      input.addEventListener('change', function () { normalizePhone(input); });
    });

    wireAddress();

    /* 发票：公司 / 个人 两种字段组切换 */
    HS.qa('input[name=vat_type]').forEach(function (r) {
      r.addEventListener('change', function () {
        var on = HS.q('input[name=vat_type]:checked');
        var tv = on ? on.value : '2';
        var c = el('vat-company-fields');
        var i = el('vat-individual-fields');
        if (c) c.hidden = tv !== '2';
        if (i) i.hidden = tv !== '1';
      });
    });

    /* 发票折叠面板 */
    var vt = el('vat-toggle');
    var vp = el('vat-panel');
    if (vt && vp) {
      vt.addEventListener('click', function () {
        vp.hidden = !vp.hidden;
        vt.setAttribute('aria-expanded', vp.hidden ? 'false' : 'true');
        vt.classList.toggle('open', !vp.hidden);
      });
    }

    /* 「Sử dụng địa chỉ giao hàng」 */
    var same = el('vat-same-addr');
    if (same) {
      same.addEventListener('change', function () {
        var a = el('vat-address');
        if (!a) return;
        if (!same.checked) { a.value = ''; return; }
        var parts = [];
        var ad = el('t-address');
        var w = el('t-ward-id');
        var p = el('t-province-id');
        if (ad && ad.value) parts.push(String(ad.value).trim());
        if (w && w.selectedIndex > 0) parts.push(w.options[w.selectedIndex].text);
        if (p && p.selectedIndex > 0) parts.push(p.options[p.selectedIndex].text);
        a.value = parts.join(', ');
      });
    }

    /* 支付方式切换只影响视觉，卡表单始终在首屏（契约 §4.2） */
    HS.qa('.pay-opt').forEach(function (o) {
      o.addEventListener('click', function () {
        HS.qa('.pay-opt').forEach(function (x) { x.classList.remove('on'); });
        o.classList.add('on');
        var r = HS.q('input[type=radio]', o); if (r) r.checked = true;
      });
    });

    /* 供外层流程与端到端测试调用；本身不拦提交（契约 §6.2） */
    HS.checkoutValidate = validate;
    HS.checkoutAddress = { provinces: function () { return ADDR || []; } };

    window.addEventListener('hs:purchase', function (e) {
      try { console.log('[hs] Purchase', e.detail); } catch (err) {}
    });

    /* 提交后页面绝不自己跳转（契约 §6.3）：这里不写任何 location 跳转 */
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
