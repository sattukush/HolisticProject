(() => {
  const PALETTE = [
    "#38bdf8",
    "#818cf8",
    "#34d399",
    "#fbbf24",
    "#fb7185",
    "#a78bfa",
    "#2dd4bf",
    "#f97316",
    "#94a3b8",
  ];

  const state = {
    dashboard: null,
    transactions: [],
    selectedMonth: "",
    cancelledSubs: new Set(),
  };

  const els = {
    monthSelector: document.getElementById("monthSelector"),
    exportCsvLink: document.getElementById("exportCsvLink"),
    pageTitle: document.getElementById("pageTitle"),
    themeToggleBtn: document.getElementById("themeToggleBtn"),
    resetSampleBtn: document.getElementById("resetSampleBtn"),
    kpiIncome: document.getElementById("kpiIncome"),
    kpiExpense: document.getElementById("kpiExpense"),
    kpiNet: document.getElementById("kpiNet"),
    kpiSavingsRate: document.getElementById("kpiSavingsRate"),
    kpiTxCount: document.getElementById("kpiTxCount"),
    kpiSubBurn: document.getElementById("kpiSubBurn"),
    kpiAnnualSub: document.getElementById("kpiAnnualSub"),
    activeMonthBadge: document.getElementById("activeMonthBadge"),
    trendChart: document.getElementById("trendChart"),
    donutChart: document.getElementById("donutChart"),
    categoryLegend: document.getElementById("categoryLegend"),
    budgetOverviewList: document.getElementById("budgetOverviewList"),
    alertsList: document.getElementById("alertsList"),
    txSearchInput: document.getElementById("txSearchInput"),
    txCategoryFilter: document.getElementById("txCategoryFilter"),
    txTypeFilter: document.getElementById("txTypeFilter"),
    txAllMonthsToggle: document.getElementById("txAllMonthsToggle"),
    txTableBody: document.getElementById("txTableBody"),
    subscriptionsBody: document.getElementById("subscriptionsBody"),
    subCountBadge: document.getElementById("subCountBadge"),
    diningTrimSlider: document.getElementById("diningTrimSlider"),
    diningTrimLabel: document.getElementById("diningTrimLabel"),
    shoppingTrimSlider: document.getElementById("shoppingTrimSlider"),
    shoppingTrimLabel: document.getElementById("shoppingTrimLabel"),
    simMonthlySavings: document.getElementById("simMonthlySavings"),
    simAnnualSavings: document.getElementById("simAnnualSavings"),
    simFiveYearSavings: document.getElementById("simFiveYearSavings"),
    simNewRate: document.getElementById("simNewRate"),
    budgetForm: document.getElementById("budgetForm"),
    budgetCategoryInput: document.getElementById("budgetCategoryInput"),
    budgetLimitInput: document.getElementById("budgetLimitInput"),
    budgetManageList: document.getElementById("budgetManageList"),
    ruleForm: document.getElementById("ruleForm"),
    ruleKeywordInput: document.getElementById("ruleKeywordInput"),
    ruleCategoryInput: document.getElementById("ruleCategoryInput"),
    rulesList: document.getElementById("rulesList"),
    txModal: document.getElementById("txModal"),
    txModalTitle: document.getElementById("txModalTitle"),
    txForm: document.getElementById("txForm"),
    txEditId: document.getElementById("txEditId"),
    txDateInput: document.getElementById("txDateInput"),
    txDescInput: document.getElementById("txDescInput"),
    txTypeInput: document.getElementById("txTypeInput"),
    txAmountInput: document.getElementById("txAmountInput"),
    txCategoryInput: document.getElementById("txCategoryInput"),
    txNotesInput: document.getElementById("txNotesInput"),
    csvModal: document.getElementById("csvModal"),
    csvForm: document.getElementById("csvForm"),
    csvFileInput: document.getElementById("csvFileInput"),
    csvTextInput: document.getElementById("csvTextInput"),
    toast: document.getElementById("toast"),
  };

  function fmtCurrency(value) {
    const num = Number(value || 0);
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(num);
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  let toastTimer = null;
  function showToast(msg, isError = false) {
    els.toast.textContent = msg;
    els.toast.className = `toast${isError ? " error" : ""}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toast.classList.add("hidden");
    }, 3400);
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  function initTheme() {
    const saved = localStorage.getItem("spendlens_theme") || "dark";
    document.documentElement.setAttribute("data-theme", saved);
    els.themeToggleBtn.textContent =
      saved === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";
  }

  els.themeToggleBtn.addEventListener("click", () => {
    const curr = document.documentElement.getAttribute("data-theme") || "dark";
    const next = curr === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("spendlens_theme", next);
    els.themeToggleBtn.textContent =
      next === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";
  });

  // Tab navigation
  const TAB_TITLES = {
    overview: "Cashflow Overview",
    transactions: "Transaction Ledger",
    subscriptions: "Subscriptions & Savings Simulator",
    budgets: "Budgets & Auto-Categorization Rules",
  };

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab;
      document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
      document.getElementById(`tab-${tab}`).classList.add("active");
      els.pageTitle.textContent = TAB_TITLES[tab] || "SpendLens";
    });
  });

  function renderTrendChart(series) {
    if (!series || series.length === 0) {
      els.trendChart.innerHTML = `<p class="muted">No cashflow data available.</p>`;
      return;
    }
    const width = 580;
    const height = 240;
    const pad = { top: 20, right: 20, bottom: 34, left: 54 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const maxVal = Math.max(
      100,
      ...series.flatMap((d) => [d.income, d.expense])
    );

    const groupW = plotW / series.length;
    const barW = Math.min(26, groupW * 0.28);

    const gridLines = [0, 0.25, 0.5, 0.75, 1]
      .map((frac) => {
        const y = pad.top + plotH * (1 - frac);
        const val = Math.round(maxVal * frac);
        return `
          <line x1="${pad.left}" y1="${y}" x2="${width - pad.right}" y2="${y}" stroke="rgba(143,163,196,0.16)" />
          <text x="${pad.left - 8}" y="${y + 4}" text-anchor="end" fill="#8fa3c4" font-size="11">$${val >= 1000 ? (val / 1000).toFixed(1) + "k" : val}</text>
        `;
      })
      .join("");

    const bars = series
      .map((d, idx) => {
        const cx = pad.left + idx * groupW + groupW / 2;
        const incH = (d.income / maxVal) * plotH;
        const expH = (d.expense / maxVal) * plotH;
        const incY = pad.top + plotH - incH;
        const expY = pad.top + plotH - expH;
        return `
          <g>
            <title>${d.month}: Income ${fmtCurrency(d.income)} | Expense ${fmtCurrency(d.expense)} | Net ${fmtCurrency(d.net)}</title>
            <rect x="${cx - barW - 3}" y="${incY}" width="${barW}" height="${incH}" rx="4" fill="#34d399" />
            <rect x="${cx + 3}" y="${expY}" width="${barW}" height="${expH}" rx="4" fill="#fb7185" />
            <text x="${cx}" y="${height - 10}" text-anchor="middle" fill="#8fa3c4" font-size="11">${d.month}</text>
          </g>
        `;
      })
      .join("");

    els.trendChart.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="240" aria-label="Monthly Cashflow Chart">
        ${gridLines}
        ${bars}
        <g transform="translate(${pad.left}, 8)">
          <rect width="10" height="10" rx="2" fill="#34d399" />
          <text x="15" y="9" fill="#8fa3c4" font-size="11">Income</text>
          <rect x="74" width="10" height="10" rx="2" fill="#fb7185" />
          <text x="89" y="9" fill="#8fa3c4" font-size="11">Expenses</text>
        </g>
      </svg>
    `;
  }

  function renderDonutChart(breakdown, totalExpense) {
    if (!breakdown || breakdown.length === 0 || totalExpense <= 0) {
      els.donutChart.innerHTML = `<p class="muted">No expenses</p>`;
      els.categoryLegend.innerHTML = "";
      return;
    }

    const size = 180;
    const cx = 90;
    const cy = 90;
    const r = 64;
    const circumference = 2 * Math.PI * r;
    let offset = 0;

    const segments = breakdown
      .map((item, idx) => {
        const frac = item.spent / totalExpense;
        const len = frac * circumference;
        const color = PALETTE[idx % PALETTE.length];
        const circle = `
          <circle
            cx="${cx}" cy="${cy}" r="${r}"
            fill="transparent"
            stroke="${color}"
            stroke-width="24"
            stroke-dasharray="${len} ${circumference - len}"
            stroke-dashoffset="${-offset}"
            transform="rotate(-90 ${cx} ${cy})"
          >
            <title>${item.category}: ${fmtCurrency(item.spent)} (${item.share}%)</title>
          </circle>
        `;
        offset += len;
        return circle;
      })
      .join("");

    els.donutChart.innerHTML = `
      <svg viewBox="0 0 ${size} ${size}" width="180" height="180">
        ${segments}
        <text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="currentColor" font-size="13" font-weight="700">
          ${fmtCurrency(totalExpense)}
        </text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="#8fa3c4" font-size="10">
          Total Spend
        </text>
      </svg>
    `;

    els.categoryLegend.innerHTML = breakdown
      .slice(0, 7)
      .map(
        (item, idx) => `
        <div class="legend-row">
          <span class="legend-left">
            <span class="swatch" style="background:${PALETTE[idx % PALETTE.length]}"></span>
            <span>${escapeHtml(item.category)}</span>
          </span>
          <strong>${fmtCurrency(item.spent)} (${item.share}%)</strong>
        </div>
      `
      )
      .join("");
  }

  function renderBudgetList(budgets, targetEl, editable = false) {
    if (!budgets || budgets.length === 0) {
      targetEl.innerHTML = `<p class="muted">No category budgets configured yet.</p>`;
      return;
    }
    targetEl.innerHTML = budgets
      .map((b) => {
        const cappedPct = Math.min(100, b.utilization_pct);
        const cls = b.status === "exceeded" ? "exceeded" : b.status === "warning" ? "warning" : "";
        return `
          <div class="budget-row">
            <div class="budget-row-top">
              <strong>${escapeHtml(b.category)}</strong>
              <span>${fmtCurrency(b.spent)} / ${fmtCurrency(b.monthly_limit)} (${b.utilization_pct}%)</span>
            </div>
            <div class="progress-track">
              <div class="progress-fill ${cls}" style="width:${cappedPct}%"></div>
            </div>
            <div class="budget-row-top" style="margin-top:6px;margin-bottom:0;color:var(--muted);font-size:0.78rem;">
              <span>Projected month-end: ${fmtCurrency(b.projected_month_end)}</span>
              <span>${b.remaining >= 0 ? fmtCurrency(b.remaining) + " left" : fmtCurrency(Math.abs(b.remaining)) + " over"}</span>
            </div>
            ${
              editable
                ? `<div style="margin-top:8px;text-align:right;">
                    <button class="btn btn-ghost btn-sm" data-prefill-budget="${escapeHtml(b.category)}" data-prefill-limit="${b.monthly_limit}">Edit Limit</button>
                   </div>`
                : ""
            }
          </div>
        `;
      })
      .join("");

    if (editable) {
      targetEl.querySelectorAll("[data-prefill-budget]").forEach((btn) => {
        btn.addEventListener("click", () => {
          els.budgetCategoryInput.value = btn.dataset.prefillBudget;
          els.budgetLimitInput.value = btn.dataset.prefillLimit;
          els.budgetLimitInput.focus();
        });
      });
    }
  }

  function renderAlerts(alerts, anomalies) {
    const cards = [];
    (alerts || []).forEach((a) => {
      cards.push(`
        <div class="alert-card ${a.severity}">
          <div class="alert-title">${escapeHtml(a.title)}</div>
          <div class="alert-detail">${escapeHtml(a.detail)}</div>
        </div>
      `);
    });
    (anomalies || []).forEach((anom) => {
      cards.push(`
        <div class="alert-card warning">
          <div class="alert-title">Unusual Spend Spike: ${escapeHtml(anom.description)}</div>
          <div class="alert-detail">${anom.tx_date} • ${fmtCurrency(anom.amount)} in ${escapeHtml(anom.category)} (typical median ${fmtCurrency(anom.baseline_median)}).</div>
        </div>
      `);
    });
    if (cards.length === 0) {
      cards.push(`
        <div class="alert-card">
          <div class="alert-title">All Guardrails Healthy</div>
          <div class="alert-detail">No budget overruns or anomalous spend spikes detected for this month.</div>
        </div>
      `);
    }
    els.alertsList.innerHTML = cards.join("");
  }

  function renderSubscriptions() {
    const subs = state.dashboard?.subscriptions || [];
    els.subCountBadge.textContent = `${subs.length} detected`;
    if (subs.length === 0) {
      els.subscriptionsBody.innerHTML = `<tr><td colspan="7" class="muted">Need at least 2 historical cycles per merchant to detect recurring subscriptions.</td></tr>`;
    } else {
      els.subscriptionsBody.innerHTML = subs
        .map((s) => {
          const checked = state.cancelledSubs.has(s.merchant) ? "checked" : "";
          return `
            <tr>
              <td><input type="checkbox" class="sub-cancel-check" data-merchant="${escapeHtml(s.merchant)}" ${checked} /></td>
              <td><strong>${escapeHtml(s.merchant)}</strong><div class="muted" style="font-size:0.76rem;">${escapeHtml(s.category)}</div></td>
              <td><span class="badge">${escapeHtml(s.cadence)}</span></td>
              <td>${escapeHtml(s.next_expected)}</td>
              <td>${s.confidence}%</td>
              <td class="num">${fmtCurrency(s.monthly_cost)}</td>
              <td class="num">${fmtCurrency(s.annual_cost)}</td>
            </tr>
          `;
        })
        .join("");

      document.querySelectorAll(".sub-cancel-check").forEach((chk) => {
        chk.addEventListener("change", () => {
          const m = chk.dataset.merchant;
          if (chk.checked) state.cancelledSubs.add(m);
          else state.cancelledSubs.delete(m);
          updateSimulator();
        });
      });
    }
    updateSimulator();
  }

  function updateSimulator() {
    const dash = state.dashboard;
    if (!dash) return;
    const subs = dash.subscriptions || [];
    const subSavings = subs
      .filter((s) => state.cancelledSubs.has(s.merchant))
      .reduce((acc, s) => acc + s.monthly_cost, 0);

    const diningPct = Number(els.diningTrimSlider.value);
    const shoppingPct = Number(els.shoppingTrimSlider.value);
    els.diningTrimLabel.textContent = `${diningPct}%`;
    els.shoppingTrimLabel.textContent = `${shoppingPct}%`;

    const breakdown = dash.category_breakdown || [];
    const diningSpend = breakdown.find((c) => c.category === "Dining & Coffee")?.spent || 0;
    const shoppingSpend = breakdown.find((c) => c.category === "Shopping")?.spent || 0;

    const monthlySaved =
      subSavings + (diningSpend * diningPct) / 100 + (shoppingSpend * shoppingPct) / 100;
    const annualSaved = monthlySaved * 12;
    // Future value of monthly annuity at 5% APY over 60 months
    const r = 0.05 / 12;
    const fiveYearFV = monthlySaved * ((Math.pow(1 + r, 60) - 1) / r);

    const income = dash.kpis.total_income || 0;
    const newNet = dash.kpis.net_cashflow + monthlySaved;
    const newRate = income > 0 ? ((newNet / income) * 100).toFixed(1) : "0.0";

    els.simMonthlySavings.textContent = fmtCurrency(monthlySaved);
    els.simAnnualSavings.textContent = fmtCurrency(annualSaved);
    els.simFiveYearSavings.textContent = fmtCurrency(fiveYearFV);
    els.simNewRate.textContent = `${newRate}%`;
  }

  function renderRules(rules) {
    if (!rules || rules.length === 0) {
      els.rulesList.innerHTML = `<p class="muted">No custom rules yet.</p>`;
      return;
    }
    els.rulesList.innerHTML = rules
      .map(
        (r) => `
        <div class="rule-row">
          <span>If description contains <code>${escapeHtml(r.keyword)}</code> &rarr; <strong>${escapeHtml(r.category)}</strong></span>
          <button class="btn btn-danger" data-del-rule="${r.id}" type="button">Delete</button>
        </div>
      `
      )
      .join("");

    els.rulesList.querySelectorAll("[data-del-rule]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await api(`/api/rules/${btn.dataset.delRule}`, { method: "DELETE" });
          showToast("Rule deleted.");
          await refreshAll();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });
  }

  function renderTransactionsTable(rows) {
    if (!rows || rows.length === 0) {
      els.txTableBody.innerHTML = `<tr><td colspan="6" class="muted">No transactions match the current filter.</td></tr>`;
      return;
    }
    els.txTableBody.innerHTML = rows
      .map(
        (tx) => `
        <tr>
          <td>${escapeHtml(tx.tx_date)}</td>
          <td>
            <strong>${escapeHtml(tx.description)}</strong>
            ${tx.notes ? `<div class="muted" style="font-size:0.76rem;">${escapeHtml(tx.notes)}</div>` : ""}
          </td>
          <td><span class="badge">${escapeHtml(tx.category)}</span></td>
          <td>${tx.tx_type === "income" ? '<span class="positive">Income</span>' : '<span class="negative">Expense</span>'}</td>
          <td class="num ${tx.tx_type === "income" ? "positive" : ""}">
            ${tx.tx_type === "income" ? "+" : "-"}${fmtCurrency(tx.amount)}
          </td>
          <td class="num">
            <button class="btn btn-secondary btn-sm" data-edit-tx="${tx.id}" type="button">Edit</button>
            <button class="btn btn-danger" data-del-tx="${tx.id}" type="button">Delete</button>
          </td>
        </tr>
      `
      )
      .join("");

    els.txTableBody.querySelectorAll("[data-edit-tx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tx = state.transactions.find((t) => String(t.id) === btn.dataset.editTx);
        if (!tx) return;
        els.txModalTitle.textContent = "Edit Transaction";
        els.txEditId.value = tx.id;
        els.txDateInput.value = tx.tx_date;
        els.txDescInput.value = tx.description;
        els.txTypeInput.value = tx.tx_type;
        els.txAmountInput.value = tx.amount;
        els.txCategoryInput.value = tx.category;
        els.txNotesInput.value = tx.notes || "";
        els.txModal.classList.remove("hidden");
      });
    });

    els.txTableBody.querySelectorAll("[data-del-tx]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          await api(`/api/transactions/${btn.dataset.delTx}`, { method: "DELETE" });
          showToast("Transaction deleted.");
          await refreshAll();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });
  }

  async function loadTransactions() {
    const params = new URLSearchParams();
    if (!els.txAllMonthsToggle.checked && state.selectedMonth) {
      params.set("month", state.selectedMonth);
    }
    if (els.txCategoryFilter.value) params.set("category", els.txCategoryFilter.value);
    if (els.txTypeFilter.value) params.set("tx_type", els.txTypeFilter.value);
    if (els.txSearchInput.value.trim()) params.set("search", els.txSearchInput.value.trim());

    const data = await api(`/api/transactions?${params.toString()}`);
    state.transactions = data.transactions;
    renderTransactionsTable(state.transactions);
  }

  async function refreshAll() {
    const query = state.selectedMonth ? `?month=${encodeURIComponent(state.selectedMonth)}` : "";
    const dash = await api(`/api/dashboard${query}`);
    state.dashboard = dash;
    state.selectedMonth = dash.active_month;

    // Populate month dropdown
    els.monthSelector.innerHTML = (dash.available_months || [dash.active_month])
      .map(
        (m) =>
          `<option value="${m}" ${m === dash.active_month ? "selected" : ""}>${m}</option>`
      )
      .join("");
    els.exportCsvLink.href = `/api/transactions/export-csv?month=${encodeURIComponent(dash.active_month)}`;

    // KPIs
    els.kpiIncome.textContent = fmtCurrency(dash.kpis.total_income);
    els.kpiExpense.textContent = fmtCurrency(dash.kpis.total_expense);
    els.kpiNet.textContent = fmtCurrency(dash.kpis.net_cashflow);
    els.kpiNet.className = `kpi-value ${dash.kpis.net_cashflow >= 0 ? "positive" : "negative"}`;
    els.kpiSavingsRate.textContent = `${dash.kpis.savings_rate}% savings rate`;
    els.kpiTxCount.textContent = `${dash.kpis.tx_count} transactions in ${dash.active_month}`;
    els.kpiSubBurn.textContent = `${fmtCurrency(dash.kpis.monthly_sub_burn)}/mo`;
    els.kpiAnnualSub.textContent = `${fmtCurrency(dash.kpis.annual_sub_burn)}/yr annualized`;
    els.activeMonthBadge.textContent = dash.active_month;

    renderTrendChart(dash.monthly_trend);
    renderDonutChart(dash.category_breakdown, dash.kpis.total_expense);
    renderBudgetList(dash.budget_health, els.budgetOverviewList, false);
    renderBudgetList(dash.budget_health, els.budgetManageList, true);
    renderAlerts(dash.alerts, dash.anomalies);
    renderSubscriptions();
    renderRules(dash.rules);

    await loadTransactions();
  }

  // Event listeners
  els.monthSelector.addEventListener("change", async () => {
    state.selectedMonth = els.monthSelector.value;
    await refreshAll();
  });

  [els.txSearchInput, els.txCategoryFilter, els.txTypeFilter, els.txAllMonthsToggle].forEach(
    (el) => {
      el.addEventListener("input", () => loadTransactions().catch((e) => showToast(e.message, true)));
      el.addEventListener("change", () => loadTransactions().catch((e) => showToast(e.message, true)));
    }
  );

  els.diningTrimSlider.addEventListener("input", updateSimulator);
  els.shoppingTrimSlider.addEventListener("input", updateSimulator);

  // Add/Edit Transaction modal
  document.getElementById("openTxModalBtn").addEventListener("click", () => {
    els.txModalTitle.textContent = "Add Transaction";
    els.txEditId.value = "";
    els.txForm.reset();
    els.txDateInput.value = new Date().toISOString().slice(0, 10);
    els.txModal.classList.remove("hidden");
  });

  ["closeTxModalBtn", "cancelTxModalBtn"].forEach((id) => {
    document.getElementById(id).addEventListener("click", () => {
      els.txModal.classList.add("hidden");
    });
  });

  els.txForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = {
      tx_date: els.txDateInput.value,
      description: els.txDescInput.value,
      tx_type: els.txTypeInput.value,
      amount: Number(els.txAmountInput.value),
      category: els.txCategoryInput.value,
      notes: els.txNotesInput.value,
    };
    const editId = els.txEditId.value;
    try {
      if (editId) {
        await api(`/api/transactions/${editId}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        showToast("Transaction updated.");
      } else {
        await api("/api/transactions", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        state.selectedMonth = payload.tx_date.slice(0, 7);
        showToast("Transaction saved & categorized.");
      }
      els.txModal.classList.add("hidden");
      await refreshAll();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // CSV Modal
  document.getElementById("openCsvModalBtn").addEventListener("click", () => {
    els.csvModal.classList.remove("hidden");
  });
  document.getElementById("closeCsvModalBtn").addEventListener("click", () => {
    els.csvModal.classList.add("hidden");
  });
  document.getElementById("fillSampleCsvBtn").addEventListener("click", () => {
    els.csvTextInput.value = [
      "date,description,amount,type",
      "2026-12-28,BLUE BOTTLE COFFEE BAR,-9.50,",
      "2026-12-28,TRADER JOE'S #114,-87.25,",
      "2026-12-29,STRIPE FREELANCE PAYOUT,640.00,",
      "2026-12-29,UBER TRIP DOWNTOWN,-24.60,",
    ].join("\n");
  });

  els.csvForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const file = els.csvFileInput.files[0];
      let result;
      if (file) {
        const formData = new FormData();
        formData.append("file", file);
        const res = await fetch("/api/transactions/import-csv", {
          method: "POST",
          body: formData,
        });
        result = await res.json();
        if (!res.ok) throw new Error(result.error || "CSV import failed");
      } else {
        result = await api("/api/transactions/import-csv", {
          method: "POST",
          body: JSON.stringify({ csv_text: els.csvTextInput.value }),
        });
      }
      els.csvModal.classList.add("hidden");
      els.csvForm.reset();
      showToast(
        `Imported ${result.imported} row(s), skipped ${result.duplicates_skipped} duplicate(s).`
      );
      await refreshAll();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // Budgets & Rules forms
  els.budgetForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/api/budgets", {
        method: "PUT",
        body: JSON.stringify({
          category: els.budgetCategoryInput.value,
          monthly_limit: Number(els.budgetLimitInput.value),
        }),
      });
      els.budgetLimitInput.value = "";
      showToast("Budget limit updated.");
      await refreshAll();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.ruleForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const res = await api("/api/rules", {
        method: "POST",
        body: JSON.stringify({
          keyword: els.ruleKeywordInput.value,
          category: els.ruleCategoryInput.value,
        }),
      });
      els.ruleKeywordInput.value = "";
      showToast(
        `Rule added. Reclassified ${res.reclassified_transactions} existing transaction(s).`
      );
      await refreshAll();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.resetSampleBtn.addEventListener("click", async () => {
    try {
      await api("/api/sample/reset", { method: "POST" });
      state.selectedMonth = "";
      state.cancelledSubs.clear();
      showToast("Sample dataset restored.");
      await refreshAll();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  initTheme();
  refreshAll().catch((err) => showToast(err.message, true));
})();
