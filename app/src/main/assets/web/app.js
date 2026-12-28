(() => {
  const STORAGE_KEY = 'my_cash_v1';

  const BANK_COLORS = {
    'VPBANK': '#659B5E',
    'VP BANK': '#659B5E',
    'VIETCOMBANK': '#3F7D58',
    'VCB': '#3F7D58',
    'MOMO': '#A53860',
    'MB BANK': '#4A6FA5',
    'TECHCOMBANK': '#DF5032',
    'TIỀN MẶT': '#8D5EC2',
  };

  const CAT_COLORS = {
    'Ăn uống': '#DF5032',
    'Xe cộ': '#8D5EC2',
    'Học tập': '#4A6FA5',
    'Du lịch': '#659B5E',
    'Khác': '#6D645B',
  };

  function categoryIcon(cat) {
    const paths = {
      'Ăn uống': '<path d="M4 12h16c0 5-3 8-8 8s-8-3-8-8ZM8 8V4m4 4V3m4 5V4"/>',
      'Xe cộ': '<circle cx="6" cy="17" r="3"/><circle cx="18" cy="17" r="3"/><path d="m6 17 5-9 7 9M9 8h4m1-3h3l2 6"/>',
      'Học tập': '<path d="M12 6c-3-2-6-2-9-1v13c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v13"/>',
      'Du lịch': '<path d="m3 13 8-2 5-7 2 1-3 7 5 4-1 2-7-3-5 4-2-1 3-5-5 2z"/>',
      'Khác': '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18m-14 5h4"/>',
    };
    return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[cat] || paths['Khác']}</svg>`;
  }

  const BANK_CODES = {
    'VPBANK': 'VP',
    'VP BANK': 'VP',
    'VIETCOMBANK': 'VCB',
    'VCB': 'VCB',
    'MOMO': 'MOMO',
    'MB BANK': 'MB',
    'TECHCOMBANK': 'TCB',
    'TIỀN MẶT': 'CASH',
  };

  const CATS = ['Ăn uống', 'Xe cộ', 'Học tập', 'Du lịch', 'Khác'];
  const TODAY = new Date();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

  const DEFAULT_STATE = {
    activeTab: 'ledger',
    initialBalance: 0,
    savings: { target: 0, amount: 0, history: [] },
    goal: { target: 0, reached: false },
    entries: [],
    notifications: [],
  };

  let state = loadState();
  let ledgerFilter = 'all';
  let selectedYear = TODAY.getFullYear();
  let selectedMonth = TODAY.getMonth();
  let selectedCalDay = null;
  let cameraStream = null;
  let capturedDataUrl = '';
  let manualType = 'out';
  let manualCat = 'Ăn uống';
  let cameraType = 'out';
  let cameraCat = 'Ăn uống';
  let usageMode = 'week'; // 'week' (7 ngày) | 'month' (12 tháng) | 'year' (3 năm)
  let panelEnterTimer = 0;
  let highlightTxId = null;
  let shownTab = '';

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_STATE);
      return { ...structuredClone(DEFAULT_STATE), ...JSON.parse(raw) };
    } catch {
      return structuredClone(DEFAULT_STATE);
    }
  }

  function storeLocal() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* het dung luong */ }
  }

  function saveState() {
    if (window.Android) pushNative();
    storeLocal();
  }

  // ==================== CAU NOI ANDROID ====================
  let synced = new Map(); // id -> phan loai da co ben Android
  let syncedBalance = 0;
  let syncedGoalTarget = 0;

  function pullNative() {
    const data = JSON.parse(window.Android.getData());
    const images = new Map(state.entries.filter((e) => e.receiptImg).map((e) => [e.id, e.receiptImg]));
    state.entries = data.entries.map((e) => (images.has(e.id) ? { ...e, receiptImg: images.get(e.id) } : e));
    state.initialBalance = data.initialBalance;
    if (typeof data.goalTarget === 'number' && data.goalTarget > 0) {
      state.goal.target = data.goalTarget;
    } else if (state.goal.target > 0 && window.Android.setGoalTarget) {
      window.Android.setGoalTarget(state.goal.target);
      data.goalTarget = state.goal.target;
    }
    synced = new Map(state.entries.map((e) => [e.id, e.cat]));
    syncedBalance = state.initialBalance;
    syncedGoalTarget = typeof data.goalTarget === 'number' ? data.goalTarget : 0;
  }

  // Chi gui phan thay doi, de khong ghi de giao dich vua doc tu thong bao.
  function pushNative() {
    const now = new Map(state.entries.map((e) => [e.id, e.cat]));
    for (const e of state.entries) {
      if (!synced.has(e.id)) {
        const { receiptImg, ...plain } = e;
        window.Android.addEntry(JSON.stringify(plain));
      } else if (synced.get(e.id) !== e.cat) {
        window.Android.updateCategory(e.id, e.cat);
      }
    }
    for (const id of synced.keys()) if (!now.has(id)) window.Android.removeEntry(id);
    if (state.initialBalance !== syncedBalance) window.Android.setInitialBalance(String(state.initialBalance));
    if (state.goal.target !== syncedGoalTarget && window.Android.setGoalTarget) {
      window.Android.setGoalTarget(state.goal.target);
    }
    synced = now;
    syncedBalance = state.initialBalance;
    syncedGoalTarget = state.goal.target;
  }

  function formatVnd(num) {
    return new Intl.NumberFormat('vi-VN').format(Math.abs(Math.round(num)));
  }

  function formatCompact(num) {
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')}tr`;
    if (num >= 1_000) return `${Math.round(num / 1_000)}k`;
    return `${num}`;
  }

  function formatTime(ts) {
    const d = new Date(ts);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${dd}/${mm} ${hh}:${min}`;
  }

  function formatFullDateTime(ts) {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${hh}:${min}:${ss} · ${dd}/${mm}/${yyyy}`;
  }

  function parseDigits(str) {
    return Number(String(str || '').replace(/\D/g, '')) || 0;
  }

  function bankColor(bank) {
    const key = (bank || '').toUpperCase();
    for (const [k, v] of Object.entries(BANK_COLORS)) {
      if (key.includes(k)) return v;
    }
    return '#231F1D';
  }

  function bankCode(bank) {
    const key = (bank || '').toUpperCase();
    for (const [k, v] of Object.entries(BANK_CODES)) {
      if (key.includes(k)) return v;
    }
    return key.slice(0, 4) || 'CASH';
  }

  function showToast(msg) {
    const el = document.getElementById('nbToast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  // Noi dung thong bao ngan hang la van ban tu ben ngoai: luon escape truoc khi chen vao HTML.
  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[ch]));
  }

  // Counts a figure from its previous value to the new one instead of jumping.
  function tweenNumber(el, to, render, duration = 460) {
    const from = el._shown;
    const sameTarget = el._target === to;
    el._target = to;
    el._render = render;
    if (from === undefined || reduceMotion.matches || el.offsetParent === null) {
      if (el._raf) cancelAnimationFrame(el._raf);
      el._raf = 0;
      el._shown = to;
      render(to);
      return;
    }
    if (sameTarget) {
      if (!el._raf) render(to);
      return;
    }
    if (el._raf) cancelAnimationFrame(el._raf);
    const start = performance.now();
    const frame = (now) => {
      const t = Math.min(1, (now - start) / duration);
      el._shown = from + (to - from) * (1 - Math.pow(1 - t, 3));
      if (t < 1) {
        el._render(el._shown);
        el._raf = requestAnimationFrame(frame);
      } else {
        el._shown = to;
        el._raf = 0;
        el._render(to);
      }
    };
    el._raf = requestAnimationFrame(frame);
  }

  // ==================== VPBank & Bank Notification Parser ====================
  function parseBankNotification(pkg, title, body) {
    const full = `${title}\n${body}`.trim();
    const isVpBank = pkg.includes('vpbank') || pkg.includes('vpb') ||
      (/tài khoản:\s*\d+\*+/i.test(body) && /số dư:/i.test(body));

    const signedRegex = /(^|[^\d])([+＋\-−–－])\s*(?:vnd|vnđ|đ)?\s*(\d{1,3}(?:[.,]\d{3})+|\d{4,9})\s*(?:vnd|vnđ|đ|₫)?/i;

    let match = title.match(signedRegex);
    if (!match) {
      const cleanedBody = body.replace(/(?:số dư|so du|sd)[:\s]*[\d.,]+\s*(?:vnd|vnđ|đ)?/gi, '');
      match = cleanedBody.match(signedRegex);
    }

    if (!match) return null;

    const sign = match[2];
    const isIncome = sign === '+' || sign === '＋';
    const amount = parseDigits(match[3]);
    if (amount <= 0) return null;

    let bank = 'BANK';
    if (isVpBank) bank = 'VPBANK';
    else if (/vcb|vietcombank/i.test(full) || pkg === 'com.VCB') bank = 'VIETCOMBANK';
    else if (/momo/i.test(full) || pkg.includes('momo')) bank = 'MOMO';
    else if (/mb\s?bank/i.test(full) || pkg.includes('mbmobile')) bank = 'MB BANK';
    else if (/techcombank|tcb/i.test(full)) bank = 'TECHCOMBANK';

    const accMatch = body.match(/(?:tài khoản|tk(?:\s+vcb)?)\s*:?\s*([0-9*]+)/i);
    const balMatch = body.match(/(?:số dư|sd)\s*:?\s*([\d.,]+\s*(?:vnd|vnđ|đ))/i);

    return {
      bank,
      isIncome,
      amount,
      account: accMatch ? accMatch[1] : '—',
      balanceAfter: balMatch ? balMatch[1] : '—',
    };
  }

  // ==================== RENDERING ====================
  function renderHeader() {
    const brandTitle = document.getElementById('brandTitle');
    document.getElementById('appShell').classList.toggle('is-home', state.activeTab === 'ledger');
    const nextTitle = {
      ledger: 'My Cash', activity: 'Hoạt động', summary: 'Chi tiêu', savings: 'Mục tiêu',
    }[state.activeTab] || 'My Cash';
    if (brandTitle.textContent !== nextTitle) {
      brandTitle.textContent = nextTitle;
      if (!reduceMotion.matches) {
        brandTitle.classList.remove('title-swap');
        void brandTitle.offsetWidth;
        brandTitle.classList.add('title-swap');
      }
    }
  }

  function renderTabs() {
    document.getElementById('appContent').scrollTop = 0;
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active', 'enter'));
    const panel = document.getElementById(`tab-${state.activeTab}`);
    panel.classList.add('active', 'enter');
    clearTimeout(panelEnterTimer);
    panelEnterTimer = setTimeout(() => panel.classList.remove('enter'), 900);
    document.querySelectorAll('#bottomTaskbar .task-btn').forEach((btn) => {
      const isActive = btn.dataset.tab === state.activeTab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));
    });
    renderHeader();
    if (state.activeTab === 'savings') renderGoal();
    if (state.activeTab === 'summary' && shownTab !== 'summary') replaySummaryCount();
    shownTab = state.activeTab;
  }

  // Vừa mở tab Chi tiêu: cho số tiền chạy tăng dần từ 0 và cột dâng lên.
  function replaySummaryCount() {
    [document.querySelector('#usageOutput .usage-amount'), document.getElementById('usageSub')].forEach((el) => {
      if (!el) return;
      el._shown = 0;
      el._target = undefined;
    });
    document.querySelectorAll('#usageBars i').forEach((bar) => { bar.style.height = '0%'; });
    void document.getElementById('usageBars').offsetHeight;
    renderSummary();
  }

  function renderLedger() {
    const initInput = document.getElementById('initialBalanceInput');
    if (document.activeElement !== initInput) {
      initInput.value = state.initialBalance ? formatVnd(state.initialBalance) : '';
    }

    const totalIn = state.entries.filter((e) => e.isIncome).reduce((s, e) => s + e.amount, 0);
    const totalOut = state.entries.filter((e) => !e.isIncome).reduce((s, e) => s + e.amount, 0);
    const current = state.initialBalance + totalIn - totalOut - state.savings.amount;

    const balanceEl = document.getElementById('currentBalanceValue');
    tweenNumber(balanceEl, current, (v) => {
      balanceEl.textContent = `${v < 0 ? '-' : ''}${formatVnd(v)} đ`;
    });
    const totalInEl = document.getElementById('totalInValue');
    tweenNumber(totalInEl, totalIn, (v) => { totalInEl.textContent = `+ ${formatVnd(v)} đ`; });
    const totalOutEl = document.getElementById('totalOutValue');
    tweenNumber(totalOutEl, totalOut, (v) => { totalOutEl.textContent = `- ${formatVnd(v)} đ`; });
    const homeSpendEl = document.getElementById('homeSpendAmount');
    tweenNumber(homeSpendEl, totalOut, (v) => { homeSpendEl.textContent = `${formatVnd(v)} đ`; });
    const pct = state.goal.target ? goalPercent(current) : 0;
    document.getElementById('homeSavingsAmount').textContent = state.goal.target
      ? `${formatVnd(state.goal.target)} đ` : 'Đặt mục tiêu';
    document.getElementById('homeSavingsPercent').textContent = state.goal.target
      ? `${pct}% mục tiêu` : 'Theo dõi số dư';
    const ringFill = document.getElementById('homeGoalRingFill');
    const ringText = document.getElementById('homeGoalRingText');
    if (ringFill && ringText) {
      ringFill.style.strokeDashoffset = String(138.23 * (1 - pct / 100));
      ringText.textContent = `${pct}%`;
    }
    renderGoal();
    checkGoalAchievement();
    const today = new Date();
    const daily = Array.from({length:7}, (_, index) => {
      const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6 + index).toDateString();
      return state.entries.filter(entry => !entry.isIncome && new Date(entry.timestamp).toDateString() === date)
        .reduce((sum, entry) => sum + entry.amount, 0);
    });
    const peak = Math.max(1, ...daily);
    document.getElementById('homeSparkPath').setAttribute('d', daily.map((value, index) =>
      `${index ? 'L' : 'M'}${2 + index * 22.6} ${36 - value / peak * 30}`).join(' '));
    const reserved = document.getElementById('ledgerReserved');
    reserved.hidden = state.savings.amount === 0;
    reserved.textContent = `Đã chuyển vào quỹ: ${formatVnd(state.savings.amount)} đ`;

    const filtered = state.entries.filter((e) => {
      if (ledgerFilter === 'all') return true;
      if (ledgerFilter === 'in') return e.isIncome;
      if (ledgerFilter === 'out') return !e.isIncome;
      return e.cat === ledgerFilter;
    });

    const listEl = document.getElementById('ledgerList');
    const newTxId = highlightTxId;
    highlightTxId = null;
    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="nb-card" style="text-align:center;color:var(--muted);font-size:13px;">Chưa có giao dịch nào trong mục này.</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((e, index) => `
      <div class="tx-item${e.id === newTxId ? ' tx-new' : ''}" data-tx-id="${e.id}" role="button" tabindex="0" style="--i:${Math.min(index, 8)}">
        <div class="bank-badge category-badge" data-category="${esc(e.cat || 'Khác')}" aria-hidden="true">${categoryIcon(e.cat)}</div>
        <div class="tx-info">
          <div class="tx-top">
            <span class="tx-bank-name">${esc(e.note || e.bank || 'Giao dịch')}</span>
          </div>
          <div class="tx-note">${esc(e.bank)} · ${esc(e.cat || 'Khác')}</div>
        </div>
        ${e.receiptImg ? `<img class="tx-thumb" src="${e.receiptImg}" alt="Hóa đơn" />` : ''}
        <div class="tx-right">
          <div class="tx-amount ${e.isIncome ? 'in' : 'out'}">${e.isIncome ? '+' : '-'} ${formatVnd(e.amount)} đ</div>
          <div class="tx-time">${formatTime(e.timestamp)}</div>
        </div>
      </div>
    `).join('');

    listEl.querySelectorAll('.tx-item').forEach((row) => {
      row.addEventListener('click', () => openTxEditModal(row.dataset.txId));
      row.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openTxEditModal(row.dataset.txId);
        }
      });
    });
  }

  function availableWallet() {
    return state.initialBalance + state.entries.reduce((sum, entry) =>
      sum + (entry.isIncome ? entry.amount : -entry.amount), 0) - state.savings.amount;
  }

  function goalPercent(wallet) {
    if (!state.goal.target) return 0;
    return Math.max(0, Math.min(100, Math.floor(wallet / state.goal.target * 100)));
  }

  function renderGoal() {
    const wallet = availableWallet();
    const target = state.goal.target;
    const percent = goalPercent(wallet);
    document.getElementById('goalTarget').textContent = target
      ? 'Mục tiêu ' + formatVnd(target) + ' đ' : 'Chưa đặt số tiền mục tiêu';
    document.getElementById('goalStatus').textContent = !target ? 'Chưa đặt'
      : wallet >= target ? 'Đã đạt mục tiêu' : 'Đang thực hiện';
    const walletEl = document.getElementById('goalWallet');
    const percentEl = document.getElementById('goalPercent');
    const remainingEl = document.getElementById('goalRemaining');
    tweenNumber(walletEl, wallet, (v) => {
      walletEl.textContent = (v < 0 ? '-' : '') + formatVnd(v) + ' đ';
      percentEl.textContent = goalPercent(v) + '% mục tiêu';
      remainingEl.textContent = !target ? ''
        : v >= target ? 'Đã đủ số tiền' : 'Cần kiếm thêm ' + formatVnd(target - v) + ' đ';
    });
    const segments = document.getElementById('goalSegments');
    if (!segments.children.length) {
      segments.innerHTML = Array.from({length:8}, () =>
        '<div class="savings-segment"><i class="savings-segment-fill"></i></div>').join('');
    }
    segments.setAttribute('aria-valuenow', String(percent));
    segments.querySelectorAll('.savings-segment-fill').forEach((fill, index) => {
      fill.style.transitionDelay = reduceMotion.matches ? '0ms' : `${index * 28}ms`;
      fill.style.transform = 'scaleX(' + Math.max(0, Math.min(1, percent / 100 * 8 - index)) + ')';
    });
    const input = document.getElementById('goalInput');
    if (document.activeElement !== input) input.value = target ? formatVnd(target) : '';
    const legacy = document.getElementById('legacySavings');
    legacy.hidden = !state.savings.amount && !state.savings.history.length;
    document.getElementById('legacySavingsAmount').textContent =
      'Đã chuyển vào quỹ trước đây: ' + formatVnd(state.savings.amount) + ' đ. Khoản này vẫn được giữ riêng.';
    document.getElementById('savingsHistory').innerHTML = state.savings.history.map(item =>
      '<div class="tx-item"><div class="tx-info"><div class="tx-bank-name">Chuyển vào quỹ</div><div class="tx-time">' +
      formatTime(item.timestamp) + '</div></div><strong>' + formatVnd(item.amount) + ' đ</strong></div>').join('');
  }

  function checkGoalAchievement() {
    const reached = state.goal.target > 0 && availableWallet() >= state.goal.target;
    if (reached === state.goal.reached) return;
    state.goal.reached = reached;
    saveState();
    if (reached) {
      document.getElementById('goalCelebrationMessage').textContent =
        'Bạn đã đạt mục tiêu số dư khả dụng ' + formatVnd(state.goal.target) + ' đ!';
      openModal('goalCelebration');
    }
  }
  function renderActivity() {
    const query = (document.getElementById('actSearchInput').value || '').trim().toLowerCase();
    const typeF = document.getElementById('actTypeFilter').value;
    const catF = document.getElementById('actCatFilter').value;
    const bankF = document.getElementById('actBankFilter').value;

    const totalSpend = state.entries.filter((e) => !e.isIncome).reduce((s, e) => s + e.amount, 0);
    document.getElementById('actSummarySub').textContent = `Toàn bộ · ${formatVnd(totalSpend)} đ chi`;

    const filtered = state.entries.filter((e) => {
      if (typeF === 'in' && !e.isIncome) return false;
      if (typeF === 'out' && e.isIncome) return false;
      if (catF !== 'all' && e.cat !== catF) return false;
      if (bankF !== 'all' && !e.bank.toUpperCase().replace(/\s/g, '').includes(bankF.replace(/\s/g, ''))) return false;
      if (query) {
        const hay = `${e.bank} ${e.note} ${e.cat} ${e.title || ''} ${e.raw || ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    const container = document.getElementById('activityGroups');
    if (filtered.length === 0) {
      container.innerHTML = `<div class="nb-card" style="text-align:center;color:var(--muted);font-size:13px;">Không có hoạt động phù hợp.</div>`;
      return;
    }

    // Group by Day
    const groups = new Map();
    const today = TODAY;
    const yesterday = new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() - 1);

    for (const e of filtered) {
      const d = new Date(e.timestamp);
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (!groups.has(key)) {
        let label = `${d.getDate()} THG ${d.getMonth() + 1}`;
        if (d.toDateString() === today.toDateString()) label = 'HÔM NAY';
        else if (d.toDateString() === yesterday.toDateString()) label = 'HÔM QUA';
        groups.set(key, { label, items: [] });
      }
      groups.get(key).items.push(e);
    }

    let tileIndex = 0;
    container.innerHTML = Array.from(groups.values()).map((g) => {
      const net = g.items.reduce((s, x) => s + (x.isIncome ? x.amount : -x.amount), 0);
      const netStr = `${net >= 0 ? '+' : '-'}${formatVnd(net)}`;
      return `
        <div class="day-group">
          <div class="day-group-head">
            <span>${g.label}</span>
            <span>${netStr}</span>
          </div>
          <div class="day-group-grid">
            ${g.items.map((e) => {
              const icon = categoryIcon(e.cat);
              const badgeTxt = `${e.isIncome ? '+' : ''}${formatCompact(e.amount)} đ`;
              const delay = `--i:${Math.min(tileIndex++, 8)}`;
              if (e.receiptImg) {
                return `
                  <div class="act-tile has-photo" data-act-tx="${esc(e.id)}" role="button" tabindex="0" style="${delay}">
                    <img class="act-tile-photo" src="${e.receiptImg}" alt="${esc(e.note)}" />
                    <span class="act-tile-badge ${e.isIncome ? 'income' : ''}">${badgeTxt}</span>
                  </div>
                `;
              }
              return `
                <div class="act-tile" data-act-tx="${esc(e.id)}" role="button" tabindex="0" style="${delay}">
                  <div class="act-tile-icon">${icon}</div>
                  <div class="act-tile-label">${esc(e.note || e.bank)}</div>
                  <div class="act-tile-bank">${esc(e.bank)}</div>
                  <span class="act-tile-badge ${e.isIncome ? 'income' : ''}">${badgeTxt}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      `;
    }).join('');

    container.querySelectorAll('.act-tile').forEach((tile) => {
      tile.addEventListener('click', () => openActivityItemDetail(tile.dataset.actTx));
      tile.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openActivityItemDetail(tile.dataset.actTx);
        }
      });
    });
  }

  function renderSummary() {
    // 1. Chi tiêu (Usage Ledger gộp: Tuần 7 ngày / Tháng 12 tháng / Năm)
    const outEntries = state.entries.filter((e) => !e.isIncome);
    const dayShorts = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const dayNames = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    const usageItems = [];
    let usageRange = '7 ngày qua';

    if (usageMode === 'week') {
      usageRange = '7 ngày qua';
      const selKey = selectedCalDay !== null ? new Date(selectedYear, selectedMonth, selectedCalDay).toDateString() : '';
      for (let i = 6; i >= 0; i--) {
        const d = new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() - i);
        const dayEntries = outEntries.filter((e) => new Date(e.timestamp).toDateString() === d.toDateString());
        usageItems.push({
          key: `day-${d.getTime()}`,
          short: dayShorts[d.getDay()],
          title: dayNames[d.getDay()],
          label: `${dayNames[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`,
          value: dayEntries.reduce((s, e) => s + e.amount, 0),
          count: dayEntries.length,
          selected: selKey ? d.toDateString() === selKey : i === 0,
        });
      }
      if (!usageItems.some((item) => item.selected)) usageItems[6].selected = true;
    } else if (usageMode === 'month') {
      usageRange = '24 tháng';
      const anchor = new Date(TODAY.getFullYear(), TODAY.getMonth(), 1);
      for (let i = 23; i >= 0; i--) {
        const d = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1);
        const monthBarEntries = outEntries.filter((e) => {
          const ed = new Date(e.timestamp);
          return ed.getFullYear() === d.getFullYear() && ed.getMonth() === d.getMonth();
        });
        const label = `Tháng ${d.getMonth() + 1}/${d.getFullYear()}`;
        usageItems.push({
          key: `month-${d.getFullYear()}-${d.getMonth()}`,
          year: d.getFullYear(),
          month: d.getMonth(),
          short: d.getMonth() === 0 ? `1/${String(d.getFullYear()).slice(-2)}` : String(d.getMonth() + 1),
          title: label,
          label,
          value: monthBarEntries.reduce((s, e) => s + e.amount, 0),
          count: monthBarEntries.length,
          selected: d.getFullYear() === selectedYear && d.getMonth() === selectedMonth,
        });
      }
      if (!usageItems.some((item) => item.selected)) usageItems[usageItems.length - 1].selected = true;
    } else {
      usageRange = '10 năm';
      const endYear = Math.max(TODAY.getFullYear(), selectedYear);
      const startYear = endYear - 9;
      for (let y = startYear; y <= endYear; y++) {
        const yearBarEntries = outEntries.filter((e) => new Date(e.timestamp).getFullYear() === y);
        const label = `Năm ${y}`;
        usageItems.push({
          key: `year-${y}`,
          year: y,
          short: String(y),
          title: label,
          label,
          value: yearBarEntries.reduce((s, e) => s + e.amount, 0),
          count: yearBarEntries.length,
          selected: y === selectedYear,
        });
      }
      if (!usageItems.some((item) => item.selected)) usageItems[usageItems.length - 1].selected = true;
    }

    const usagePeak = Math.max(...usageItems.map((item) => item.value));
    const usageBarsEl = document.getElementById('usageBars');
    const prevMode = usageBarsEl.dataset.mode;
    usageBarsEl.dataset.mode = usageMode;
    if (usageBarsEl.children.length !== usageItems.length) {
      usageBarsEl.innerHTML = usageItems.map(() => `
        <button type="button" aria-pressed="false">
          <span class="track"><i></i></span>
          <small></small>
        </button>
      `).join('');
      usageBarsEl.dataset.count = String(usageItems.length);
      usageBarsEl.style.setProperty('--cols', String(usageItems.length));
    }
    usageItems.forEach((item, i) => {
      const btn = usageBarsEl.children[i];
      const valueText = `${formatVnd(item.value)} đ`;
      btn.dataset.usageKey = item.key;
      btn.dataset.usageIndex = String(i);
      if (item.year !== undefined) btn.dataset.usageYear = String(item.year);
      if (item.month !== undefined) btn.dataset.usageMonth = String(item.month);
      btn.setAttribute('aria-label', `${item.label}: ${valueText}`);
      btn.title = `${item.label}: ${valueText}`;
      btn.setAttribute('aria-pressed', String(item.selected));
      btn.querySelector('small').textContent = item.short;
      btn.querySelector('i').style.height = usagePeak > 0 ? `${(100 * item.value) / usagePeak}%` : '0%';
    });
    if (usageMode !== 'week' && prevMode !== usageMode) {
      const activeBar = usageBarsEl.querySelector('[aria-pressed="true"]');
      if (activeBar) {
        requestAnimationFrame(() => {
          activeBar.scrollIntoView({ inline: 'end', block: 'nearest', behavior: 'auto' });
        });
      }
    }

    const usageSelected = usageItems.find((item) => item.selected) || usageItems[usageItems.length - 1];
    const usageOutEl = document.getElementById('usageOutput');
    let usageAmountEl = usageOutEl.querySelector('.usage-amount');
    if (!usageAmountEl) {
      usageOutEl.innerHTML = '<span class="usage-amount"></span> <small></small>';
      usageAmountEl = usageOutEl.querySelector('.usage-amount');
    }
    tweenNumber(usageAmountEl, usageSelected.value, (v) => { usageAmountEl.textContent = `${formatVnd(v)} đ`; });
    usageOutEl.querySelector('small').textContent = `· ${usageSelected.title}`;
    const usageTotal = usageItems.reduce((s, item) => s + item.value, 0);
    const usageCount = usageItems.reduce((s, item) => s + item.count, 0);
    const usageSubEl = document.getElementById('usageSub');
    tweenNumber(usageSubEl, usageTotal, (v) => {
      usageSubEl.textContent = `Tổng ${usageRange}: ${formatVnd(v)} đ · ${usageCount} biên lai`;
    });
    document.querySelectorAll('#usageModes button').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.usageMode === usageMode));
    });

    // 2. 12-Month Switcher & Calendar (1..End of Month)
    const select = document.getElementById('monthSelect');
    if (select.options.length === 0) {
      for (let m = 0; m < 12; m++) {
        const opt = document.createElement('option');
        opt.value = String(m);
        select.appendChild(opt);
      }
    }
    if (select.dataset.year !== String(selectedYear)) {
      select.dataset.year = String(selectedYear);
      for (let m = 0; m < 12; m++) select.options[m].textContent = `Tháng ${m + 1} / ${selectedYear}`;
    }
    select.value = String(selectedMonth);

    const daysInMonth = new Date(selectedYear, selectedMonth + 1, 0).getDate();
    document.getElementById('calendarDaysLabel').textContent = `${daysInMonth} NGÀY`;

    const monthEntries = state.entries.filter((e) => {
      const d = new Date(e.timestamp);
      return d.getFullYear() === selectedYear && d.getMonth() === selectedMonth;
    });

    const firstDay = new Date(selectedYear, selectedMonth, 1).getDay();
    const startOffset = (firstDay + 6) % 7;
    const grid = document.getElementById('calendarGrid');
    let html = '';

    for (let i = 0; i < startOffset; i++) html += `<div class="cal-cell empty"></div>`;

    for (let day = 1; day <= daysInMonth; day++) {
      const daySpend = monthEntries
        .filter((e) => !e.isIncome && new Date(e.timestamp).getDate() === day)
        .reduce((s, e) => s + e.amount, 0);

      const classes = ['cal-cell'];
      if (daySpend > 0) classes.push('has-spend');
      if (selectedCalDay === day) classes.push('selected');
      if (selectedYear === TODAY.getFullYear() && selectedMonth === TODAY.getMonth() && day === TODAY.getDate()) classes.push('today');

      html += `
        <button type="button" class="${classes.join(' ')}" data-day="${day}">
          <span class="cal-day-num">${day}</span>
          ${daySpend > 0 ? `<span class="cal-day-spend">-${formatCompact(daySpend)}</span>` : '<span></span>'}
        </button>
      `;
    }

    grid.innerHTML = html;
    grid.querySelectorAll('.cal-cell[data-day]').forEach((cell) => {
      cell.addEventListener('click', () => {
        const day = Number(cell.dataset.day);
        selectedCalDay = selectedCalDay === day ? null : day;
        renderSummary();
      });
    });

    const detailBox = document.getElementById('dayDetailBox');
    const detailList = document.getElementById('dayDetailList');
    if (selectedCalDay) {
      const dayTxs = monthEntries.filter((e) => new Date(e.timestamp).getDate() === selectedCalDay);
      detailBox.style.display = 'block';
      document.getElementById('dayDetailTitle').textContent = `NGÀY ${selectedCalDay}/${selectedMonth + 1}/${selectedYear} (${dayTxs.length} GD)`;
      detailList.innerHTML = dayTxs.length === 0
        ? `<div class="nb-card" style="text-align:center;color:var(--muted);font-size:12.5px;">Không có giao dịch trong ngày này.</div>`
        : dayTxs.map((e, index) => `
          <div class="tx-item" style="--i:${Math.min(index, 8)}">
            <div class="bank-badge" style="background:${bankColor(e.bank)}">${esc(bankCode(e.bank))}</div>
            <div class="tx-info">
              <div class="tx-top">
                <span class="tx-bank-name">${esc(e.bank)}</span>
                <span class="tx-cat-tag">${esc(e.cat || 'Khác')}</span>
              </div>
              <div class="tx-note">${esc(e.note || 'Giao dịch')}</div>
            </div>
            <div class="tx-right">
              <div class="tx-amount ${e.isIncome ? 'in' : 'out'}">${e.isIncome ? '+' : '-'} ${formatVnd(e.amount)} đ</div>
            </div>
          </div>
        `).join('');
    } else {
      detailBox.style.display = 'none';
    }
  }

  function renderAll() {
    renderHeader();
    renderTabs();
    renderLedger();
    renderActivity();
    renderSummary();
  }

  // ==================== RESET DATA ====================
  const RESET_SCOPES = ['all', 'day', 'week', 'month', 'year'];
  let resetScope = 'all';

  function formatDateVN(date) {
    return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
  }

  // Same date windows the Summary tab uses (day = selected calendar day, week = last 7 days).
  function resetPlan(scope) {
    if (scope === 'all') {
      const count = state.entries.length;
      return {
        matches: state.entries.slice(),
        count,
        detail: count
          ? `Xóa toàn bộ ${count} giao dịch, đưa số dư ban đầu về 0 đ (số dư khả dụng 0 đ) và xóa mục tiêu.`
          : 'Không còn giao dịch nào. Số dư ban đầu sẽ về 0 đ (số dư khả dụng 0 đ) và mục tiêu bị xóa.',
        button: 'Xóa tất cả',
        disabled: false,
      };
    }
    let matches;
    let rangeText;
    if (scope === 'day') {
      const day = selectedCalDay !== null
        ? new Date(selectedYear, selectedMonth, selectedCalDay)
        : TODAY;
      matches = state.entries.filter((e) => {
        const d = new Date(e.timestamp);
        return d.getFullYear() === day.getFullYear() && d.getMonth() === day.getMonth() && d.getDate() === day.getDate();
      });
      rangeText = `ngày ${formatDateVN(day)}`;
    } else if (scope === 'week') {
      const from = TODAY.getTime() - 7 * 86400_000;
      matches = state.entries.filter((e) => e.timestamp >= from);
      rangeText = `trong 7 ngày qua (từ ${formatDateVN(new Date(from))})`;
    } else if (scope === 'month') {
      matches = state.entries.filter((e) => {
        const d = new Date(e.timestamp);
        return d.getFullYear() === selectedYear && d.getMonth() === selectedMonth;
      });
      rangeText = `trong tháng ${selectedMonth + 1}/${selectedYear}`;
    } else {
      matches = state.entries.filter((e) => new Date(e.timestamp).getFullYear() === selectedYear);
      rangeText = `trong năm ${selectedYear}`;
    }
    const count = matches.length;
    return {
      matches,
      count,
      detail: count
        ? `Xóa ${count} giao dịch ${rangeText}. Số dư ban đầu và mục tiêu giữ nguyên.`
        : `Không có giao dịch nào ${rangeText}.`,
      button: count ? `Xóa ${count} giao dịch` : 'Không có giao dịch',
      disabled: count === 0,
    };
  }

  function renderResetModal() {
    RESET_SCOPES.forEach((scope) => {
      const btn = document.querySelector(`#resetScopes [data-reset-scope="${scope}"]`);
      const selected = scope === resetScope;
      btn.classList.toggle('selected', selected);
      btn.setAttribute('aria-pressed', String(selected));
      btn.querySelector('.reset-scope-count').textContent = String(resetPlan(scope).count);
    });
    const plan = resetPlan(resetScope);
    document.getElementById('resetSummary').textContent = plan.detail;
    const confirmBtn = document.getElementById('resetConfirmBtn');
    confirmBtn.textContent = plan.button;
    confirmBtn.disabled = plan.disabled;
  }

  function openResetModal() {
    resetScope = 'all';
    renderResetModal();
    openModal('resetModal');
    document.querySelector('#resetScopes .selected')?.focus({ preventScroll: true });
  }

  function applyReset() {
    const plan = resetPlan(resetScope);
    if (plan.disabled) return;
    const scope = resetScope;
    closeModal('resetModal');
    if (scope === 'all') {
      state.entries = [];
      state.notifications = [];
      state.initialBalance = 0;
      state.goal = { target: 0, reached: false };
      state.savings = { ...state.savings, amount: 0, history: [] };
      highlightTxId = null;
      ledgerFilter = 'all';
      selectedYear = TODAY.getFullYear();
      selectedMonth = TODAY.getMonth();
      document.querySelectorAll('#ledgerFilters .filter-pill').forEach((p) => {
        p.classList.toggle('active', p.dataset.filter === 'all');
      });
      document.getElementById('actSearchInput').value = '';
      document.getElementById('actTypeFilter').value = 'all';
      document.getElementById('actCatFilter').value = 'all';
      document.getElementById('actBankFilter').value = 'all';
      document.getElementById('goalInput').value = '';
      document.getElementById('goalHint').textContent = 'Tiến độ được tính từ số dư khả dụng trong ví.';
    } else {
      const ids = new Set(plan.matches.map((e) => e.id));
      state.entries = state.entries.filter((e) => !ids.has(e.id));
    }
    selectedCalDay = null;
    saveState();
    renderAll();
    showToast(scope === 'all'
      ? (plan.count ? `Đã đặt lại tất cả · xóa ${plan.count} giao dịch` : 'Đã đặt lại tất cả')
      : `Đã xóa ${plan.count} giao dịch`);
  }

  // ==================== MODALS & DETAILS ====================
  function openModal(id) {
    const el = document.getElementById(id);
    clearTimeout(el._closeTimer);
    el.classList.remove('closing');
    el.style.display = 'flex';
  }
  function closeModal(id) {
    const el = document.getElementById(id);
    if (!el || el.style.display === 'none' || el.classList.contains('closing')) return;
    if (id === 'cameraModal') stopCamera();
    if (id === 'resetModal') document.getElementById('openResetModalBtn')?.focus({ preventScroll: true });
    if (reduceMotion.matches) {
      el.classList.remove('closing');
      el.style.display = 'none';
      return;
    }
    el.classList.add('closing');
    clearTimeout(el._closeTimer);
    el._closeTimer = setTimeout(() => {
      el.style.display = 'none';
      el.classList.remove('closing');
    }, 180);
  }

  function receiptHero(tx) {
    return `<div class="receipt-ticket">
      <div class="receipt-category-icon">${categoryIcon(tx.cat)}</div>
      <span class="receipt-title">HÓA ĐƠN</span>
      <div class="receipt-amount ${tx.isIncome ? 'in' : 'out'}">${tx.isIncome ? '+' : '-'} ${formatVnd(tx.amount)} đ</div>
      <div class="receipt-divider" aria-hidden="true"></div>
      <div class="receipt-pills">
        <span class="receipt-category">${esc(tx.cat || 'Khác')}</span>
        <span class="receipt-status">✓ Đã ghi</span>
      </div>
      <div class="receipt-barcode" aria-hidden="true"></div>
    </div>`;
  }

  function openActivityItemDetail(txId) {
    const tx = state.entries.find((x) => x.id === txId);
    if (!tx) return;
    const notif = tx.notifId ? state.notifications.find((n) => n.id === tx.notifId) : null;
    const rawSource = notif ? `${notif.title || ''}\n${notif.body || ''}`.trim() : (tx.raw || tx.title || tx.note || '');
    const accMatch = rawSource.match(/(?:tài khoản|tk(?:\s+vcb)?)\s*:?\s*([0-9*]+)/i);
    const balMatch = rawSource.match(/(?:số dư(?:\s+sau\s+gd)?|sd)\s*:?\s*([\d.,]+\s*(?:vnd|vnđ|đ))/i);

    const bankName = (notif && notif.bank) || tx.bank || '—';
    const timeText = formatFullDateTime((notif && notif.timestamp) || tx.timestamp);
    const accountText = (notif && notif.account) || tx.account || (accMatch ? accMatch[1] : '—');
    const balanceAfterText = (notif && notif.balanceAfter) || tx.balanceAfter || (balMatch ? balMatch[1] : '—');

    const bodyEl = document.getElementById('notifDetailBody');
    bodyEl.innerHTML = `
      ${receiptHero(tx)}
      ${tx.receiptImg ? `<img src="${tx.receiptImg}" alt="Hóa đơn" style="width:100%;max-height:200px;object-fit:cover;border:2px solid var(--ink);border-radius:14px;" />` : ''}
      <div class="notif-meta-grid">
        <div class="notif-meta-card">
          <span class="mono-label">NGÂN HÀNG</span>
          <strong>${esc(bankName)}</strong>
        </div>
        <div class="notif-meta-card">
          <span class="mono-label">THỜI GIAN</span>
          <strong>${esc(timeText)}</strong>
        </div>
        <div class="notif-meta-card">
          <span class="mono-label">TÀI KHOẢN</span>
          <strong>${esc(accountText)}</strong>
        </div>
        <div class="notif-meta-card">
          <span class="mono-label">SỐ DƯ SAU GD</span>
          <strong>${esc(balanceAfterText)}</strong>
        </div>
      </div>
      <div>
        <span class="mono-label">NỘI DUNG THÔNG BÁO</span>
        <div class="notif-raw-box" style="margin-top:6px;">${notif
          ? `<strong>${esc(notif.title)}</strong>\n${esc(notif.body)}`
          : esc(rawSource || 'Không có nội dung thông báo')}</div>
      </div>
    `;
    openModal('notifDetailModal');
  }

  function openTxEditModal(id) {
    const tx = state.entries.find((x) => x.id === id);
    if (!tx) return;
    const body = document.getElementById('txEditBody');
    body.innerHTML = `
      <div class="nb-form">
        ${receiptHero(tx)}
        <div class="notif-meta-grid">
          <div class="notif-meta-card">
            <span class="mono-label">NGUỒN TIỀN</span>
            <strong>${esc(tx.bank)}</strong>
          </div>
          <div class="notif-meta-card">
            <span class="mono-label">SỐ TIỀN</span>
            <strong style="color:${tx.isIncome ? 'var(--green)' : 'var(--red)'}">${tx.isIncome ? '+' : '-'} ${formatVnd(tx.amount)} đ</strong>
          </div>
        </div>
        ${(tx.raw || tx.title) ? `<div>
          <span class="mono-label">NỘI DUNG THÔNG BÁO GỐC</span>
          <div class="notif-raw-box" style="margin-top:6px;">${esc(tx.raw || tx.title)}</div>
        </div>` : ''}
        ${tx.receiptImg ? `<img src="${tx.receiptImg}" alt="Hóa đơn" style="width:100%;max-height:160px;object-fit:cover;border:2px solid var(--ink);border-radius:12px;" />` : ''}
        <div class="field-group">
          <label>Đổi phân loại</label>
          <div class="cat-chips">
            ${CATS.map((c) => `<button type="button" class="cat-chip ${tx.cat === c ? 'active' : ''}" data-edit-cat="${c}">${c}</button>`).join('')}
          </div>
        </div>
        <button type="button" class="nb-outline-btn" id="deleteTxBtn" style="color:var(--red);border-color:var(--red);padding:10px;">Xóa giao dịch này</button>
      </div>
    `;
    body.querySelectorAll('[data-edit-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        tx.cat = btn.dataset.editCat;
        saveState();
        renderAll();
        closeModal('txEditModal');
        showToast(`Đã đổi nhóm: ${tx.cat}`);
      });
    });
    document.getElementById('deleteTxBtn').addEventListener('click', () => {
      state.entries = state.entries.filter((x) => x.id !== id);
      saveState();
      renderAll();
      closeModal('txEditModal');
      showToast('Đã xóa giao dịch');
    });
    openModal('txEditModal');
  }

  // ==================== CAMERA FLOW ====================
  async function startCamera() {
    document.getElementById('cameraStep1').style.display = 'block';
    document.getElementById('cameraAmountForm').style.display = 'none';
    document.getElementById('cameraStepLabel').textContent = 'BƯỚC 1/2: CHỤP ẢNH HÓA ĐƠN';

    const video = document.getElementById('cameraVideo');
    const fallback = document.getElementById('cameraFallback');
    video.style.display = 'block';
    fallback.style.display = 'none';

    if (window.Android) {
      video.style.display = 'none';
      fallback.style.display = 'flex';
      fallback.querySelector('p').textContent = 'Chụp hóa đơn hoặc chọn ảnh có sẵn.';
      document.querySelector('.camera-actions').style.display = 'none';
      const sample = document.getElementById('useSampleReceiptBtn');
      sample.textContent = 'Chọn ảnh có sẵn';
      sample.onclick = () => {
        const input = document.getElementById('cameraFileInput');
        input.removeAttribute('capture');
        input.click();
        input.setAttribute('capture', 'environment');
      };
      fallback.querySelector('.upload-label').firstChild.textContent = 'Chụp ảnh';
      return;
    }

    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        video.srcObject = cameraStream;
        return;
      } catch {
        // Fallback
      }
    }
    video.style.display = 'none';
    fallback.style.display = 'flex';
  }

  function stopCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      cameraStream = null;
    }
  }

  function goToCameraAmountStep(dataUrl) {
    capturedDataUrl = dataUrl;
    stopCamera();
    document.getElementById('capturedPreviewImg').src = dataUrl;
    document.getElementById('cameraStep1').style.display = 'none';
    document.getElementById('cameraAmountForm').style.display = 'flex';
    document.getElementById('cameraStepLabel').textContent = 'BƯỚC 2/2: NHẬP SỐ TIỀN';
    document.getElementById('cameraAmountInput').value = '';
    document.getElementById('cameraAmountInput').focus();
  }

  function generateSampleReceiptDataUrl() {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#FCF9F2';
    ctx.fillRect(0, 0, 480, 360);
    ctx.strokeStyle = '#231F1D';
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, 444, 324);
    ctx.fillStyle = '#231F1D';
    ctx.font = 'bold 24px monospace';
    ctx.fillText('HOA DON THANH TOAN', 95, 75);
    ctx.font = '18px monospace';
    ctx.fillText('Highlands Coffee - 28/12/2026', 65, 130);
    ctx.fillText('1x Bac Xiu Da .......... 39.000 d', 65, 180);
    ctx.fillText('1x Banh Mi Que ......... 19.000 d', 65, 215);
    ctx.fillStyle = '#DF5032';
    ctx.font = 'bold 26px monospace';
    ctx.fillText('TONG CONG: 58.000 VND', 75, 280);
    return canvas.toDataURL('image/png');
  }

  // ==================== EVENTS ====================
  function bindEvents() {
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      const open = Array.from(document.querySelectorAll('.modal-backdrop'))
        .filter((el) => el.style.display === 'flex' && !el.classList.contains('closing')).pop();
      if (open) closeModal(open.id);
    });
    document.querySelectorAll('[data-go-tab]').forEach(button => {
      button.addEventListener('click', () => {
        state.activeTab = button.dataset.goTab;
        saveState();
        renderTabs();
      });
    });
    const usageBarsEl = document.getElementById('usageBars');
    let dragStartX = 0;
    let dragStartScroll = 0;
    let didDrag = false;
    usageBarsEl.addEventListener('pointerdown', (event) => {
      if (usageMode === 'week' || event.pointerType === 'touch') return;
      dragStartX = event.clientX;
      dragStartScroll = usageBarsEl.scrollLeft;
      didDrag = false;
      usageBarsEl.dataset.dragging = '1';
    });
    window.addEventListener('pointermove', (event) => {
      if (!usageBarsEl.dataset.dragging) return;
      const dx = event.clientX - dragStartX;
      if (Math.abs(dx) > 5) didDrag = true;
      usageBarsEl.scrollLeft = dragStartScroll - dx;
    });
    window.addEventListener('pointerup', () => {
      if (!usageBarsEl.dataset.dragging) return;
      delete usageBarsEl.dataset.dragging;
      if (didDrag) setTimeout(() => { didDrag = false; }, 0);
    });
    usageBarsEl.addEventListener('click', (event) => {
      if (didDrag) return;
      const bar = event.target.closest('button[data-usage-index]');
      if (!bar) return;
      const index = Number(bar.dataset.usageIndex);
      if (usageMode === 'week') {
        const date = new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate() - (6 - index));
        selectedYear = date.getFullYear();
        selectedMonth = date.getMonth();
        selectedCalDay = date.getDate();
      } else if (usageMode === 'month') {
        selectedYear = Number(bar.dataset.usageYear);
        selectedMonth = Number(bar.dataset.usageMonth);
        selectedCalDay = null;
      } else {
        selectedYear = Number(bar.dataset.usageYear);
        selectedCalDay = null;
      }
      renderSummary();
      const pressed = usageBarsEl.querySelector('[aria-pressed="true"]');
      if (pressed && !reduceMotion.matches) {
        pressed.querySelector('i')?.animate(
          [{ transform: 'scale(.85)' }, { transform: 'scale(1.08)', offset: .55 }, { transform: 'scale(1)' }],
          { duration: 280, easing: 'ease-out' });
      }
      pressed?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
      pressed?.focus({ preventScroll: true });
    });
    document.getElementById('usageModes').addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-usage-mode]');
      if (!btn) return;
      usageMode = btn.dataset.usageMode;
      renderSummary();
    });
    const goalInput = document.getElementById('goalInput');
    goalInput.addEventListener('input', () => {
      const value = parseDigits(goalInput.value);
      goalInput.value = value ? formatVnd(value) : '';
    });
    document.getElementById('goalForm').addEventListener('submit', event => {
      event.preventDefault();
      const target = parseDigits(goalInput.value);
      const hint = document.getElementById('goalHint');
      if (!Number.isSafeInteger(target) || target <= 0) {
        hint.textContent = 'Vui lòng nhập số tiền mục tiêu hợp lệ.';
        return;
      }
      if (target !== state.goal.target) {
        state.goal = { target, reached: false };
        saveState();
      }
      hint.textContent = 'Đã lưu mục tiêu. Tiến độ dựa trên số dư khả dụng.';
      goalInput.blur();
      renderLedger();
    });
    document.getElementById('headerSearchBtn').addEventListener('click', () => {
      state.activeTab = 'activity';
      saveState();
      renderTabs();
      document.getElementById('actSearchInput').focus();
    });
    document.querySelectorAll('#bottomTaskbar .task-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.tab;
        saveState();
        renderTabs();
      });
    });

    // Thanh dưới: Home / End / ArrowLeft / ArrowRight di chuyển focus giữa các mục.
    const dockNav = document.querySelector('#bottomTaskbar nav');
    dockNav.addEventListener('keydown', (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const items = Array.from(dockNav.querySelectorAll('button:not(:disabled)'));
      const i = items.indexOf(event.target);
      if (i < 0) return;
      const next = event.key === 'Home' ? 0
        : event.key === 'End' ? items.length - 1
        : event.key === 'ArrowRight' ? (i + 1) % items.length
        : event.key === 'ArrowLeft' ? (i + items.length - 1) % items.length
        : -1;
      if (next < 0) return;
      event.preventDefault();
      items[next].focus();
    });

    // Reset data modal
    document.getElementById('openResetModalBtn').addEventListener('click', openResetModal);
    document.getElementById('resetScopes').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-reset-scope]');
      if (!btn) return;
      resetScope = btn.dataset.resetScope;
      renderResetModal();
    });
    document.getElementById('resetConfirmBtn').addEventListener('click', applyReset);

    document.getElementById('plusActionBtn').addEventListener('click', () => openModal('plusChoiceModal'));

    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) closeModal(bd.id);
      });
    });

    document.getElementById('initialBalanceInput').addEventListener('input', (e) => {
      const digits = parseDigits(e.target.value);
      state.initialBalance = digits;
      e.target.value = digits ? formatVnd(digits) : '';
      saveState();
      renderLedger();
    });

    document.querySelectorAll('#ledgerFilters .filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        document.querySelectorAll('#ledgerFilters .filter-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        ledgerFilter = pill.dataset.filter;
        renderLedger();
      });
    });

    // Activity search & filters & sim drawer
    document.getElementById('resetActFilterBtn').addEventListener('click', () => {
      document.getElementById('actSearchInput').value = '';
      document.getElementById('actTypeFilter').value = 'all';
      document.getElementById('actCatFilter').value = 'all';
      document.getElementById('actBankFilter').value = 'all';
      renderActivity();
      showToast('Đã đặt lại bộ lọc');
    });

    ['actSearchInput', 'actTypeFilter', 'actCatFilter', 'actBankFilter'].forEach((id) => {
      const evt = id === 'actSearchInput' ? 'input' : 'change';
      document.getElementById(id).addEventListener(evt, renderActivity);
    });

    // + Choice -> Manual / Camera
    document.getElementById('openManualBtn').addEventListener('click', () => {
      closeModal('plusChoiceModal');
      document.getElementById('manualForm').reset();
      openModal('manualModal');
      document.getElementById('manualAmountInput').focus();
    });

    document.getElementById('openCameraBtn').addEventListener('click', () => {
      closeModal('plusChoiceModal');
      openModal('cameraModal');
      startCamera();
    });

    document.querySelectorAll('[data-tx-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        manualType = btn.dataset.txType;
        document.querySelectorAll('[data-tx-type]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    document.querySelectorAll('.quick-chip[data-bank]').forEach((chip) => {
      chip.addEventListener('click', () => {
        document.getElementById('manualBankInput').value = chip.dataset.bank;
      });
    });

    document.querySelectorAll('#manualCatChips .cat-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        manualCat = chip.dataset.cat;
        document.querySelectorAll('#manualCatChips .cat-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
      });
    });

    document.getElementById('manualAmountInput').addEventListener('input', (e) => {
      const d = parseDigits(e.target.value);
      e.target.value = d ? formatVnd(d) : '';
    });

    document.getElementById('manualForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const amount = parseDigits(document.getElementById('manualAmountInput').value);
      if (amount <= 0) return showToast('Vui lòng nhập số tiền hợp lệ');
      const bankRaw = document.getElementById('manualBankInput').value.trim();
      const bank = bankRaw ? bankRaw.toUpperCase() : 'TIỀN MẶT';
      const note = document.getElementById('manualNoteInput').value.trim() || `${manualType === 'in' ? 'Thu' : 'Chi'} ${manualCat}`;

      const newId = `tx-${Date.now()}`;
      state.entries.unshift({
        id: newId,
        bank,
        isIncome: manualType === 'in',
        amount,
        cat: manualCat,
        note,
        timestamp: Date.now(),
        source: 'manual',
      });
      if (state.activeTab === 'ledger') highlightTxId = newId;
      saveState();
      closeModal('manualModal');
      renderAll();
      showToast(`Đã lưu (${bank})`);
    });

    // Camera
    document.getElementById('takePhotoBtn').addEventListener('click', () => {
      const video = document.getElementById('cameraVideo');
      if (cameraStream && video.videoWidth > 0) {
        const canvas = document.getElementById('cameraCanvas');
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext('2d').drawImage(video, 0, 0);
        goToCameraAmountStep(canvas.toDataURL('image/jpeg', 0.85));
      } else {
        goToCameraAmountStep(generateSampleReceiptDataUrl());
      }
    });

    document.getElementById('cameraFileInput').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, 900 / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          goToCameraAmountStep(canvas.toDataURL('image/jpeg', 0.7));
          e.target.value = '';
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });

    document.getElementById('useSampleReceiptBtn').addEventListener('click', () => {
      if (!window.Android) goToCameraAmountStep(generateSampleReceiptDataUrl());
    });

    document.getElementById('retakePhotoBtn').addEventListener('click', () => startCamera());

    document.querySelectorAll('[data-cam-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        cameraType = btn.dataset.camType;
        document.querySelectorAll('[data-cam-type]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    document.querySelectorAll('#cameraCatChips .cat-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        cameraCat = chip.dataset.cat;
        document.querySelectorAll('#cameraCatChips .cat-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
      });
    });

    document.getElementById('cameraAmountInput').addEventListener('input', (e) => {
      const d = parseDigits(e.target.value);
      e.target.value = d ? formatVnd(d) : '';
    });

    document.getElementById('cameraAmountForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const amount = parseDigits(document.getElementById('cameraAmountInput').value);
      if (amount <= 0) return showToast('Vui lòng nhập số tiền');
      const bankRaw = document.getElementById('cameraBankInput').value.trim();
      const bank = bankRaw ? bankRaw.toUpperCase() : 'TIỀN MẶT';

      const newId = `tx-${Date.now()}`;
      state.entries.unshift({
        id: newId,
        bank,
        isIncome: cameraType === 'in',
        amount,
        cat: cameraCat,
        note: 'Chụp ảnh hóa đơn',
        timestamp: Date.now(),
        source: 'camera',
        receiptImg: capturedDataUrl,
      });
      if (state.activeTab === 'ledger') highlightTxId = newId;
      saveState();
      closeModal('cameraModal');
      renderAll();
      showToast('Đã lưu hóa đơn');
    });

    // Summary Month Switcher
    document.getElementById('monthSelect').addEventListener('change', (e) => {
      selectedMonth = Number(e.target.value);
      selectedCalDay = null;
      renderSummary();
    });

    document.getElementById('prevMonthBtn').addEventListener('click', () => {
      selectedMonth -= 1;
      if (selectedMonth < 0) { selectedMonth = 11; selectedYear -= 1; }
      selectedCalDay = null;
      renderSummary();
    });

    document.getElementById('nextMonthBtn').addEventListener('click', () => {
      selectedMonth += 1;
      if (selectedMonth > 11) { selectedMonth = 0; selectedYear += 1; }
      selectedCalDay = null;
      renderSummary();
    });

    document.getElementById('closeDayDetailBtn').addEventListener('click', () => {
      selectedCalDay = null;
      renderSummary();
    });
  }

  // Nut Back cua Android: dong hop thoai dang mo -> ve tab Trang chu -> thoat app.
  function handleNativeBack() {
    const open = Array.from(document.querySelectorAll('.modal-backdrop'))
      .filter((el) => el.style.display === 'flex' && !el.classList.contains('closing')).pop();
    if (open) {
      closeModal(open.id);
      return true;
    }
    if (state.activeTab !== 'ledger') {
      state.activeTab = 'ledger';
      saveState();
      renderTabs();
      return true;
    }
    if (window.Android) window.Android.exit();
    return false;
  }

  if (window.Android) {
    pullNative();
    window.nativeSync = () => {
      pullNative();
      storeLocal();
      renderLedger();
      renderActivity();
      renderSummary();
    };
    window.nativeBack = handleNativeBack;
  }
  bindEvents();
  renderAll();
})();
