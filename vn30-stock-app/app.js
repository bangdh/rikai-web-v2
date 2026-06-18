'use strict';

const VN30_TICKERS = [
  'ACB','BCM','BID','BVH','CTG','FPT','GAS','GVR','HDB','HPG',
  'MBB','MSN','MWG','NVL','PDR','PLX','PNJ','POW','SAB','SSI',
  'STB','TCB','TPB','VCB','VHM','VIC','VJC','VNM','VPB','VRE'
];

// TCBS public API – no auth required
const TCBS_QUOTE_URL = 'https://apipubaws.tcbs.com.vn/stock-insight/v2/stock/quote?symbols=';
const VN30_INDEX_URL = 'https://apipubaws.tcbs.com.vn/stock-insight/v1/indice/VN30';

let stockData = {};
let sortKey = 'ticker';
let sortAsc = true;
let refreshInterval = null;
let isLoading = false;

// ── Fetch ─────────────────────────────────────────────────────────────────────

async function fetchJSON(url) {
  const resp = await fetch(url, {
    headers: { 'Accept': 'application/json' },
    mode: 'cors'
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.json();
}

async function fetchAllStocks() {
  if (isLoading) return;
  isLoading = true;
  setStatus('loading');

  try {
    const symbols = VN30_TICKERS.join(',');
    const [quoteData, indexData] = await Promise.allSettled([
      fetchJSON(TCBS_QUOTE_URL + encodeURIComponent(symbols)),
      fetchJSON(VN30_INDEX_URL)
    ]);

    if (quoteData.status === 'fulfilled') {
      processQuoteData(quoteData.value);
      updateSummary();
      renderTable();
      updateTime();
      setStatus('active');
    } else {
      console.error('Quote fetch failed:', quoteData.reason);
      setStatus('error');
      showError('Không thể tải dữ liệu. Kiểm tra kết nối hoặc thử lại sau.');
    }

    if (indexData.status === 'fulfilled') {
      updateIndexDisplay(indexData.value);
    }
  } catch (err) {
    console.error(err);
    setStatus('error');
    showError('Lỗi kết nối API.');
  } finally {
    isLoading = false;
  }
}

// ── Process ───────────────────────────────────────────────────────────────────

function processQuoteData(data) {
  // TCBS v2 returns { data: [ { ticker, open, high, low, close, volume, ... } ] }
  const list = Array.isArray(data) ? data : (data.data || data.quotes || []);

  list.forEach(q => {
    const ticker = (q.ticker || q.symbol || '').toUpperCase();
    if (!VN30_TICKERS.includes(ticker)) return;

    const close    = +(q.close ?? q.price ?? 0);
    const refPrice = +(q.referencePrice ?? q.ref ?? q.basicPrice ?? 0);
    const ceil     = +(q.ceilingPrice ?? q.ceil ?? 0);
    const floor    = +(q.floorPrice ?? q.floor ?? 0);
    const open     = +(q.open ?? 0);
    const high     = +(q.high ?? 0);
    const low      = +(q.low ?? 0);
    const volume   = +(q.volume ?? q.totalVolume ?? 0);
    const value    = +(q.value ?? q.totalValue ?? 0);

    const change    = refPrice ? close - refPrice : 0;
    const pctChange = refPrice ? (change / refPrice) * 100 : 0;

    const prev = stockData[ticker];
    stockData[ticker] = {
      ticker, close, refPrice, ceil, floor,
      open, high, low, volume, value,
      change, pctChange,
      prevClose: prev?.close ?? null
    };
  });
}

function updateIndexDisplay(data) {
  const idx = data?.data ?? data;
  if (!idx) return;
  const val   = +(idx.indexValue ?? idx.close ?? idx.value ?? 0);
  const chg   = +(idx.indexChange ?? idx.change ?? 0);
  const pct   = +(idx.percentChange ?? idx.pctChange ?? (val ? chg / (val - chg) * 100 : 0));

  const valEl = document.getElementById('indexValue');
  const chgEl = document.getElementById('indexChange');

  if (val) valEl.textContent = val.toFixed(2);

  if (chg !== 0) {
    const sign = chg > 0 ? '+' : '';
    chgEl.textContent = `${sign}${chg.toFixed(2)} (${sign}${pct.toFixed(2)}%)`;
    chgEl.className   = 'change ' + (chg > 0 ? 'up' : 'down');
  }
}

// ── Render ────────────────────────────────────────────────────────────────────

function renderTable() {
  const tbody = document.getElementById('stockTableBody');
  const stocks = Object.values(stockData);

  if (!stocks.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="loading">Không có dữ liệu</td></tr>';
    return;
  }

  stocks.sort((a, b) => {
    let av = a[sortKey], bv = b[sortKey];
    if (typeof av === 'string') av = av.toLowerCase(), bv = bv.toLowerCase();
    if (av < bv) return sortAsc ? -1 : 1;
    if (av > bv) return sortAsc ? 1 : -1;
    return 0;
  });

  tbody.innerHTML = stocks.map(s => buildRow(s)).join('');

  // Flash rows that changed
  stocks.forEach(s => {
    if (s.prevClose === null || s.prevClose === s.close) return;
    const row = document.querySelector(`tr[data-ticker="${s.ticker}"]`);
    if (!row) return;
    row.classList.remove('flash-up', 'flash-down');
    void row.offsetWidth; // reflow
    row.classList.add(s.close > s.prevClose ? 'flash-up' : 'flash-down');
  });
}

function priceClass(s) {
  if (!s.refPrice) return '';
  if (s.ceil && s.close >= s.ceil) return 'ceil';
  if (s.floor && s.close <= s.floor) return 'floor';
  if (s.close > s.refPrice) return 'up';
  if (s.close < s.refPrice) return 'down';
  return 'ref';
}

function fmt(n, digits = 2) {
  if (!n && n !== 0) return '--';
  return n.toLocaleString('vi-VN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fmtVol(n) {
  if (!n) return '--';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(0) + 'K';
  return n.toLocaleString('vi-VN');
}

function fmtVal(n) {
  if (!n) return '--';
  // value in VND → convert to billion
  const bil = n / 1e9;
  return bil >= 1 ? bil.toFixed(1) : (n / 1e6).toFixed(1) + ' tr';
}

function buildRow(s) {
  const cls     = priceClass(s);
  const sign    = s.change > 0 ? '+' : '';
  const chgText = s.change !== 0 ? `${sign}${fmt(s.change)}` : '0.00';
  const pctText = s.pctChange !== 0 ? `${sign}${s.pctChange.toFixed(2)}%` : '0.00%';

  return `<tr data-ticker="${s.ticker}">
    <td class="ticker-cell">${s.ticker}</td>
    <td class="price-cell ${cls}">${s.close ? fmt(s.close) : '--'}</td>
    <td class="change-cell ${cls}">${chgText}</td>
    <td class="pct-cell ${cls}">${pctText}</td>
    <td>${s.open ? fmt(s.open) : '--'}</td>
    <td class="${s.high === s.close && s.close > s.refPrice ? 'up' : ''}">${s.high ? fmt(s.high) : '--'}</td>
    <td class="${s.low === s.close && s.close < s.refPrice ? 'down' : ''}">${s.low ? fmt(s.low) : '--'}</td>
    <td class="ref">${s.refPrice ? fmt(s.refPrice) : '--'}</td>
    <td class="volume-cell">${fmtVol(s.volume)}</td>
    <td class="value-cell">${fmtVal(s.value)}</td>
  </tr>`;
}

// ── Summary ───────────────────────────────────────────────────────────────────

function updateSummary() {
  let up = 0, down = 0, neutral = 0, ceil = 0, floor = 0;
  Object.values(stockData).forEach(s => {
    if (!s.refPrice || !s.close) { neutral++; return; }
    if (s.ceil && s.close >= s.ceil) { ceil++; up++; return; }
    if (s.floor && s.close <= s.floor) { floor++; down++; return; }
    if (s.close > s.refPrice) up++;
    else if (s.close < s.refPrice) down++;
    else neutral++;
  });
  document.getElementById('upCount').textContent      = up;
  document.getElementById('downCount').textContent    = down;
  document.getElementById('neutralCount').textContent = neutral;
  document.getElementById('ceilCount').textContent    = ceil;
  document.getElementById('floorCount').textContent   = floor;
}

// ── UI helpers ────────────────────────────────────────────────────────────────

function setStatus(state) {
  const dot  = document.getElementById('statusDot');
  const text = document.getElementById('statusText');
  dot.className = 'status-dot';
  if (state === 'active')  { dot.classList.add('active'); text.textContent = 'Realtime'; }
  if (state === 'error')   { dot.classList.add('error');  text.textContent = 'Lỗi kết nối'; }
  if (state === 'loading') { text.textContent = 'Đang cập nhật...'; }
}

function updateTime() {
  const now = new Date();
  document.getElementById('lastUpdate').textContent = now.toLocaleTimeString('vi-VN');
}

function showError(msg) {
  const tbody = document.getElementById('stockTableBody');
  if (!Object.keys(stockData).length) {
    tbody.innerHTML = `<tr><td colspan="10" class="loading" style="color:var(--red)">${msg}</td></tr>`;
  }
}

// ── Sort ──────────────────────────────────────────────────────────────────────

function sortTable(key) {
  if (sortKey === key) sortAsc = !sortAsc;
  else { sortKey = key; sortAsc = key === 'ticker'; }
  renderTable();
}

// ── Init ──────────────────────────────────────────────────────────────────────

function isMarketHours() {
  const now = new Date();
  const day = now.getDay();   // 0=Sun, 6=Sat
  if (day === 0 || day === 6) return false;
  const h = now.getHours(), m = now.getMinutes();
  const mins = h * 60 + m;
  return (mins >= 9 * 60 && mins < 15 * 60 + 15); // 09:00–15:15
}

function startPolling() {
  fetchAllStocks();
  const interval = isMarketHours() ? 5000 : 60000; // 5s during market, 60s off-hours
  refreshInterval = setInterval(() => {
    fetchAllStocks();
    // adjust interval at boundaries
    clearInterval(refreshInterval);
    startPolling();
  }, interval);
}

document.addEventListener('DOMContentLoaded', () => {
  startPolling();
  // Show market-hours hint off hours
  if (!isMarketHours()) {
    document.getElementById('statusText').textContent = 'Ngoài giờ giao dịch (dữ liệu cuối phiên)';
  }
});
