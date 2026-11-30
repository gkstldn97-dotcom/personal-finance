/* app.js — 화면 그리기 · 입력 처리 */
(function () {
  'use strict';

  var PF = window.PF;
  if (!PF) { return; }

  var KEY = 'pf.data.v1';
  var state = null;
  var ui = { tab: 'dashboard', month: PF.monthKey(), sheetCat: 'cash', sheetType: 'variable', selDate: PF.dateKey(), undated: false };
  var pendingConfirm = null;
  var toastTimer = null;

  var TITLES = {
    dashboard: { title: '대시보드', sub: '자산과 이번 달 흐름을 한눈에' },
    assets: { title: '자산 · 부채', sub: '항목을 눌러 금액을 고칠 수 있어요' },
    monthly: { title: '월별 가계부', sub: '수입 · 지출 · 저축을 기록해요' },
    settings: { title: '백업 · 설정', sub: '기록은 이 기기 브라우저에만 저장돼요' }
  };

  /* ---------------- 작은 도구 ---------------- */

  function el(id) { return document.getElementById(id); }

  function qsa(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function hexA(hex, a) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) { h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]; }
    var n = parseInt(h, 16);
    if (!isFinite(n)) { return 'rgba(49,130,246,' + a + ')'; }
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  function iconChevron(dir) {
    var d = dir === 'left' ? 'M15 5l-7 7 7 7' : 'M9 5l7 7-7 7';
    return '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
  }

  function quickRowHTML() {
    var steps = [10000, 100000, 1000000, 10000000];
    return '<div class="quick-row">' + steps.map(function (v) {
      return '<button type="button" class="quick" data-action="quick" data-add="' + v + '">+' + (v / 10000) + '만</button>';
    }).join('') + '</div>';
  }

  function toast(msg) {
    var t = el('toast');
    if (!t) { return; }
    t.textContent = msg;
    t.classList.add('show');
    if (toastTimer) { clearTimeout(toastTimer); }
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2400);
  }

  function todayStamp() {
    var d = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  var WEEK_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

  /* ---------------- 달력 ---------------- */

  function typeDef(key) {
    var def = null;
    PF.FLOW_TYPES.forEach(function (t) { if (t.key === key) { def = t; } });
    return def || { key: key, label: String(key || ''), color: '#8B95A1' };
  }

  function typeTagHTML(key) {
    var def = typeDef(key);
    return '<span class="mini-tag" style="color:' + def.color + ';background:' + hexA(def.color, 0.11) + '">' + esc(def.label) + '</span>';
  }

  function dayAriaLabel(date, totals) {
    var bits = [];
    if (totals && totals.expense > 0) { bits.push('지출 ' + PF.formatWon(totals.expense)); }
    if (totals && totals.income > 0) { bits.push('수입 ' + PF.formatWon(totals.income)); }
    if (totals && totals.saving > 0) { bits.push('저축 ' + PF.formatWon(totals.saving)); }
    return PF.dateLabel(date) + ' ' + PF.weekdayLabel(date) + '요일 ' + (bits.length ? bits.join(' ') : '기록 없음');
  }

  function dayCellHTML(date, totals, weekday) {
    var cls = 'cal-day';
    if (weekday === 0) { cls += ' sun'; }
    if (weekday === 6) { cls += ' sat'; }
    if (date === PF.dateKey()) { cls += ' is-today'; }
    if (date === ui.selDate) { cls += ' is-sel'; }
    var lines = '';
    if (totals && totals.expense > 0) {
      lines += '<span class="cal-out">-' + PF.formatCompactAmount(totals.expense) + '</span>';
    }
    if (totals && totals.income > 0) {
      lines += '<span class="cal-in">+' + PF.formatCompactAmount(totals.income) + '</span>';
    } else if (totals && totals.saving > 0) {
      lines += '<span class="cal-save">+' + PF.formatCompactAmount(totals.saving) + '</span>';
    }
    return '<button type="button" class="' + cls + '" data-action="pick-day" data-date="' + date + '" aria-label="' + esc(dayAriaLabel(date, totals)) + '">' +
      '<span class="cal-num">' + parseInt(date.slice(8, 10), 10) + '</span>' + lines + '</button>';
  }

  function dayRowsHTML(items, emptyText) {
    if (!items.length) { return '<div class="dd-empty">' + esc(emptyText) + '</div>'; }
    return '<div class="dd-list">' + items.map(function (it) {
      var def = typeDef(it.type);
      var amt = PF.toAmount(it.amount);
      return '<button type="button" class="dd-row" data-action="edit-flow" data-id="' + esc(it.id) + '">' +
        typeTagHTML(it.type) +
        '<span class="dd-name">' + esc(it.name) + '</span>' +
        '<span class="dd-amt" style="color:' + (def.key === 'income' ? '#3182F6' : '') + '">' + PF.formatWon(amt) + '</span>' +
        '</button>';
    }).join('') + '</div>';
  }

  function dayDetailHTML(m, totals, undated) {
    var html = '';

    if (!ui.selDate) {
      html += '<div class="cal-hint">달력에서 날짜를 누르면 그날 쓴 항목과 금액이 여기에 나와요.</div>';
    } else {
      var t = totals[ui.selDate] || { expense: 0, income: 0, saving: 0 };
      var bits = [];
      if (t.expense > 0) { bits.push('지출 ' + PF.formatWon(t.expense)); }
      if (t.income > 0) { bits.push('수입 ' + PF.formatWon(t.income)); }
      if (t.saving > 0) { bits.push('저축 ' + PF.formatWon(t.saving)); }
      var items = PF.itemsOnDate(m.items, ui.selDate);
      html += '<div class="day-detail">' +
        '<div class="dd-head">' +
          '<div class="dd-title"><b>' + PF.dateLabel(ui.selDate) + '</b>' +
          '<span class="dd-wd">' + PF.weekdayLabel(ui.selDate) + '요일</span></div>' +
          '<div class="dd-right">' +
            '<span class="dd-sum">' + (bits.length ? bits.join(' · ') : '기록 없음') + '</span>' +
            '<button type="button" class="add-btn" data-action="add-day-flow" data-date="' + ui.selDate + '" aria-label="이 날 내역 추가">+</button>' +
          '</div>' +
        '</div>' +
        dayRowsHTML(items, '이 날은 기록이 없어요. + 로 바로 넣을 수 있어요.') +
        '</div>';
    }

    if (undated.length) {
      html += '<button type="button" class="undated-note" data-action="toggle-undated" aria-expanded="' + (ui.undated ? 'true' : 'false') + '">' +
        (ui.undated ? '날짜 없는 내역 접기' : '날짜 없는 내역 ' + undated.length + '건 · 날짜 넣기') +
        '<span class="undated-chev">' + (ui.undated ? '▲' : '▼') + '</span></button>';
      if (ui.undated) {
        html += '<div class="undated-box">' +
          '<p class="undated-help">예전에 넣은 내역이라 날짜가 없어요. 항목을 누르면 날짜를 정할 수 있어요.</p>' +
          dayRowsHTML(undated, '') + '</div>';
      }
    }
    return html;
  }

  function calendarCard(m, sum) {
    var days = PF.daysInMonth(ui.month);
    var lead = PF.firstWeekdayOfMonth(ui.month);
    var totals = PF.dayTotals(m, ui.month);
    var i, date, cells = '';

    for (i = 0; i < lead; i++) { cells += '<span class="cal-blank" aria-hidden="true"></span>'; }
    for (i = 1; i <= days; i++) {
      date = ui.month + '-' + (i < 10 ? '0' : '') + i;
      cells += dayCellHTML(date, totals.byDate[date], (lead + i - 1) % 7);
    }
    var tail = (7 - ((lead + days) % 7)) % 7;
    for (i = 0; i < tail; i++) { cells += '<span class="cal-blank" aria-hidden="true"></span>'; }

    return '<section class="card cal-card">' +
      '<div class="card-head"><h2>일별 지출</h2><span class="sub">날짜를 누르면 그날 내역</span></div>' +
      monthBarHTML() +
      '<div class="cal-week" aria-hidden="true">' + WEEK_LABELS.map(function (w) { return '<span>' + w + '</span>'; }).join('') + '</div>' +
      '<div class="cal-grid">' + cells + '</div>' +
      '<div class="cal-foot"><span>이 달 지출 <b>' + PF.formatShort(sum.expense) + '</b></span>' +
        (sum.income > 0 ? '<span>수입 <b>' + PF.formatShort(sum.income) + '</b></span>' : '') + '</div>' +
      dayDetailHTML(m, totals.byDate, totals.undated) +
      '</section>';
  }

  /* ---------------- 저장 ---------------- */

  function loadState() {
    var raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
    if (!raw) {
      state = PF.defaultState();
      saveState();
      return;
    }
    try {
      state = PF.parseState(raw);
    } catch (e) {
      try { localStorage.setItem(KEY + '.broken.' + Date.now(), raw); } catch (e2) { /* 무시 */ }
      state = PF.defaultState();
      setTimeout(function () { toast('저장된 기록을 읽지 못해 새로 시작했어요'); }, 400);
    }
  }

  function saveState() {
    state.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      toast('저장 공간이 부족해 저장하지 못했어요');
    }
  }

  function peekMonth(key) {
    return (state.months && state.months[key]) || { budget: 0, items: [] };
  }

  /* ---------------- 화면: 대시보드 ---------------- */

  function stat(label, value, tone) {
    return '<div class="stat"><span class="stat-label">' + esc(label) + '</span>' +
      '<span class="stat-value' + (tone ? ' ' + tone : '') + '">' + esc(value) + '</span></div>';
  }

  function monthBarHTML() {
    return '<div class="month-bar">' +
      '<button type="button" class="nav-btn" data-action="month-prev" aria-label="이전 달">' + iconChevron('left') + '</button>' +
      '<div class="month-title">' + PF.monthLabel(ui.month) + '</div>' +
      '<button type="button" class="nav-btn" data-action="month-next" aria-label="다음 달">' + iconChevron('right') + '</button>' +
      '</div>';
  }

  function donutSVG(segs, centerLabel, centerValue) {
    var size = 168, cx = 84, cy = 84, r = 61, sw = 19;
    var c = 2 * Math.PI * r;
    var parts = '';
    if (!segs.length) {
      parts = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="#EDF0F3" stroke-width="' + sw + '"/>';
    } else if (segs.length === 1) {
      parts = '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + segs[0].color + '" stroke-width="' + sw + '"/>';
    } else {
      segs.forEach(function (s) {
        var len = s.frac * c;
        var gap = c - len;
        parts += '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="none" stroke="' + s.color + '" stroke-width="' + sw + '" ' +
          'stroke-dasharray="' + len.toFixed(2) + ' ' + gap.toFixed(2) + '" ' +
          'stroke-dashoffset="' + (-s.start * c).toFixed(2) + '"/>';
      });
    }
    return '<svg class="donut" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="자산 구성 도넛 차트">' +
      '<g transform="rotate(-90 ' + cx + ' ' + cy + ')">' + parts + '</g>' +
      '<text class="donut-label" x="' + cx + '" y="' + (cy - 6) + '" text-anchor="middle">' + esc(centerLabel) + '</text>' +
      '<text class="donut-value" x="' + cx + '" y="' + (cy + 18) + '" text-anchor="middle">' + esc(centerValue) + '</text>' +
      '</svg>';
  }

  function legendHTML(segs) {
    if (!segs.length) {
      return '<div class="legend-empty">아직 입력된 자산이 없어요.<br>금액을 넣으면 구성이 그려져요.</div>';
    }
    return segs.map(function (s) {
      return '<div class="legend-row"><span class="dot" style="background:' + s.color + '"></span>' +
        '<span class="legend-name">' + esc(s.label) + '</span>' +
        '<span class="legend-amt">' + PF.formatShort(s.amount) + '</span>' +
        '<span class="legend-pct">' + s.percent + '</span></div>';
    }).join('');
  }

  function flowCardHTML(sum) {
    var max = Math.max(sum.income, sum.fixed, sum.variable, sum.saving, 1);
    var rows = [
      { label: '수입', value: sum.income, color: '#3182F6' },
      { label: '고정지출', value: sum.fixed, color: '#F59F00' },
      { label: '변동지출', value: sum.variable, color: '#F04452' },
      { label: '저축·투자', value: sum.saving, color: '#12B886' }
    ].map(function (r) {
      var w = r.value > 0 ? Math.max(2, (r.value / max) * 100) : 0;
      return '<div class="bar-row">' +
        '<div class="bar-head"><span>' + r.label + '</span><b>' + PF.formatWon(r.value) + '</b></div>' +
        '<div class="bar"><i style="width:' + w.toFixed(1) + '%;background:' + r.color + '"></i></div>' +
        '</div>';
    }).join('');

    return '<section class="card flow-card">' +
      '<div class="card-head"><h2>월 수입 · 지출</h2><span class="sub">' + PF.monthLabel(ui.month) + '</span></div>' +
      '<div class="flow-top">' +
        '<div><span class="flow-label">남은 금액</span>' +
          '<b class="flow-value' + (sum.balance < 0 ? ' red' : '') + '">' + PF.formatWon(sum.balance) + '</b></div>' +
        '<div class="flow-rate"><span class="flow-label">저축률</span>' +
          '<b>' + (sum.hasIncome ? PF.formatPercent(sum.savingRate) : '—') + '</b></div>' +
      '</div>' +
      '<div class="bars">' + rows + '</div>' +
      '<button type="button" class="text-btn wide" data-action="tab" data-tab="monthly">가계부에서 자세히 보기</button>' +
      '</section>';
  }

  function renderDashboard() {
    var s = PF.assetSummary(state.assets);
    var m = peekMonth(ui.month);
    var sum = PF.monthSummary(m);
    var segs = PF.donutSegments(s.byCat, s.assets);
    var html = '';

    html += '<div class="hero">' +
      '<div class="hero-top"><span class="hero-label">순자산</span>' +
      '<span class="hero-chip">부채비율 ' + PF.formatPercent(s.debtRatio) + '</span></div>' +
      '<div class="hero-value">' + PF.formatShort(s.net) + '</div>' +
      '<div class="hero-meta">총자산 ' + PF.formatShort(s.assets) + ' · 부채 ' + PF.formatShort(s.debt) +
      (s.excludedCount > 0 ? ' · 제외 ' + PF.formatShort(s.excluded) : '') + '</div>' +
      '</div>';

    html += '<div class="kpi-row">' +
      stat('총자산', PF.formatShort(s.assets)) +
      stat('총부채', PF.formatShort(s.debt), 'red') +
      stat('부채비율', PF.formatPercent(s.debtRatio)) +
      '</div>';

    html += calendarCard(m, sum);
    html += flowCardHTML(sum);

    html += '<section class="card chart-card">' +
      '<div class="card-head"><h2>자산 구성</h2>' +
      (s.assets > 0 ? '<span class="sub">4개 분류</span>' : '') + '</div>' +
      '<div class="donut-wrap">' + donutSVG(segs, '총자산', PF.formatShort(s.assets)) +
      '<div class="legend">' + legendHTML(segs) +
      (s.excludedCount > 0 ? '<div class="legend-note">자산현황 제외 ' + PF.formatShort(s.excluded) + ' · ' + s.excludedCount + '개</div>' : '') +
      '</div></div>' +
      (s.assets === 0 ? '<button type="button" class="text-btn wide" data-action="tab" data-tab="assets">자산 입력하러 가기</button>' : '') +
      '</section>';

    return html;
  }

  /* ---------------- 화면: 자산 · 부채 ---------------- */

  function assetRow(it, whole, isDebt) {
    var amt = PF.toAmount(it.amount);
    var ex = !isDebt && PF.isExcluded(it);
    var sub;
    if (ex) {
      sub = '자산현황 제외 · 합계에 넣지 않음';
    } else if (amt > 0) {
      sub = (isDebt ? '총부채의 ' : '총자산의 ') + PF.formatPercent(PF.ratio(amt, whole));
    } else {
      sub = '금액을 입력하세요';
    }
    return '<div class="asset-row">' +
      '<button type="button" class="row" data-action="edit-asset" data-id="' + esc(it.id) + '">' +
      '<span class="row-main"><span class="row-name' + (ex ? ' dim' : '') + '">' + esc(it.name) + '</span>' +
      '<span class="row-sub' + (ex || amt === 0 ? ' faint' : '') + '">' + esc(sub) + '</span></span>' +
      '<span class="row-amt' + (amt === 0 ? ' zero' : '') + (isDebt ? ' red' : '') + (ex ? ' dim' : '') + '">' + PF.formatWon(amt) + '</span>' +
      '</button>' +
      (isDebt ? '' : '<button type="button" class="ex-chip' + (ex ? ' is-on' : '') + '" data-action="toggle-exclude" data-id="' + esc(it.id) + '" aria-pressed="' + (ex ? 'true' : 'false') + '" aria-label="' + esc(it.name) + ' 자산현황 제외 전환">' + (ex ? '제외됨' : '제외') + '</button>') +
      '</div>';
  }

  function renderAssets() {
    var s = PF.assetSummary(state.assets);
    var html = '<div class="card stat-grid">' +
      stat('총자산', PF.formatShort(s.assets)) +
      stat('총부채', PF.formatShort(s.debt), 'red') +
      stat('순자산', PF.formatShort(s.net)) +
      stat('부채비율', PF.formatPercent(s.debtRatio)) +
      '</div>';

    if (s.excludedCount > 0) {
      html += '<div class="notice soft">자산현황 제외 ' + PF.formatShort(s.excluded) + ' · ' + s.excludedCount +
        '개 항목은 기입만 되어 있고 위 총자산 · 순자산 · 차트에 들어가지 않아요.</div>';
    }

    if (s.assets === 0 && s.debt === 0) {
      html += '<div class="notice">항목을 눌러 금액을 넣으면 위 금액과 대시보드 차트가 채워져요.</div>';
    }

    PF.ASSET_CATS.forEach(function (c) {
      var items = PF.sortByAmountAsc(PF.filterBy(state.assets, 'cat', c.key));
      var isDebt = c.key === 'debt';
      var whole = isDebt ? s.debt : s.assets;
      var exSum = s.byCatExcluded[c.key] || 0;
      html += '<section class="section">' +
        '<div class="section-head">' +
          '<div class="section-title"><span class="dot" style="background:' + c.color + '"></span>' + esc(c.label) + '</div>' +
          '<div class="section-right">' +
          (exSum > 0 ? '<span class="section-ex">제외 ' + PF.formatShort(exSum) + '</span>' : '') +
          '<span class="section-total' + (isDebt ? ' red' : '') + '">' + PF.formatShort(s.byCat[c.key]) + '</span>' +
          '<button type="button" class="add-btn" data-action="add-asset" data-cat="' + c.key + '" aria-label="' + esc(c.label) + ' 항목 추가">+</button></div>' +
        '</div>' +
        '<div class="card list">' +
          (items.length ? items.map(function (it) { return assetRow(it, whole, isDebt); }).join('') : '<div class="empty">아직 항목이 없어요</div>') +
        '</div>' +
        '</section>';
    });

    html += '<p class="hint">금액 낮은 순으로 보여 줘요. 항목을 누르면 이름 · 금액을 고치거나 삭제할 수 있고,' +
      ' 오른쪽 <b>제외</b> 버튼으로 자산현황 합계에서 빼 둘 수 있어요.</p>';
    return html;
  }

  /* ---------------- 화면: 월별 가계부 ---------------- */

  function sumCell(label, amount, tone) {
    return '<div class="sum-cell"><span class="sum-label">' + esc(label) + '</span>' +
      '<b class="sum-value' + (tone ? ' ' + tone : '') + '">' + PF.formatWon(amount) + '</b></div>';
  }

  function monthlySummaryCard(sum) {
    return '<section class="card">' +
      '<div class="card-head"><h2>이번 달 요약</h2><span class="sub">' + PF.monthLabel(ui.month) + '</span></div>' +
      '<div class="sum-grid">' +
        sumCell('총 수입', sum.income, 'in') +
        sumCell('총 지출', sum.expense, 'out') +
        sumCell('총 저축·투자', sum.saving, 'save') +
        sumCell('월 잔액', sum.balance, sum.balance < 0 ? 'out' : '') +
      '</div>' +
      '<div class="sum-foot"><span>저축률</span><b>' + (sum.hasIncome ? PF.formatPercent(sum.savingRate) : '—') + '</b>' +
      '<span class="sum-note">저축·투자 ÷ 수입</span></div>' +
      '</section>';
  }

  function budgetCard(sum) {
    var pct = Math.min(100, sum.budgetRate * 100);
    var color = sum.budgetOver ? '#F04452' : '#3182F6';
    var body;
    if (sum.budget > 0) {
      body = '<div class="budget-progress"><i style="width:' + pct.toFixed(1) + '%;background:' + color + '"></i></div>' +
        '<div class="budget-meta"><span>지출 ' + PF.formatWon(sum.expense) + ' · ' + PF.formatPercent(sum.budgetRate) + '</span>' +
        '<span class="' + (sum.budgetOver ? 'red' : '') + '">' +
        (sum.budgetOver ? '예산 초과 ' + PF.formatWon(Math.abs(sum.budgetLeft)) : '남은 예산 ' + PF.formatWon(sum.budgetLeft)) +
        '</span></div>';
    } else {
      body = '<div class="budget-empty">목표 예산을 정하면 진행률을 보여 드려요.</div>';
    }
    return '<section class="card budget-card">' +
      '<div class="card-head"><h2>목표 예산</h2>' +
      '<button type="button" class="text-btn" data-action="set-budget">' + (sum.budget > 0 ? '수정' : '설정') + '</button></div>' +
      '<div class="budget-amount' + (sum.budget > 0 ? '' : ' faint') + '">' + PF.formatWon(sum.budget) + '</div>' +
      body +
      '</section>';
  }

  function flowRow(it, t) {
    var amt = PF.toAmount(it.amount);
    var d = PF.normalizeDate(it.date);
    return '<button type="button" class="row" data-action="edit-flow" data-id="' + esc(it.id) + '">' +
      '<span class="row-main"><span class="row-name">' + esc(it.name) + '</span>' +
      '<span class="row-sub' + (d ? '' : ' faint') + '">' + (d ? PF.dateLabel(d) : '날짜 없음') + '</span></span>' +
      '<span class="row-amt' + (amt === 0 ? ' zero' : '') + '">' + PF.formatWon(amt) + '</span>' +
      '</button>';
  }

  function flowSection(t, m, sum) {
    var items = PF.filterBy(m.items, 'type', t.key);
    var total = { income: sum.income, fixed: sum.fixed, variable: sum.variable, saving: sum.saving }[t.key] || 0;
    var chips = PF.QUICK_NAMES[t.key].map(function (name) {
      return '<button type="button" class="chip" data-action="quick-add-flow" data-type="' + t.key + '" data-name="' + esc(name) + '">+ ' + esc(name) + '</button>';
    }).join('');

    return '<section class="section">' +
      '<div class="section-head">' +
        '<div class="section-title"><span class="tag" style="color:' + t.color + ';background:' + hexA(t.color, 0.1) + '">' + esc(t.tag) + '</span></div>' +
        '<div class="section-right"><span class="section-total">' + PF.formatShort(total) + '</span>' +
        '<button type="button" class="add-btn" data-action="add-flow" data-type="' + t.key + '" aria-label="' + esc(t.label) + ' 항목 추가">+</button></div>' +
      '</div>' +
      '<div class="card list">' +
        (items.length ? items.map(function (it) { return flowRow(it, t); }).join('') : '<div class="empty">' + esc(t.label) + ' 내역이 없어요</div>') +
      '</div>' +
      (items.length ? '' : '<div class="chips">' + chips + '</div>') +
      '</section>';
  }

  function renderMonthly() {
    var m = peekMonth(ui.month);
    var sum = PF.monthSummary(m);
    var notNow = ui.month !== PF.monthKey();
    var html = monthBarHTML();
    html += '<div class="month-tools">' +
      '<button type="button" class="tool" data-action="copy-prev">지난 달 내역 불러오기</button>' +
      (notNow ? '<button type="button" class="tool" data-action="month-now">이번 달로</button>' : '') +
      '</div>';
    html += monthlySummaryCard(sum);
    html += budgetCard(sum);
    PF.FLOW_TYPES.forEach(function (t) { html += flowSection(t, m, sum); });
    return html;
  }

  /* ---------------- 화면: 백업 · 설정 ---------------- */

  function settingRow(label, sub, action, tone) {
    return '<button type="button" class="row setting" data-action="' + action + '">' +
      '<span class="row-main"><span class="row-name' + (tone === 'danger' ? ' red' : '') + '">' + esc(label) + '</span>' +
      '<span class="row-sub">' + esc(sub) + '</span></span>' +
      '<span class="chev">' + iconChevron('right') + '</span></button>';
  }

  function infoRow(label, value) {
    return '<div class="row info"><span class="row-name">' + esc(label) + '</span>' +
      '<span class="row-amt small">' + esc(value) + '</span></div>';
  }

  function renderSettings() {
    var s = PF.assetSummary(state.assets);
    var monthCount = Object.keys(state.months || {}).length;
    var html = '';

    html += '<section class="section">' +
      '<div class="section-head"><div class="section-title">백업 · 복원</div></div>' +
      '<div class="card list">' +
      settingRow('JSON으로 내보내기', '모든 기록을 파일로 저장 · 복원용', 'export-json') +
      settingRow('JSON 불러오기', '백업 파일로 되돌리기', 'import-json') +
      settingRow('카드 내역만 추가', '명세서 정리 파일을 기존 기록에 더하기', 'import-add-json') +
      settingRow('백업 내용 복사', '텍스트로 복사해 두기', 'copy-json') +
      '</div></section>';

    html += '<section class="section">' +
      '<div class="section-head"><div class="section-title">엑셀용 CSV</div></div>' +
      '<div class="card list">' +
      settingRow('자산 · 부채 CSV', '엑셀에서 한글 그대로 열려요', 'export-csv-assets') +
      settingRow('월별 가계부 CSV', '모든 달 기록 · 요약 포함', 'export-csv-month') +
      '</div></section>';

    html += '<section class="section">' +
      '<div class="section-head"><div class="section-title">데이터</div></div>' +
      '<div class="card list">' +
      infoRow('저장 위치', '이 브라우저') +
      infoRow('자산 · 부채 항목', s.count + '개') +
      infoRow('가계부', monthCount + '개월') +
      settingRow('전체 초기화', '모든 기록을 지우고 처음 상태로', 'reset-all', 'danger') +
      '</div></section>';

    html += '<p class="hint">Safari 캐시를 지우거나 기록을 삭제하면 저장된 내용도 사라져요. 한 달에 한 번 JSON 백업을 권해요.<br>' +
      '아이폰은 사파리 하단 공유 버튼 → “홈 화면에 추가”로 앱처럼 쓸 수 있어요.</p>';
    html += '<p class="version">개인 재무 현황 v' + PF.APP_VERSION + '</p>';
    return html;
  }

  /* ---------------- 바텀시트 ---------------- */

  function openSheet(html) {
    var root = el('sheet-root');
    root.innerHTML = '<div class="sheet-backdrop" data-action="sheet-close"></div>' +
      '<div class="sheet" role="dialog" aria-modal="true">' +
      '<div class="sheet-grab"></div>' + html + '</div>';
    root.setAttribute('aria-hidden', 'false');
    document.body.classList.add('sheet-open');
    qsa('.amount-input', root).forEach(attachAmountInput);
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { root.classList.add('is-open'); });
    });
  }

  function closeSheet() {
    var root = el('sheet-root');
    root.classList.remove('is-open');
    root.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('sheet-open');
    pendingConfirm = null;
    setTimeout(function () {
      if (!root.classList.contains('is-open')) { root.innerHTML = ''; }
    }, 300);
  }

  function attachAmountInput(input) {
    input.addEventListener('input', function () {
      var digits = input.value.replace(/[^0-9]/g, '').slice(0, 15);
      input.value = digits ? PF.formatMoney(parseInt(digits, 10)) : '';
    });
  }

  function bumpAmount(add) {
    var input = el('f-amount');
    if (!input) { return; }
    var next = PF.toAmount(input.value) + add;
    input.value = next ? PF.formatMoney(next) : '';
  }

  function chipsHTML(id, list, current, attr) {
    return '<div class="chips" id="' + id + '">' + list.map(function (c) {
      return '<button type="button" class="chip' + (c.key === current ? ' is-on' : '') + '" data-action="pick" data-attr="' + attr + '" data-value="' + c.key + '">' + esc(c.label) + '</button>';
    }).join('') + '</div>';
  }

  function amountFieldHTML(value) {
    return '<div class="field"><label class="field-label" for="f-amount">금액</label>' +
      '<div class="amount-wrap">' +
      '<input id="f-amount" class="input amount-input" type="text" inputmode="numeric" autocomplete="off" placeholder="0" value="' + (value ? PF.formatMoney(value) : '') + '">' +
      '<span class="won">원</span></div>' +
      quickRowHTML() + '</div>';
  }

  function excludeFieldHTML(checked, visible) {
    return '<div class="field exclude-field" id="f-exclude-field"' + (visible ? '' : ' style="display:none"') + '>' +
      '<label class="switch-row" for="f-exclude">' +
      '<span class="switch-text">' +
      '<span class="switch-title">자산현황 합계에서 제외</span>' +
      '<span class="switch-desc">연금·장기자산처럼 기입만 해 두고 총자산·순자산에서 뺄 때</span></span>' +
      '<input type="checkbox" id="f-exclude" class="switch-input"' + (checked ? ' checked' : '') + '>' +
      '<span class="switch" aria-hidden="true"></span>' +
      '</label></div>';
  }

  function defaultFlowDate() {
    if (ui.selDate && ui.selDate.slice(0, 7) === ui.month) { return ui.selDate; }
    if (ui.month === PF.monthKey()) { return PF.dateKey(); }
    return '';
  }

  function monthLastDay() {
    var d = PF.daysInMonth(ui.month);
    return ui.month + '-' + (d < 10 ? '0' : '') + d;
  }

  function openAssetSheet(id) {
    var item = id ? PF.findItem(state.assets, id) : null;
    var cat = item ? item.cat : (ui.sheetCat || 'cash');
    var catLabel = '';
    PF.ASSET_CATS.forEach(function (c) { if (c.key === cat) { catLabel = c.label; } });

    var html = '<h2 class="sheet-title">' + (item ? '항목 수정' : '항목 추가') + '</h2>' +
      '<div class="field"><span class="field-label">분류</span>' +
      (item
        ? '<div class="static-value"><span class="dot" style="background:' + (cat === 'debt' ? '#F04452' : '#3182F6') + '"></span>' + esc(catLabel) + '</div>'
        : chipsHTML('f-cat', PF.ASSET_CATS, cat, 'cat')) +
      '</div>' +
      '<div class="field"><label class="field-label" for="f-name">이름</label>' +
      '<input id="f-name" class="input" type="text" maxlength="24" autocomplete="off" placeholder="예) 입출금 통장" value="' + esc(item ? item.name : '') + '">' +
      '</div>' +
      amountFieldHTML(item ? item.amount : 0) +
      excludeFieldHTML(item ? item.excludeFromTotal === true : false, cat !== 'debt') +
      '<div class="sheet-actions">' +
      '<button type="button" class="btn primary" data-action="save-asset" data-id="' + (item ? esc(item.id) : '') + '">' + (item ? '수정 완료' : '추가하기') + '</button>' +
      (item ? '<button type="button" class="btn danger-ghost" data-action="ask-delete-asset" data-id="' + esc(item.id) + '">삭제</button>' : '') +
      '</div>';
    openSheet(html);
  }

  function openFlowSheet(id, preset) {
    var m = peekMonth(ui.month);
    var item = id ? PF.findItem(m.items, id) : null;
    var type = item ? item.type : (preset && preset.type ? preset.type : (ui.sheetType || 'variable'));
    var name = item ? item.name : (preset && preset.name ? preset.name : '');
    var date = item ? PF.normalizeDate(item.date) : (preset && preset.date ? preset.date : defaultFlowDate());
    if (!item) { ui.sheetType = type; }
    var typeLabel = '';
    PF.FLOW_TYPES.forEach(function (t) { if (t.key === type) { typeLabel = t.label; } });

    var html = '<h2 class="sheet-title">' + (item ? '내역 수정' : '내역 추가') + '</h2>' +
      '<div class="field"><span class="field-label">분류</span>' +
      (item
        ? '<div class="static-value">' + esc(typeLabel) + '</div>'
        : chipsHTML('f-type', PF.FLOW_TYPES, type, 'type')) +
      '</div>' +
      '<div class="field"><label class="field-label" for="f-date">날짜</label>' +
      '<input id="f-date" class="input date-input" type="date" min="' + ui.month + '-01" max="' + monthLastDay() + '" value="' + esc(date) + '">' +
      '<p class="field-help">비워 두면 달력에는 나오지 않고 월 합계에만 들어가요.</p>' +
      '</div>' +
      '<div class="field"><label class="field-label" for="f-name">항목</label>' +
      '<input id="f-name" class="input" type="text" maxlength="24" autocomplete="off" placeholder="예) 식비 · 외식" value="' + esc(name) + '">' +
      '</div>' +
      amountFieldHTML(item ? item.amount : 0) +
      '<div class="sheet-actions">' +
      '<button type="button" class="btn primary" data-action="save-flow" data-id="' + (item ? esc(item.id) : '') + '">' + (item ? '수정 완료' : '추가하기') + '</button>' +
      (item ? '<button type="button" class="btn danger-ghost" data-action="ask-delete-flow" data-id="' + esc(item.id) + '">삭제</button>' : '') +
      '</div>';
    openSheet(html);
  }

  function openBudgetSheet() {
    var m = peekMonth(ui.month);
    openSheet('<h2 class="sheet-title">' + PF.monthLabel(ui.month) + ' 목표 예산</h2>' +
      '<p class="sheet-text">한 달에 쓸 지출(고정 + 변동) 목표를 정해요.</p>' +
      amountFieldHTML(m.budget) +
      '<div class="sheet-actions"><button type="button" class="btn primary" data-action="save-budget">저장</button></div>');
  }

  function openConfirm(opts) {
    pendingConfirm = opts.onConfirm || null;
    openSheet('<h2 class="sheet-title">' + esc(opts.title) + '</h2>' +
      '<p class="sheet-text">' + opts.message + '</p>' +
      '<div class="sheet-actions">' +
      '<button type="button" class="btn ' + (opts.danger ? 'danger' : 'primary') + '" data-action="confirm-yes">' + esc(opts.confirmLabel || '확인') + '</button>' +
      '<button type="button" class="btn ghost" data-action="sheet-close">취소</button>' +
      '</div>');
  }

  /* ---------------- 파일 · 클립보드 ---------------- */

  function download(filename, text, mime) {
    try {
      var blob = new Blob([text], { type: mime });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        URL.revokeObjectURL(url);
        if (a.parentNode) { a.parentNode.removeChild(a); }
      }, 2000);
      toast('내려받기를 시작했어요 · 사파리 공유로 파일 앱에 저장할 수 있어요');
    } catch (e) {
      toast('내려받지 못했어요. “백업 내용 복사”를 이용해 주세요');
    }
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function copyText(text, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallbackCopy(text)); });
    } else {
      done(fallbackCopy(text));
    }
  }

  function handleImportFile(file) {
    if (!file) { return; }
    var reader = new FileReader();
    reader.onload = function () {
      var parsed = null;
      try {
        parsed = PF.parseState(String(reader.result || ''));
      } catch (err) {
        toast(err && err.message ? err.message : '백업 파일을 읽을 수 없어요');
        return;
      }
      openConfirm({
        title: '백업 파일로 바꿀까요?',
        message: '지금 기기에 있는 자산 · 가계부 기록이 백업 내용으로 바뀌어요.',
        confirmLabel: '불러오기',
        onConfirm: function () {
          state = parsed;
          saveState();
          render();
          toast('백업을 불러왔어요');
        }
      });
    };
    reader.onerror = function () { toast('파일을 읽지 못했어요'); };
    reader.readAsText(file);
  }

  /* 카드 내역처럼 '더하기만' 하는 파일: 지금 기록은 그대로 두고 겹치지 않는 항목만 넣는다. */
  function handleAddFile(file) {
    if (!file) { return; }
    var reader = new FileReader();
    reader.onload = function () {
      var parsed = null;
      try {
        parsed = PF.parseState(String(reader.result || ''));
      } catch (err) {
        toast(err && err.message ? err.message : '파일을 읽을 수 없어요');
        return;
      }
      var count = PF.countNewItems(state, parsed);
      if (!count) {
        toast('더할 새 내역이 없어요 (이미 들어 있음)');
        return;
      }
      openConfirm({
        title: '내역 ' + count + '건을 더할까요?',
        message: '지금 있는 자산 · 가계부 기록은 그대로 두고 새 내역만 더해요.',
        confirmLabel: '더하기',
        onConfirm: function () {
          var added = PF.mergeState(state, parsed);
          saveState();
          render();
          toast(added + '건을 더했어요');
        }
      });
    };
    reader.onerror = function () { toast('파일을 읽지 못했어요'); };
    reader.readAsText(file);
  }

  /* ---------------- 화면 갱신 ---------------- */

  function render() {
    var html;
    if (ui.tab === 'assets') { html = renderAssets(); }
    else if (ui.tab === 'monthly') { html = renderMonthly(); }
    else if (ui.tab === 'settings') { html = renderSettings(); }
    else { html = renderDashboard(); }

    el('view').innerHTML = html;
    qsa('.tab').forEach(function (b) {
      var on = b.getAttribute('data-tab') === ui.tab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    var t = TITLES[ui.tab] || TITLES.dashboard;
    el('header-title').textContent = t.title;
    el('header-sub').textContent = t.sub;
  }

  function setTab(tab) {
    if (ui.tab === tab) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    ui.tab = tab;
    render();
    window.scrollTo(0, 0);
  }

  function moveMonth(delta) {
    ui.month = PF.shiftMonth(ui.month, delta);
    ui.selDate = ui.month === PF.monthKey() ? PF.dateKey() : null;
    ui.undated = false;
    render();
  }

  /* ---------------- 이벤트 ---------------- */

  function onAction(action, node) {
    switch (action) {
      case 'tab':
        setTab(node.getAttribute('data-tab'));
        break;

      case 'month-prev':
        moveMonth(-1);
        break;

      case 'month-next':
        moveMonth(1);
        break;

      case 'month-now':
        ui.month = PF.monthKey();
        ui.selDate = PF.dateKey();
        ui.undated = false;
        render();
        break;

      case 'pick-day': {
        var pickedDate = PF.normalizeDate(node.getAttribute('data-date'));
        if (!pickedDate) { break; }
        ui.selDate = pickedDate;
        ui.undated = false;
        render();
        break;
      }

      case 'toggle-undated':
        ui.undated = !ui.undated;
        render();
        break;

      case 'add-day-flow':
        ui.sheetType = 'variable';
        openFlowSheet(null, { type: 'variable', date: PF.normalizeDate(node.getAttribute('data-date')) || defaultFlowDate() });
        break;

      case 'pick': {
        var attr = node.getAttribute('data-attr');
        var value = node.getAttribute('data-value');
        var box = node.parentNode;
        qsa('.chip', box).forEach(function (c) { c.classList.remove('is-on'); });
        node.classList.add('is-on');
        if (attr === 'cat') {
          ui.sheetCat = value;
          var exField = el('f-exclude-field');
          if (exField) { exField.style.display = (value === 'debt') ? 'none' : ''; }
        } else {
          ui.sheetType = value;
        }
        break;
      }

      case 'quick':
        bumpAmount(parseInt(node.getAttribute('data-add'), 10) || 0);
        break;

      case 'add-asset':
        ui.sheetCat = node.getAttribute('data-cat') || 'cash';
        openAssetSheet(null);
        break;

      case 'edit-asset':
        openAssetSheet(node.getAttribute('data-id'));
        break;

      case 'save-asset': {
        var nameEl = el('f-name');
        var amountEl = el('f-amount');
        var name = nameEl ? nameEl.value.trim() : '';
        if (!name) {
          toast('이름을 입력해 주세요');
          if (nameEl) { nameEl.focus(); }
          return;
        }
        var id = node.getAttribute('data-id');
        var existing = id ? PF.findItem(state.assets, id) : null;
        var onChip = document.querySelector('#f-cat .chip.is-on');
        var cat = onChip ? onChip.getAttribute('data-value') : (existing ? existing.cat : 'cash');
        var amount = PF.toAmount(amountEl ? amountEl.value : '');
        var exEl = el('f-exclude');
        var exclude = cat !== 'debt' && !!(exEl && exEl.checked);
        if (id) {
          PF.updateItem(state.assets, id, { cat: cat, name: name.slice(0, 30), amount: amount, excludeFromTotal: exclude });
        } else {
          state.assets.push({ id: PF.newId('a'), cat: cat, name: name.slice(0, 30), amount: amount, excludeFromTotal: exclude });
        }
        saveState();
        closeSheet();
        render();
        toast(id ? '수정했어요' : '추가했어요');
        break;
      }

      case 'toggle-exclude': {
        var exId = node.getAttribute('data-id');
        var exItem = PF.findItem(state.assets, exId);
        if (!exItem || exItem.cat === 'debt') { break; }
        var nowExcluded = !PF.isExcluded(exItem);
        exItem.excludeFromTotal = nowExcluded;
        saveState();
        render();
        toast(nowExcluded ? '자산현황 합계에서 뺐어요' : '다시 자산현황에 넣었어요');
        break;
      }

      case 'ask-delete-asset': {
        var delId = node.getAttribute('data-id');
        closeSheet();
        openConfirm({
          title: '이 항목을 삭제할까요?',
          message: '삭제한 항목은 되돌릴 수 없어요.',
          confirmLabel: '삭제',
          danger: true,
          onConfirm: function () {
            PF.removeItem(state.assets, delId);
            saveState();
            render();
            toast('삭제했어요');
          }
        });
        break;
      }

      case 'add-flow':
        ui.sheetType = node.getAttribute('data-type') || 'variable';
        openFlowSheet(null, { type: ui.sheetType });
        break;

      case 'quick-add-flow':
        openFlowSheet(null, {
          type: node.getAttribute('data-type') || 'variable',
          name: node.getAttribute('data-name') || ''
        });
        break;
      case 'edit-flow':
        openFlowSheet(node.getAttribute('data-id'));
        break;

      case 'save-flow': {
        var fNameEl = el('f-name');
        var fAmountEl = el('f-amount');
        var fName = fNameEl ? fNameEl.value.trim() : '';
        if (!fName) {
          toast('항목 이름을 입력해 주세요');
          if (fNameEl) { fNameEl.focus(); }
          return;
        }
        var fId = node.getAttribute('data-id');
        var typeChip = document.querySelector('#f-type .chip.is-on');
        var fDateEl = el('f-date');
        var fDate = PF.normalizeDate(fDateEl ? fDateEl.value : '');
        if (fDate && fDate.slice(0, 7) !== ui.month) { fDate = ''; }
        var month = PF.ensureMonth(state.months, ui.month);
        var fAmount = PF.toAmount(fAmountEl ? fAmountEl.value : '');
        if (fId) {
          PF.updateItem(month.items, fId, { name: fName.slice(0, 30), amount: fAmount, date: fDate });
        } else {
          var tChip = typeChip ? typeChip.getAttribute('data-value') : (ui.sheetType || 'variable');
          month.items.push({ id: PF.newId('m'), type: tChip, name: fName.slice(0, 30), date: fDate, amount: fAmount });
        }
        saveState();
        closeSheet();
        render();
        toast(fId ? '수정했어요' : '추가했어요');
        break;
      }

      case 'ask-delete-flow': {
        var fDelId = node.getAttribute('data-id');
        closeSheet();
        openConfirm({
          title: '이 내역을 삭제할까요?',
          message: '삭제한 내역은 되돌릴 수 없어요.',
          confirmLabel: '삭제',
          danger: true,
          onConfirm: function () {
            var mm = state.months[ui.month];
            if (mm) { PF.removeItem(mm.items, fDelId); }
            saveState();
            render();
            toast('삭제했어요');
          }
        });
        break;
      }

      case 'set-budget':
        openBudgetSheet();
        break;

      case 'save-budget': {
        var bEl = el('f-amount');
        var bm = PF.ensureMonth(state.months, ui.month);
        bm.budget = PF.toAmount(bEl ? bEl.value : '');
        saveState();
        closeSheet();
        render();
        toast(bm.budget > 0 ? '목표 예산을 저장했어요' : '목표 예산을 지웠어요');
        break;
      }

      case 'copy-prev': {
        var prevKey = PF.shiftMonth(ui.month, -1);
        var prev = state.months[prevKey];
        if (!prev || !prev.items || !prev.items.length) {
          toast(PF.monthLabel(prevKey) + ' 기록이 없어요');
          return;
        }
        var target = PF.ensureMonth(state.months, ui.month);
        var doCopy = function () {
          var res = PF.copyItems(prev.items, target.items, ui.month);
          saveState();
          closeSheet();
          render();
          toast('지난 달 항목 ' + res.added + '개를 불러왔어요' + (res.skipped ? ' · ' + res.skipped + '개는 이미 있어요' : ''));
        };
        if (target.items.length) {
          openConfirm({
            title: '지난 달 항목을 불러올까요?',
            message: PF.monthLabel(prevKey) + ' 내역 ' + prev.items.length + '개를 이 달에 추가해요. 이미 있는 항목은 건너뛰어요.',
            confirmLabel: '불러오기',
            onConfirm: doCopy
          });
        } else {
          doCopy();
        }
        break;
      }

      case 'export-json':
        download('재무현황_백업_' + todayStamp() + '.json', PF.toJSON(state), 'application/json');
        break;

      case 'export-csv-assets':
        download('자산부채_' + todayStamp() + '.csv', '\ufeff' + PF.csvAssets(state), 'text/csv;charset=utf-8');
        break;

      case 'export-csv-month':
        download('가계부_' + todayStamp() + '.csv', '\ufeff' + PF.csvMonthly(state), 'text/csv;charset=utf-8');
        break;

      case 'copy-json':
        copyText(PF.toJSON(state), function (ok) {
          toast(ok ? '백업 내용을 복사했어요' : '복사하지 못했어요. JSON 내보내기를 이용해 주세요');
        });
        break;

      case 'import-json': {
        var input = el('import-file');
        if (input) { input.click(); }
        break;
      }

      case 'import-add-json': {
        var addInput = el('import-add-file');
        if (addInput) { addInput.click(); }
        break;
      }

      case 'reset-all':
        openConfirm({
          title: '모든 기록을 지울까요?',
          message: '자산 · 부채와 가계부 기록이 모두 사라져요. 되돌릴 수 없으니 먼저 백업해 주세요.',
          confirmLabel: '전체 초기화',
          danger: true,
          onConfirm: function () {
            state = PF.defaultState();
            saveState();
            render();
            toast('처음 상태로 돌아갔어요');
          }
        });
        break;

      case 'confirm-yes': {
        var fn = pendingConfirm;
        pendingConfirm = null;
        closeSheet();
        if (fn) { fn(); }
        break;
      }

      case 'sheet-close':
        closeSheet();
        break;

      default:
        break;
    }
  }

  document.addEventListener('click', function (e) {
    var node = e.target && e.target.closest ? e.target.closest('[data-action]') : null;
    if (!node) { return; }
    e.preventDefault();
    onAction(node.getAttribute('data-action'), node);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeSheet(); }
  });

  /* ---------------- 시작 ---------------- */

  function init() {
    loadState();
    render();

    var input = el('import-file');
    if (input) {
      input.addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        e.target.value = '';
        handleImportFile(file);
      });
    }

    var addInput = el('import-add-file');
    if (addInput) {
      addInput.addEventListener('change', function (e) {
        var file = e.target.files && e.target.files[0];
        e.target.value = '';
        handleAddFile(file);
      });
    }

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { render(); }
    });

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () { /* 오프라인 캐시는 없어도 동작 */ });
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
