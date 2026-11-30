/* calc.js — 데이터 모델 · 계산 · 백업 변환 (DOM 없음)
 * 브라우저에서는 window.PF, 검증 스크립트에서는 module.exports 로 같은 함수를 쓴다.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) { module.exports = api; }
  if (root) { root.PF = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var APP_VERSION = '1.1.1';

  var ASSET_CATS = [
    { key: 'cash', label: '현금성', color: '#3182F6' },
    { key: 'saving', label: '예적금 · 청약', color: '#12B886' },
    { key: 'invest', label: '투자 · 연금', color: '#7048E8' },
    { key: 'estate', label: '부동산 · 보증금', color: '#F59F00' },
    { key: 'debt', label: '부채', color: '#F04452' }
  ];

  var FLOW_TYPES = [
    { key: 'income', label: '수입', tag: '[수입]', color: '#3182F6', expense: false },
    { key: 'fixed', label: '고정지출', tag: '[고정지출]', color: '#F59F00', expense: true },
    { key: 'variable', label: '변동지출', tag: '[변동지출]', color: '#F04452', expense: true },
    { key: 'saving', label: '저축·투자', tag: '[저축·투자]', color: '#12B886', expense: false }
  ];

  /* ---------- 숫자 ---------- */

  function isNum(n) { return typeof n === 'number' && isFinite(n); }

  /** 금액 → 음이 아닌 정수. '1,234,000원' 같은 문자열도 받는다. */
  function toAmount(v) {
    if (typeof v === 'number') { return isFinite(v) ? Math.round(Math.abs(v)) : 0; }
    var digits = String(v == null ? '' : v).replace(/[^0-9]/g, '');
    return digits ? parseInt(digits, 10) : 0;
  }

  /** 0 이상의 비율. 분모가 0 이하면 0 (0 나눗셈 방지). */
  function ratio(part, whole) {
    var p = Number(part), w = Number(whole);
    if (!isFinite(p) || !isFinite(w) || w <= 0) { return 0; }
    var r = p / w;
    return isFinite(r) ? r : 0;
  }

  function formatMoney(v) {
    var n = toAmount(v);
    var s = String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (Number(v) < 0 && n !== 0 ? '-' : '') + s;
  }

  function formatWon(v) {
    return formatMoney(v) + '원';
  }

  /** 요약 카드용 짧은 표기: 1억 2,300만원 / 3,450만원 / 8,500원 */
  function formatShort(v) {
    var neg = Number(v) < 0 && toAmount(v) !== 0;
    var n = toAmount(v);
    var sign = neg ? '-' : '';
    if (n === 0) { return '0원'; }
    if (n >= 100000000) {
      var eok = Math.floor(n / 100000000);
      var man = Math.round((n % 100000000) / 10000);
      if (man === 10000) { eok += 1; man = 0; }
      return sign + eok + '억' + (man ? ' ' + formatMoney(man) + '만' : '') + '원';
    }
    if (n >= 10000) {
      var man = Math.round(n / 10000);
      if (man >= 10000) { return sign + '1억원'; }
      return sign + formatMoney(man) + '만원';
    }
    return sign + formatMoney(n) + '원';
  }

  /** frac(0~1) → '12.3%' */
  function formatPercent(frac, digits) {
    if (!isNum(frac)) { return '0%'; }
    var d = typeof digits === 'number' ? digits : 1;
    return (frac * 100).toFixed(d) + '%';
  }

  function trimOne(x) {
    var r = Math.round(x * 10) / 10;
    return String(r).replace(/\.0$/, '');
  }

  /** 달력 칸용 아주 짧은 금액: 3.2만 / 15만 / 500만 / 1.2억 / 8,500 */
  function formatCompactAmount(v) {
    var n = toAmount(v);
    if (n === 0) { return '0'; }
    if (n >= 100000000) {
      var eok = n / 100000000;
      return (eok < 10 ? trimOne(eok) : String(Math.round(eok))) + '억';
    }
    if (n >= 10000) {
      var man = n / 10000;
      return (man < 10 ? trimOne(man) : String(Math.round(man))) + '만';
    }
    return formatMoney(n);
  }

  /* ---------- 날짜 ---------- */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function monthKey(d) {
    var date = d instanceof Date ? d : new Date();
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1);
  }

  function parseMonthKey(key) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(key == null ? '' : key));
    if (!m) { return null; }
    var y = parseInt(m[1], 10), mo = parseInt(m[2], 10);
    if (mo < 1 || mo > 12 || y < 1900 || y > 2200) { return null; }
    return { year: y, month: mo };
  }

  function shiftMonth(key, delta) {
    var p = parseMonthKey(key) || parseMonthKey(monthKey());
    var idx = (p.year * 12 + (p.month - 1)) + (delta || 0);
    var y = Math.floor(idx / 12), mo = (idx % 12) + 1;
    return y + '-' + pad2(mo);
  }

  function monthLabel(key) {
    var p = parseMonthKey(key);
    return p ? p.year + '년 ' + p.month + '월' : '';
  }

  /** 오늘 날짜 키 'YYYY-MM-DD' */
  function dateKey(d) {
    var date = d instanceof Date ? d : new Date();
    return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
  }

  /** 실제로 있는 날짜인지 ('2026-02-30' 같은 값 거부) */
  function isValidDateKey(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v == null ? '' : v));
    if (!m) { return false; }
    var y = parseInt(m[1], 10), mo = parseInt(m[2], 10), day = parseInt(m[3], 10);
    if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || day < 1 || day > 31) { return false; }
    var dt = new Date(y, mo - 1, day);
    return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === day;
  }

  function normalizeDate(v) {
    return isValidDateKey(v) ? String(v) : '';
  }

  /** '2026-11-27' → '11월 27일' */
  function dateLabel(key) {
    var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(key == null ? '' : key));
    if (!m) { return ''; }
    return parseInt(m[1], 10) + '월 ' + parseInt(m[2], 10) + '일';
  }

  var WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

  function weekdayLabel(key) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key == null ? '' : key));
    if (!m) { return ''; }
    var dt = new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
    return WEEKDAYS[dt.getDay()];
  }

  /** 그 달의 일수 */
  function daysInMonth(key) {
    var p = parseMonthKey(key);
    return p ? new Date(p.year, p.month, 0).getDate() : 0;
  }

  /** 그 달 1일의 요일 (0=일요일) */
  function firstWeekdayOfMonth(key) {
    var p = parseMonthKey(key);
    return p ? new Date(p.year, p.month - 1, 1).getDay() : 0;
  }

  /* ---------- id ---------- */

  var idSeq = 0;
  function newId(prefix) {
    idSeq += 1;
    return (prefix || 'i') + Date.now().toString(36) + idSeq.toString(36) +
      Math.random().toString(36).slice(2, 6);
  }

  /* ---------- 목록 다루기 ---------- */

  function findItem(list, id) {
    var arr = list || [];
    for (var i = 0; i < arr.length; i++) { if (arr[i] && arr[i].id === id) { return arr[i]; } }
    return null;
  }

  function indexOfItem(list, id) {
    var arr = list || [];
    for (var i = 0; i < arr.length; i++) { if (arr[i] && arr[i].id === id) { return i; } }
    return -1;
  }

  function updateItem(list, id, patch) {
    var it = findItem(list, id);
    if (it && patch) {
      for (var k in patch) { if (Object.prototype.hasOwnProperty.call(patch, k)) { it[k] = patch[k]; } }
    }
    return it;
  }

  function removeItem(list, id) {
    var i = indexOfItem(list, id);
    if (i < 0) { return false; }
    list.splice(i, 1);
    return true;
  }

  function filterBy(list, key, value) {
    var out = [];
    (list || []).forEach(function (it) { if (it && it[key] === value) { out.push(it); } });
    return out;
  }

  /** 금액 낮은 순(오름차순) 사본. 같으면 이름 순. */
  function sortByAmountAsc(list) {
    var arr = (list || []).slice();
    arr.sort(function (a, b) {
      var d = toAmount(a && a.amount) - toAmount(b && b.amount);
      if (d !== 0) { return d; }
      var an = String((a && a.name) || ''), bn = String((b && b.name) || '');
      return an < bn ? -1 : (an > bn ? 1 : 0);
    });
    return arr;
  }

  /** 자산현황 합계에서 빼 둔 항목인지 */
  function isExcluded(it) {
    return !!(it && it.excludeFromTotal === true);
  }

  /* ---------- 집계 ---------- */

  /** 자산 요약. excludeFromTotal === true 인 자산은 합계·분류별 금액·차트에서 빠진다. */
  function assetSummary(assets) {
    var byCat = {}, byCatExcluded = {};
    ASSET_CATS.forEach(function (c) { byCat[c.key] = 0; byCatExcluded[c.key] = 0; });
    var totalAssets = 0, totalDebt = 0, excluded = 0, excludedCount = 0;
    (assets || []).forEach(function (it) {
      if (!it) { return; }
      var cat = Object.prototype.hasOwnProperty.call(byCat, it.cat) ? it.cat : 'cash';
      var amt = toAmount(it.amount);
      if (cat === 'debt') {
        byCat.debt += amt;
        totalDebt += amt;
        return;
      }
      if (isExcluded(it)) {
        byCatExcluded[cat] += amt;
        excluded += amt;
        excludedCount += 1;
        return;
      }
      byCat[cat] += amt;
      totalAssets += amt;
    });
    return {
      byCat: byCat,
      byCatExcluded: byCatExcluded,
      assets: totalAssets,
      debt: totalDebt,
      net: totalAssets - totalDebt,
      debtRatio: ratio(totalDebt, totalAssets),
      excluded: excluded,
      excludedCount: excludedCount,
      count: (assets || []).length
    };
  }

  /** 날짜별 지출·수입·저축 합계와 날짜 없는 내역
   *  monthKey 를 주면 그 달 밖의 날짜는 '날짜 없음'으로 묶는다. */
  function dayTotals(month, monthKeyValue) {
    var byDate = {}, undated = [];
    ((month && month.items) || []).forEach(function (it) {
      if (!it) { return; }
      var date = normalizeDate(it.date);
      if (date && monthKeyValue && date.slice(0, 7) !== monthKeyValue) { date = ''; }
      if (!date) { undated.push(it); return; }
      if (!byDate[date]) { byDate[date] = { date: date, expense: 0, income: 0, saving: 0, count: 0 }; }
      var amt = toAmount(it.amount);
      if (it.type === 'income') { byDate[date].income += amt; }
      else if (it.type === 'saving') { byDate[date].saving += amt; }
      else { byDate[date].expense += amt; }
      byDate[date].count += 1;
    });
    return { byDate: byDate, undated: undated };
  }

  /** 특정 날짜의 내역 (지출 → 저축 → 수입 순, 같으면 입력 순서) */
  function itemsOnDate(items, date) {
    var order = { fixed: 0, variable: 1, saving: 2, income: 3 };
    var out = [];
    (items || []).forEach(function (it) {
      if (it && normalizeDate(it.date) === date) { out.push(it); }
    });
    out.sort(function (a, b) {
      var d = (order[a.type] == null ? 9 : order[a.type]) - (order[b.type] == null ? 9 : order[b.type]);
      return d;
    });
    return out;
  }

  function monthSummary(month) {
    var m = month || {};
    var sum = { income: 0, fixed: 0, variable: 0, saving: 0 };
    (m.items || []).forEach(function (it) {
      if (!it) { return; }
      var k = it.type;
      if (Object.prototype.hasOwnProperty.call(sum, k) && k !== 'fixed' && k !== 'variable') {
        sum[k] += toAmount(it.amount);
      } else if (k === 'fixed') { sum.fixed += toAmount(it.amount); }
      else if (k === 'variable') { sum.variable += toAmount(it.amount); }
    });
    var expense = sum.fixed + sum.variable;
    var balance = sum.income - expense - sum.saving;
    var budget = toAmount(m.budget);
    return {
      income: sum.income,
      fixed: sum.fixed,
      variable: sum.variable,
      saving: sum.saving,
      expense: expense,
      balance: balance,
      savingRate: ratio(sum.saving, sum.income),
      budget: budget,
      budgetRate: ratio(expense, budget),
      budgetLeft: budget - expense,
      budgetOver: budget > 0 && expense > budget,
      hasIncome: sum.income > 0
    };
  }

  /** 도넛 차트 조각 (자산 4개 분류만, 0원 제외) */
  function donutSegments(byCat, total) {
    var segs = [], acc = 0;
    ASSET_CATS.forEach(function (c) {
      if (c.key === 'debt') { return; }
      var amt = toAmount(byCat && byCat[c.key]);
      if (amt <= 0) { return; }
      var frac = ratio(amt, total);
      segs.push({
        key: c.key, label: c.label, color: c.color,
        amount: amt, frac: frac, start: acc, percent: formatPercent(frac)
      });
      acc += frac;
    });
    return segs;
  }

  /* ---------- 월 ---------- */

  function emptyMonth() { return { budget: 0, items: [] }; }

  function ensureMonth(months, key) {
    if (!months[key]) { months[key] = emptyMonth(); }
    return months[key];
  }

  /** 지난 달 항목을 이번 달로 복사 (같은 분류+이름은 건너뜀)
   *  targetMonth 를 주면 날짜의 '일'을 그 달 같은 날로 옮긴다. */
  function copyItems(fromItems, toItems, targetMonth) {
    var src = fromItems || [], dst = toItems || [];
    var added = 0, skipped = 0;
    var seen = {};
    var lastDay = targetMonth ? daysInMonth(targetMonth) : 0;
    dst.forEach(function (it) {
      if (!it) { return; }
      seen[it.type + '|' + String(it.name || '').trim()] = true;
    });
    src.forEach(function (it) {
      if (!it || !String(it.name || '').trim()) { skipped += 1; return; }
      var key = it.type + '|' + String(it.name || '').trim();
      if (seen[key]) { skipped += 1; return; }
      var date = '';
      var old = normalizeDate(it.date);
      if (targetMonth && old && lastDay) {
        var day = Math.min(parseInt(old.slice(8, 10), 10), lastDay);
        date = targetMonth + '-' + pad2(day);
      }
      dst.push({ id: newId('c'), type: it.type, name: it.name, date: date, amount: toAmount(it.amount) });
      seen[key] = true;
      added += 1;
    });
    return { items: dst, added: added, skipped: skipped };
  }

  /* ---------- 기본값 · 저장 형식 ---------- */

  var DEFAULT_ITEMS = [
    ['cash', ['입출금 통장', 'CMA · 비상금']],
    ['saving', ['주택청약종합저축', '정기예금', '적금']],
    ['invest', ['주식 · ETF', '연금저축 · IRP', '기타 투자']],
    ['estate', ['전세 · 보증금', '기타 자산']],
    ['debt', ['신용대출', '주택담보대출', '자동차 할부', '기타 부채']]
  ];

  var QUICK_NAMES = {
    income: ['급여', '상여 · 수당', '부수입', '기타 수입'],
    fixed: ['주거 · 관리비', '통신 · 인터넷', '보험료', '구독 · 멤버십', '대출 원리금', '기타 고정비'],
    variable: ['식비 · 외식', '카페 · 간식', '교통', '쇼핑 · 생활', '여가 · 여행', '경조사 · 선물', '의료 · 건강', '기타'],
    saving: ['적금', '청약 납입', '주식 · ETF · 연금', '비상금']
  };

  function defaultState() {
    var list = [];
    DEFAULT_ITEMS.forEach(function (pair) {
      pair[1].forEach(function (name, i) {
        list.push({ id: 'seed-' + pair[0] + '-' + i, cat: pair[0], name: name, amount: 0, excludeFromTotal: false });
      });
    });
    var now = new Date().toISOString();
    return { v: 1, assets: list, months: {}, createdAt: now, updatedAt: now };
  }

  function cleanName(v, fallback) {
    var s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    if (!s) { return fallback || ''; }
    return s.slice(0, 30);
  }

  /** 저장된 문자열 / 백업 JSON → 안전한 상태 객체. 형식이 아니면 throw. */
  function parseState(raw) {
    var data = raw;
    if (typeof raw === 'string') {
      try { data = JSON.parse(raw); }
      catch (e) { throw new Error('JSON 파일을 읽을 수 없어요.'); }
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('백업 파일 형식이 아니에요.');
    }
    if (!Array.isArray(data.assets) && (!data.months || typeof data.months !== 'object')) {
      throw new Error('백업 파일 형식이 아니에요.');
    }
    var now = new Date().toISOString();
    var out = {
      v: 1,
      assets: [],
      months: {},
      createdAt: typeof data.createdAt === 'string' ? data.createdAt : now,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : now
    };
    var seenIds = {};
    (Array.isArray(data.assets) ? data.assets : []).forEach(function (it) {
      if (!it || typeof it !== 'object') { return; }
      var cat = 'cash';
      for (var i = 0; i < ASSET_CATS.length; i++) {
        if (ASSET_CATS[i].key === it.cat) { cat = it.cat; break; }
      }
      var id = typeof it.id === 'string' && it.id && !seenIds[it.id] ? it.id : newId('a');
      seenIds[id] = true;
      out.assets.push({
        id: id, cat: cat, name: cleanName(it.name, '이름 없음'), amount: toAmount(it.amount),
        excludeFromTotal: it.excludeFromTotal === true
      });
    });
    var months = (data.months && typeof data.months === 'object') ? data.months : {};
    Object.keys(months).forEach(function (key) {
      if (!parseMonthKey(key)) { return; }
      var m = months[key] || {};
      var items = [];
      (Array.isArray(m.items) ? m.items : []).forEach(function (it) {
        if (!it || typeof it !== 'object') { return; }
        var type = 'variable';
        for (var i = 0; i < FLOW_TYPES.length; i++) {
          if (FLOW_TYPES[i].key === it.type) { type = it.type; break; }
        }
        var id = typeof it.id === 'string' && it.id && !seenIds[it.id] ? it.id : newId('m');
        seenIds[id] = true;
        var date = normalizeDate(it.date);
        if (date && date.slice(0, 7) !== key) { date = ''; }
        items.push({ id: id, type: type, name: cleanName(it.name, '이름 없음'), date: date, amount: toAmount(it.amount) });
      });
      out.months[key] = { budget: toAmount(m.budget), items: items };
    });
    return out;
  }

  /** 현재 상태에 다른 백업의 항목을 더한다(같은 항목은 건너뜀). 더한 건수를 돌려준다. */
  function sigKey(month, it) {
    return month + '|' + it.type + '|' + it.date + '|' + it.name + '|' + toAmount(it.amount);
  }

  /** mergeState로 새로 더해질 건수(상태는 바꾸지 않는다). */
  function countNewItems(current, incoming) {
    if (!current || !incoming) { return 0; }
    var seen = {};
    Object.keys(current.months || {}).forEach(function (k) {
      (current.months[k].items || []).forEach(function (it) { seen[sigKey(k, it)] = true; });
    });
    var n = 0;
    Object.keys(incoming.months || {}).forEach(function (k) {
      (incoming.months[k].items || []).forEach(function (it) {
        var key = sigKey(k, it);
        if (seen[key]) { return; }
        seen[key] = true;
        n++;
      });
    });
    var ids = {};
    (current.assets || []).forEach(function (a) { ids[a.id] = true; });
    (incoming.assets || []).forEach(function (a) {
      if (ids[a.id]) { return; }
      ids[a.id] = true;
      n++;
    });
    return n;
  }

  function mergeState(current, incoming) {
    if (!current || !incoming) { return 0; }
    if (!Array.isArray(current.assets)) { current.assets = []; }
    if (!current.months || typeof current.months !== 'object') { current.months = {}; }
    var added = 0;
    var assetIds = {};
    current.assets.forEach(function (a) { assetIds[a.id] = true; });
    (Array.isArray(incoming.assets) ? incoming.assets : []).forEach(function (a) {
      if (assetIds[a.id]) { return; }
      assetIds[a.id] = true;
      current.assets.push(a);
    });
    var seen = {};
    Object.keys(current.months).forEach(function (k) {
      (current.months[k].items || []).forEach(function (it) { seen[sigKey(k, it)] = true; });
    });
    Object.keys(incoming.months || {}).forEach(function (k) {
      if (!current.months[k]) { current.months[k] = { budget: 0, items: [] }; }
      (incoming.months[k].items || []).forEach(function (it) {
        var key = sigKey(k, it);
        if (seen[key]) { return; }
        seen[key] = true;
        current.months[k].items.push(it);
        added++;
      });
    });
    return added;
  }

  /* ---------- 내보내기 ---------- */

  function toJSON(state) {
    return JSON.stringify(state, null, 2);
  }

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    if (/[",\r\n]/.test(s)) { return '"' + s.replace(/"/g, '""') + '"'; }
    return s;
  }

  function csvRows(rows) {
    return rows.map(function (r) {
      return r.map(csvCell).join(',');
    }).join('\r\n');
  }

  function csvAssets(state) {
    var s = assetSummary(state && state.assets);
    var rows = [['구분', '분류', '항목', '금액', '비중(%)', '자산현황 제외']];
    ASSET_CATS.forEach(function (c) {
      var isDebt = c.key === 'debt';
      var whole = isDebt ? s.debt : s.assets;
      sortByAmountAsc(filterBy(state && state.assets, 'cat', c.key)).forEach(function (it) {
        var ex = !isDebt && isExcluded(it);
        rows.push([
          isDebt ? '부채' : '자산', c.label, it.name || '', toAmount(it.amount),
          ex ? '' : (ratio(toAmount(it.amount), whole) * 100).toFixed(1),
          ex ? 'Y' : ''
        ]);
      });
    });
    rows.push([]);
    rows.push(['합계', '총자산', '', s.assets, s.assets > 0 ? '100.0' : '0.0', '']);
    rows.push(['합계', '총부채', '', s.debt, '', '']);
    rows.push(['합계', '순자산', '', s.net, '', '']);
    rows.push(['합계', '부채비율', '', formatPercent(s.debtRatio), '', '']);
    if (s.excludedCount > 0) {
      rows.push(['합계', '자산현황 제외', '', s.excluded, '', 'Y']);
    }
    return csvRows(rows);
  }

  function csvMonthly(state) {
    var rows = [['월', '날짜', '분류', '항목', '금액']];
    var months = Object.keys((state && state.months) || {}).sort().reverse();
    months.forEach(function (key) {
      var m = state.months[key] || {};
      var label = monthLabel(key);
      rows.push([label, '', '[예산]', '목표 예산', toAmount(m.budget)]);
      FLOW_TYPES.forEach(function (t) {
        filterBy(m.items, 'type', t.key).forEach(function (it) {
          rows.push([label, normalizeDate(it.date), t.tag, it.name || '', toAmount(it.amount)]);
        });
      });
      var s = monthSummary(m);
      rows.push([label, '', '[요약]', '총 수입', s.income]);
      rows.push([label, '', '[요약]', '총 지출', s.expense]);
      rows.push([label, '', '[요약]', '총 저축·투자', s.saving]);
      rows.push([label, '', '[요약]', '월 잔액', s.balance]);
      rows.push([label, '', '[요약]', '저축률', formatPercent(s.savingRate)]);
      rows.push([]);
    });
    if (!months.length) { rows.push(['기록 없음', '', '', '', '']); }
    return csvRows(rows);
  }

  return {
    APP_VERSION: APP_VERSION,
    ASSET_CATS: ASSET_CATS,
    FLOW_TYPES: FLOW_TYPES,
    DEFAULT_ITEMS: DEFAULT_ITEMS,
    QUICK_NAMES: QUICK_NAMES,
    toAmount: toAmount,
    ratio: ratio,
    formatMoney: formatMoney,
    formatWon: formatWon,
    formatShort: formatShort,
    formatPercent: formatPercent,
    formatCompactAmount: formatCompactAmount,
    monthKey: monthKey,
    parseMonthKey: parseMonthKey,
    shiftMonth: shiftMonth,
    monthLabel: monthLabel,
    dateKey: dateKey,
    isValidDateKey: isValidDateKey,
    normalizeDate: normalizeDate,
    dateLabel: dateLabel,
    weekdayLabel: weekdayLabel,
    daysInMonth: daysInMonth,
    firstWeekdayOfMonth: firstWeekdayOfMonth,
    newId: newId,
    findItem: findItem,
    indexOfItem: indexOfItem,
    updateItem: updateItem,
    removeItem: removeItem,
    filterBy: filterBy,
    sortByAmountAsc: sortByAmountAsc,
    isExcluded: isExcluded,
    assetSummary: assetSummary,
    monthSummary: monthSummary,
    dayTotals: dayTotals,
    itemsOnDate: itemsOnDate,
    donutSegments: donutSegments,
    emptyMonth: emptyMonth,
    ensureMonth: ensureMonth,
    copyItems: copyItems,
    defaultState: defaultState,
    parseState: parseState,
    mergeState: mergeState,
    countNewItems: countNewItems,
    toJSON: toJSON,
    csvAssets: csvAssets,
    csvMonthly: csvMonthly,
    csvRows: csvRows
  };
});
