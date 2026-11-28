"use strict";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const money = value => `৳${Number(value || 0).toLocaleString("en-BD", {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
const reference = (prefix, id) => `${prefix}-${String(id).padStart(5, "0")}`;
const purchaseDateTime = value => value ? String(value).replace("T", " ").slice(0, 19) : "—";
function movementReason(movement) {
  const reason = movement.reason || "";
  if (movement.movement_type === "purchase") return reason.replace(/^Purchase #(\d+)$/, (_, id) => `Purchase ${reference("PUR", id)}`);
  if (movement.movement_type === "sale") return reason.replace(/^Sale #(\d+)$/, (_, id) => `Sale ${reference("INV", id)}`);
  return reason;
}
const state = {user:null, page:"dashboard", products:[], customers:[], sales:[], purchases:[], employees:[], dashboardRange:{from:"", to:""}};
const modal = $("#modal");
let toastTimer;
let memoPreviewUrl = null;

function clearMemoPreview() {
  if (memoPreviewUrl) URL.revokeObjectURL(memoPreviewUrl);
  memoPreviewUrl = null;
  modal.classList.remove("memo-review-modal");
  modal.classList.remove("sale-modal");
  modal.classList.remove("customer-history-modal");
}
modal.addEventListener("close", clearMemoPreview);

function notify(message, error = false) {
  const el = $("#notice"); el.textContent = message; el.classList.toggle("error", error); el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 5500);
}
async function api(path, options = {}) {
  const headers = {...options.headers};
  if (options.json !== undefined) headers["Content-Type"] = "application/json";
  let response;
  try { response = await fetch(path, {method: options.method || "GET", credentials:"same-origin", headers, body: options.json !== undefined ? JSON.stringify(options.json) : options.body}); }
  catch { throw new Error("Connection lost. Please check your internet and try again."); }
  if (!response.ok) {
    let detail; try { detail = (await response.json()).detail; } catch { /* No JSON body. */ }
    throw new Error(typeof detail === "string" ? detail : "Please check the details and try again.");
  }
  return response.status === 204 ? null : response.json();
}
function formObject(form) { return Object.fromEntries(new FormData(form).entries()); }
function openModal(title, body, eyebrow = "OLEYN STOCK") {
  clearMemoPreview();
  $("#modal-title").textContent = title; $("#modal-eyebrow").textContent = eyebrow;
  $("#modal-body").innerHTML = body; if (!modal.open) modal.showModal();
}
function closeModal() { if (modal.open) modal.close(); }
function actions(label = "Save") { return `<div class="modal-actions"><button type="button" class="btn" data-action="close">Cancel</button><button type="submit" class="btn primary">${esc(label)}</button></div>`; }
function table(headers, rows, empty) {
  if (!rows.length) return `<div class="empty">${esc(empty)}</div>`;
  return `<div class="table-wrap"><table><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
}
function pageHeader(kicker, title, description, buttons = "") {
  $("#page-heading").innerHTML = `<div class="page-title"><div><span class="eyebrow">${esc(kicker)}</span><h1>${esc(title)}</h1><p>${esc(description)}</p></div><div class="actions">${buttons}</div></div>`;
}
function button(label, action, primary = false, extra = "") { return `<button class="btn ${primary ? "primary" : ""}" data-action="${action}" ${extra}>${esc(label)}</button>`; }
function localDateKey(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function dashboardSales(sales, range) {
  return sales.filter(sale => {
    if (!range.from && !range.to) return true;
    const date = localDateKey(sale.created_at);
    return !!date && (!range.from || date >= range.from) && (!range.to || date <= range.to);
  });
}
function dashboardCents(value) {
  const parts = String(value).split(".");
  return BigInt(parts[0]) * 100n + BigInt((parts[1] || "").padEnd(2, "0"));
}
function dashboardMoney(cents) {
  const negative = cents < 0n; const absolute = negative ? -cents : cents;
  return `৳${negative ? "-" : ""}${(absolute / 100n).toLocaleString("en-BD")}.${String(absolute % 100n).padStart(2, "0")}`;
}
function dashboardCosts(products, sales) {
  const productsById = new Map(products.map(product => [product.product_id, product]));
  const missingStock = products.filter(product => product.stock_quantity > 0 && product.purchase_cost == null).length;
  const stockCost = products.reduce((sum, product) => sum + (product.purchase_cost == null ? 0n : dashboardCents(product.purchase_cost) * BigInt(product.stock_quantity)), 0n);
  let estimatedCost = 0n; const missingSoldProducts = new Set();
  for (const sale of sales) for (const item of sale.items) {
    const product = productsById.get(item.product_id);
    if (!product || product.purchase_cost == null) missingSoldProducts.add(item.product_id);
    else estimatedCost += dashboardCents(product.purchase_cost) * BigInt(item.quantity);
  }
  const sold = sales.reduce((sum, sale) => sum + dashboardCents(sale.total), 0n);
  return {stockCost, missingStock, estimatedProfit:sold - estimatedCost, missingSold:missingSoldProducts.size};
}
function showAuth(which = "login") {
  $("#auth").hidden = false; $("#workspace").hidden = true;
  $("#login-panel").hidden = which !== "login"; $("#register-panel").hidden = which !== "register";
  $$(".auth-tabs button").forEach(el => el.classList.toggle("active", el.dataset.auth === which));
}
async function startWorkspace(user) {
  state.user = user; $("#auth").hidden = true; $("#workspace").hidden = false;
  $("#business-label").textContent = user.business_name; $("#user-label").textContent = user.name; $("#role-label").textContent = user.role;
  $$(".owner-only").forEach(el => {el.hidden = user.role !== "owner";});
  await navigate("dashboard");
}
async function loadData() {
  const tasks = [api("/products"), api("/customers"), api("/sales")];
  if (state.user.role === "owner") tasks.push(api("/purchases"), api("/employees"));
  const [products, customers, sales, purchases = [], employees = []] = await Promise.all(tasks);
  Object.assign(state, {products, customers, sales, purchases, employees});
}
async function navigate(page) {
  if (!state.user) return;
  if (state.user.role !== "owner" && ["purchases", "employees"].includes(page)) page = "dashboard";
  state.page = page; $$("[data-page]").forEach(el => el.classList.toggle("active", el.dataset.page === page));
  $("#page-content").innerHTML = `<div class="card muted">Loading your workspace…</div>`;
  try { await loadData(); renderPage(); } catch (error) { $("#page-content").innerHTML = `<div class="card">${esc(error.message)} <button class="text-button" data-action="refresh">Try again</button></div>`; }
}
function renderPage() {
  const owner = state.user.role === "owner";
  const productRows = state.products.map(p => `<tr><td><div class="product-cell">${p.has_image ? `<img class="product-image" src="/products/${p.product_id}/image" alt="">` : `<span class="product-image product-image-placeholder" aria-hidden="true">◇</span>`}<span><strong>${esc(p.name)}</strong><small>${esc(p.sku)}</small></span></div></td><td>${money(p.selling_price)}</td>${owner ? `<td>${p.purchase_cost == null ? "—" : money(p.purchase_cost)}</td>` : ""}<td><span class="pill ${p.stock_quantity <= 5 ? "warn" : ""}">${p.stock_quantity} in stock</span></td><td><button class="text-button" data-action="history" data-id="${p.product_id}">History</button>${owner ? ` &nbsp; <button class="text-button" data-action="edit-product" data-id="${p.product_id}">Edit</button> &nbsp; <button class="text-button" data-action="adjust" data-id="${p.product_id}">Adjust</button>` : ""}</td></tr>`);
  const salesRows = state.sales.map(s => `<tr><td><strong>${reference("INV", s.invoice_id)}</strong><small>${esc((s.created_at || "").slice(0,10))}</small></td><td>${esc(s.customer_name)}</td><td>${money(s.total)}</td><td>${money(s.due)}</td><td><a href="/sales/${s.invoice_id}/print" target="_blank" rel="noopener">View invoice</a>${Number(s.due) > 0 ? ` &nbsp; <button class="text-button" data-action="payment" data-id="${s.invoice_id}">Add payment</button>` : ""}</td></tr>`);
  let html = "";
  if (state.page === "dashboard") {
    pageHeader("YOUR WORKSPACE", `Good to see you, ${state.user.name.split(" ")[0]}`, "Here’s a little clarity for your day.", owner ? button("Activation analytics", "analytics") : "");
    const due = state.customers.reduce((sum, c) => sum + dashboardCents(c.due), 0n);
    const range = state.dashboardRange; const periodSales = dashboardSales(state.sales, range);
    const sold = periodSales.reduce((sum, sale) => sum + dashboardCents(sale.total), 0n);
    const marketValue = state.products.reduce((sum, p) => sum + dashboardCents(p.selling_price) * BigInt(p.stock_quantity), 0n);
    const costs = owner ? dashboardCosts(state.products, periodSales) : null;
    const periodRows = periodSales.map(s => `<tr><td><strong>${reference("INV", s.invoice_id)}</strong><small>${esc((s.created_at || "").slice(0,10))}</small></td><td>${esc(s.customer_name)}</td><td>${money(s.total)}</td><td>${money(s.due)}</td><td><a href="/sales/${s.invoice_id}/print" target="_blank" rel="noopener">View invoice</a></td></tr>`);
    html = `<div class="hero"><div><span class="eyebrow">YOUR BUSINESS, AT A GLANCE</span><h2>Ready for a good day of business?</h2><p>Keep track of what’s on your shelves and what your customers owe, all in one place.</p></div><div class="hero-art" aria-hidden="true">✳</div></div>
      <form id="dashboard-filter-form" class="dashboard-filter"><label>From<input type="date" name="from" value="${esc(range.from)}"></label><label>To<input type="date" name="to" value="${esc(range.to)}"></label><button class="btn primary" type="submit">Apply dates</button><button class="btn" type="button" data-action="dashboard-all-time">All time</button><span>Sales dates use your device’s time zone.</span></form>
      <div class="stats dashboard-stats">${owner ? `<div class="stat"><small>Estimated purchase value</small><strong>${costs.missingStock ? "Unavailable" : dashboardMoney(costs.stockCost)}</strong><span>${costs.missingStock ? `Missing cost for ${costs.missingStock} in-stock product(s)` : "Current stock at current purchase costs"}</span></div>` : ""}<div class="stat"><small>Product market value</small><strong>${dashboardMoney(marketValue)}</strong><span>Current stock at selling prices</span></div><div class="stat"><small>Total sold value</small><strong>${dashboardMoney(sold)}</strong><span>${range.from || range.to ? "Selected dates" : "All time"}</span></div><div class="stat"><small>Total due</small><strong>${dashboardMoney(due)}</strong><span>Current unpaid customer balance</span></div>${owner ? `<div class="stat"><small>Estimated gross profit</small><strong>${costs.missingSold ? "Unavailable" : dashboardMoney(costs.estimatedProfit)}</strong><span>${costs.missingSold ? `Missing current cost for ${costs.missingSold} sold product(s)` : "Sales less current purchase costs; excludes expenses"}</span></div><div class="stat"><small>Current profit (estimated)</small><strong>${costs.missingSold ? "Unavailable" : dashboardMoney(costs.estimatedProfit - due)}</strong><span>Estimated gross profit minus current total due</span></div>` : ""}</div>${owner ? `<p class="muted dashboard-cost-note">Cost figures are estimates using each product’s current purchase cost, not historical batch costs. Changes to costs can change past estimates. Current profit subtracts the total due across all dates, including when a sales date range is selected.</p>` : ""}
      <div class="card"><div class="card-head"><div><h3>A good place to start</h3><p>Jump back into the things you do most.</p></div></div><div class="quick-grid"><button class="quick" data-action="new-sale"><span class="symbol">▤</span><b>Make a sale</b><small>Create an invoice for a customer.</small></button><button class="quick" data-page="products"><span class="symbol">◇</span><b>Check your stock</b><small>See what’s on your shelves.</small></button><button class="quick" data-page="customers"><span class="symbol">◉</span><b>View customer dues</b><small>Keep up with outstanding balances.</small></button></div></div>
      <div class="card"><div class="card-head"><div><h3>Recent sales</h3><p>${range.from || range.to ? "Invoices in the selected dates." : "Your latest invoices."}</p></div><button class="text-button" data-page="sales">View all</button></div>${table(["Invoice","Customer","Total","Due",""], periodRows.slice(0,5), "No sales in this period.")}</div>`;
  } else if (state.page === "products") {
    pageHeader("YOUR INVENTORY", "Products & stock", "Keep your catalogue and quantities up to date.", owner ? button("+ Add product", "new-product", true) : "");
    html = `<div class="card"><div class="card-head"><div><h3>Product catalogue</h3><p>${state.products.length} products in your business</p></div></div><div class="toolbar"><input id="product-search" type="search" placeholder="Search by name or SKU" aria-label="Search products"></div><div id="product-table">${table(["Product","Selling price",...(owner?["Purchase cost"]:[]),"Available",""],productRows,"No products yet.")}</div></div>`;
  } else if (state.page === "purchases") {
    pageHeader("STOCK COMING IN", "Purchases", "Record what arrives from your suppliers.", button("Scan memo", "memo") + button("+ New purchase", "new-purchase", true));
    const rows = state.purchases.map(p => `<tr data-search="${esc(`${reference("PUR", p.purchase_id)} ${p.purchase_id} ${p.supplier_name || ""}`.toLowerCase())}"><td><strong>${reference("PUR", p.purchase_id)}</strong><small>${esc(purchaseDateTime(p.created_at))}</small></td><td>${esc(p.supplier_name || "Not specified")}</td><td>${p.items.length} item(s)</td><td>${money(p.total)}</td><td><button class="text-button" data-action="purchase-details" data-id="${p.purchase_id}">View details</button></td></tr>`);
    html = `<div class="card"><div class="card-head"><div><h3>Purchase history</h3><p>Every saved purchase adds to stock.</p></div></div><div class="toolbar"><input id="purchase-search" type="search" placeholder="Search by supplier or purchase ID" aria-label="Search purchases by supplier or purchase ID"></div><div id="purchase-table">${table(["Purchase","Supplier","Items","Total",""],rows,"No purchases yet. Add one manually or scan a memo.")}</div><p id="purchase-no-results" class="empty" hidden>No purchases match your search.</p></div>`;
  } else if (state.page === "sales") {
    pageHeader("YOUR TRANSACTIONS", "Sales", "Create invoices and keep track of payments.", button("+ New sale", "new-sale", true));
    html = `<div class="card"><div class="card-head"><div><h3>Sales invoices</h3><p>Review invoices and record payments.</p></div></div>${table(["Invoice","Customer","Total","Due",""],salesRows,"No sales yet. Create your first invoice.")}</div>`;
  } else if (state.page === "customers") {
    pageHeader("YOUR CUSTOMERS", "Customers & dues", "Keep your customer balances in view.", button("+ Add customer", "new-customer", true));
    const rows = state.customers.map(c => `<tr data-search="${esc(`${c.name} ${c.phone || ""}`.toLowerCase())}"><td><strong>${esc(c.name)}</strong></td><td>${esc(c.phone || "—")}</td><td>${money(c.due)}</td><td><button class="text-button" data-action="customer-history" data-id="${c.customer_id}">View history</button>${Number(c.due) > 0 ? ` &nbsp; <button class="text-button" data-action="customer-payment" data-id="${c.customer_id}">Add payment</button>` : ""}</td></tr>`);
    html = `<div class="card"><div class="card-head"><div><h3>Customer list</h3><p>Find a customer and record a payment against their outstanding balance.</p></div></div><div class="toolbar"><input id="customer-search" type="search" placeholder="Search by customer name or phone" aria-label="Search customers by name or phone"></div><div id="customer-table">${table(["Customer","Phone","Outstanding due",""],rows,"No customers yet.")}</div><p id="customer-no-results" class="empty" hidden>No customers match your search.</p></div>`;
  } else if (state.page === "employees") {
    pageHeader("YOUR PEOPLE", "Team", "Manage access to your business.", button("+ Add salesperson", "new-employee", true));
    const people = [{...state.user, is_active:true}, ...state.employees];
    const rows = people.map(u => `<tr><td><strong>${esc(u.name)}</strong><small>${esc(u.email)}</small></td><td>${u.role === "owner" ? "Owner" : "Salesperson"}</td><td><span class="pill ${u.is_active ? "" : "warn"}">${u.is_active ? "Active" : "Inactive"}</span></td><td><button class="text-button" data-action="team-sales-history" data-id="${u.user_id}">View sales history</button>${u.role === "salesperson" && u.is_active ? ` &nbsp; <button class="text-button" data-action="deactivate" data-id="${u.user_id}">Deactivate</button>` : ""}</td></tr>`);
    html = `<div class="card"><div class="card-head"><div><h3>Your team</h3><p>View sales history and manage salesperson access.</p></div></div>${table(["Name","Role","Status",""],rows,"No team members yet.")}</div>`;
  }
  $("#page-content").innerHTML = html;
}

function productOptions(selected = "", placeholder = "Select a product") { return `<option value="">${esc(placeholder)}</option>` + state.products.map(p => `<option value="${p.product_id}" ${String(p.product_id) === String(selected) ? "selected" : ""}>${esc(p.name)} · ${esc(p.sku)} (${p.stock_quantity} available)</option>`).join(""); }
function customerOptions() { return `<option value="">Select a customer</option>` + state.customers.map(c => `<option value="${c.customer_id}">${esc(c.name)}</option>`).join(""); }
function showAnalyticsReport(report) {
  const funnel = report.funnel; const base = funnel.registered;
  const stages = [["Businesses registered", base], ["Added a product", funnel.product_added], ["Completed a first sale", funnel.first_sale]];
  const labels = {business_registered:"Businesses registered", product_created:"Products created", customer_created:"Customers created", purchase_recorded:"Purchases recorded", sale_completed:"Sales completed", payment_recorded:"Due payments recorded", memo_draft_ready:"Memo drafts ready"};
  const bars = stages.map(([name, count]) => { const percent = base ? Math.round(count * 100 / base) : 0; return `<div class="analytics-stage"><div><strong>${esc(name)}</strong><span>${count} ${base ? `(${percent}%)` : ""}</span></div><div class="analytics-track"><div style="width:${percent}%"></div></div></div>`; }).join("");
  const rows = Object.entries(labels).map(([key, label]) => `<tr><td>${esc(label)}</td><td>${Number(report.events[key]) || 0}</td></tr>`);
  openModal("Activation analytics", `<p class="info">${esc(report.definition)}</p><h3>72-hour activation funnel</h3>${bars}<p class="muted analytics-note">Only registrations old enough to have completed 72 hours are included. Test businesses are excluded.</p><h3>Recorded events</h3>${table(["Event", "Count"], rows, "No events recorded yet.")}<p class="muted analytics-note">Event counts include recent activity and may not match the mature funnel cohort. Historical activity before tracking was installed is not included.</p><div class="modal-actions"><button type="button" class="btn" data-action="close">Close</button></div>`, "PLATFORM ANALYTICS");
}
function matchMemoProduct(name) {
  const normalize = value => String(value ?? "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  const memoName = normalize(name);
  if (!memoName) return null;
  const matches = state.products.filter(product => normalize(product.name) === memoName);
  return matches.length === 1 ? matches[0] : null;
}
function memoUnitCost(value) {
  if (value == null) return "";
  let text = String(value).trim().replace(/[০-৯]/g, digit => String(digit.charCodeAt(0) - 0x09e6));
  text = text.replace(/^(?:৳|tk\.?|bdt)\s*/i, "").replace(/\s*(?:৳|tk\.?|bdt)$/i, "").trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/.test(text)) return "";
  return text.replace(/,/g, "");
}
function purchaseRow(hint = {}) { const cost = memoUnitCost(hint.unit_price); const product = matchMemoProduct(hint.product_name); return `<div class="line-row"><label>Product<select name="product_id" required>${productOptions(product?.product_id ?? "", hint.product_name || "Select a product")}</select>${hint.product_name && !product ? `<small>No unique match for ${esc(hint.product_name)}. Select a product.</small>` : ""}</label><label>Quantity<input name="quantity" type="number" min="1" step="1" value="${esc(hint.quantity || "")}" required></label><label>Unit cost ৳${hint.unit_price != null && !cost ? `<small>Memo: ${esc(hint.unit_price)} — enter cost manually</small>` : ""}<input name="unit_price" type="number" min="0" step="0.01" value="${esc(cost)}" required></label><button type="button" class="icon-button" data-action="remove-line" aria-label="Remove item">×</button></div>`; }
function saleProductCard(p) {
  const picture = p.has_image ? `<img src="/products/${p.product_id}/image" alt="">` : `<span class="sale-card-placeholder" aria-hidden="true">◇</span>`;
  return `<article class="sale-product" data-search="${esc(`${p.name} ${p.sku}`.toLowerCase())}"><div class="sale-card-image">${picture}</div><strong class="sale-card-price">${money(p.selling_price)}</strong><span class="sale-card-name">${esc(p.name)}</span><small>${p.stock_quantity > 0 ? `${p.stock_quantity} available` : "Out of stock"}</small><button type="button" class="sale-add" data-action="add-sale-product" data-id="${p.product_id}" aria-label="Add ${esc(p.name)}" ${p.stock_quantity > 0 ? "" : "disabled"}>+</button></article>`;
}
function saleRow(p) { return `<div class="line-row sale-cart-line" data-id="${p.product_id}"><input name="product_id" type="hidden" value="${p.product_id}"><div class="sale-cart-product"><strong>${esc(p.name)}</strong><small>${money(p.selling_price)} each</small></div><label>Qty<input name="quantity" type="number" min="1" max="${p.stock_quantity}" step="1" value="1" required aria-label="Quantity for ${esc(p.name)}"></label><button type="button" class="icon-button" data-action="remove-sale-line" aria-label="Remove ${esc(p.name)}">×</button></div>`; }
function updateSaleTotals() {
  const form = $("#sale-form"); if (!form) return;
  const totalCents = $$(".sale-cart-line", form).reduce((sum, row) => {
    const p = state.products.find(item => item.product_id === Number(row.dataset.id));
    const qty = Number($("[name=quantity]", row).value);
    return sum + (p && Number.isSafeInteger(qty) && qty > 0 ? Math.round(Number(p.selling_price) * 100) * qty : 0);
  }, 0);
  const payment = $("[name=initial_payment]", form);
  const paidCents = Math.round((Number(payment.value) || 0) * 100);
  payment.max = (totalCents / 100).toFixed(2);
  $("#sale-total", form).textContent = money(totalCents / 100);
  $("#sale-paid", form).textContent = money(paidCents / 100);
  $("#sale-due", form).textContent = money(Math.max(0, totalCents - paidCents) / 100);
  $("#sale-empty", form).hidden = $$(".sale-cart-line", form).length > 0;
}
function addSaleProduct(id) {
  const product = state.products.find(p => p.product_id === id);
  if (!product || product.stock_quantity <= 0) return;
  const lines = $("#sale-lines"); const existing = $$(".sale-cart-line", lines).find(row => Number(row.dataset.id) === id);
  if (existing) {
    const input = $("[name=quantity]", existing);
    if (Number(input.value) >= product.stock_quantity) { notify("No more stock is available for this product.", true); return; }
    input.value = String((Number(input.value) || 0) + 1);
  } else {
    if ($$(".sale-cart-line", lines).length >= 100) { notify("A sale can contain at most 100 products.", true); return; }
    lines.insertAdjacentHTML("beforeend", saleRow(product));
  }
  updateSaleTotals();
}
function productForm(product = null) {
  const p = product || {}; const edit = !!product;
  openModal(edit ? "Edit product" : "Add a product", `<p class="muted">${edit ? "Update your product details." : "Start with the basics. You can adjust stock later."}</p><form id="product-form" data-id="${p.product_id || ""}" class="form-stack"><div class="form-grid"><label class="full">Product name<input name="name" value="${esc(p.name || "")}" maxlength="150" required></label><label class="full">Product image <small>Optional · JPEG or PNG, up to 2 MB${p.has_image ? " · Choose a file to replace the current image" : ""}</small><input name="image" type="file" accept="image/jpeg,image/png"></label><label>SKU <small>Leave blank to generate</small><input name="sku" value="${esc(p.sku || "")}" maxlength="64"></label><label>Selling price ৳<input name="selling_price" type="number" min="0" step="0.01" value="${esc(p.selling_price || "")}" required></label><label>Purchase cost ৳ <small>Only visible to owners</small><input name="purchase_cost" type="number" min="0" step="0.01" value="${esc(p.purchase_cost ?? "")}"></label>${edit ? "" : `<label>Opening stock<input name="opening_stock" type="number" min="0" step="1" value="0" required></label>`}</div>${actions(edit ? "Save changes" : "Add product")}</form>`, "PRODUCTS & STOCK");
}
function purchaseForm(draft = null, memoFile = null) {
  if (!state.products.length) { notify("Add a product before recording a purchase.", true); return; }
  const rows = draft?.items?.length ? draft.items.map(purchaseRow).join("") : purchaseRow();
  const form = `${draft ? `<p class="info warning">Review every extracted field and select the matching product. Nothing has been saved yet.</p>` : `<p class="muted">Record the items you received. Stock updates when you save.</p>`}<form id="purchase-form" class="form-stack"><label>Supplier name <small>Optional</small><input name="supplier_name" maxlength="150" value="${esc(draft?.supplier_name || "")}"></label><div><label>Purchase items</label><div id="purchase-lines">${rows}</div><button type="button" class="text-button" data-action="add-purchase-line">+ Add another item</button></div>${actions("Save purchase")}</form>`;
  const content = memoFile ? `<div class="memo-review"><section class="memo-preview" aria-label="Uploaded memo"><h3>Uploaded memo</h3><div class="memo-preview-image"><img id="memo-preview-image" alt="Uploaded purchase memo"></div></section><div class="memo-review-form">${form}</div></div>` : form;
  openModal("New purchase", content, "PURCHASES");
  if (memoFile) {
    memoPreviewUrl = URL.createObjectURL(memoFile);
    $("#memo-preview-image").src = memoPreviewUrl;
    modal.classList.add("memo-review-modal");
  }
}
function showPurchaseDetails(purchase) {
  const rows = purchase.items.map(item => {
    const product = state.products.find(p => p.product_id === item.product_id);
    return `<tr><td>${esc(product?.name || `Product #${item.product_id}`)}</td><td>${item.quantity}</td><td>${money(item.unit_price)}</td><td>${money(Number(item.unit_price) * item.quantity)}</td></tr>`;
  });
  openModal(`Purchase ${reference("PUR", purchase.purchase_id)}`, `<div class="purchase-details-meta"><div><small>Supplier</small><strong>${esc(purchase.supplier_name || "Not specified")}</strong></div><div><small>Date and time</small><strong>${esc(purchaseDateTime(purchase.created_at))}</strong></div><div><small>Recorded by</small><strong>User #${purchase.user_id}</strong></div></div><h3>Purchase items</h3>${table(["Product", "Quantity", "Unit cost", "Amount"], rows, "No items recorded.")}<div class="purchase-details-total"><span>Total</span><strong>${money(purchase.total)}</strong></div><p class="muted purchase-details-note">Product names reflect the current catalogue.</p><div class="modal-actions"><button type="button" class="btn" data-action="close">Close</button></div>`, "PURCHASES");
}
function customerPaymentForm(customer) {
  openModal("Record a payment", `<p class="muted">${esc(customer.name)} · Total outstanding ${money(customer.due)}</p><p class="info">The payment will be applied to the oldest outstanding invoices first.</p><form id="customer-payment-form" data-customer-id="${customer.customer_id}" class="form-stack"><label>Amount received ৳<input name="amount" type="number" min="0.01" max="${esc(customer.due)}" step="0.01" required></label>${actions("Record payment")}</form>`, "CUSTOMER DUES");
}
function historyDateTime(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value || "—") : date.toLocaleString(undefined, {year:"numeric", month:"short", day:"numeric", hour:"2-digit", minute:"2-digit"});
}
function showTeamSalesHistory(person, sales) {
  const ownSales = sales.filter(sale => sale.user_id === person.user_id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || b.invoice_id - a.invoice_id);
  const total = ownSales.reduce((sum, sale) => sum + dashboardCents(sale.total), 0n);
  const due = ownSales.reduce((sum, sale) => sum + dashboardCents(sale.due), 0n);
  const rows = ownSales.map(sale => `<tr><td><a href="/sales/${sale.invoice_id}/print" target="_blank" rel="noopener">${reference("INV", sale.invoice_id)}</a></td><td>${esc(historyDateTime(sale.created_at))}</td><td>${esc(sale.customer_name)}</td><td>${dashboardMoney(dashboardCents(sale.total))}</td><td>${dashboardMoney(dashboardCents(sale.due))}</td></tr>`);
  openModal(`${person.name} · sales history`, `<div class="customer-history-summary"><div><small>Completed sales</small><strong>${ownSales.length}</strong></div><div><small>Total sales value</small><strong>${dashboardMoney(total)}</strong></div><div><small>Current due on these sales</small><strong>${dashboardMoney(due)}</strong></div></div>${table(["Invoice", "Date & time", "Customer", "Sale amount", "Due"], rows, "No sales recorded for this team member.")}<p class="muted customer-history-note">Due is the current unpaid balance on these invoices. Dates and times use your device’s time zone.</p><div class="modal-actions"><button type="button" class="btn" data-action="close">Close</button></div>`, "TEAM");
  modal.classList.add("customer-history-modal");
}
function showCustomerHistory(history) {
  const {customer, sales} = history;
  const saleRows = sales.map(s => `<tr><td>${esc(historyDateTime(s.created_at))}</td><td><a href="/sales/${s.invoice_id}/print" target="_blank" rel="noopener">${reference("INV", s.invoice_id)}</a></td><td>${money(s.total)}</td><td>${money(s.paid)}</td><td>${money(s.due)}</td></tr>`);
  const grouped = new Map();
  for (const sale of sales) for (const payment of sale.payments) {
    if (payment.customer_payment_id == null) continue;
    const key = payment.customer_payment_id;
    if (!grouped.has(key)) grouped.set(key, {date:payment.created_at, cents:0});
    grouped.get(key).cents += Math.round(Number(payment.amount) * 100);
  }
  const payments = [...grouped.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const paymentRows = payments.map(payment => `<tr><td>${esc(historyDateTime(payment.date))}</td><td>${money(payment.cents / 100)}</td></tr>`);
  openModal(`${customer.name} · history`, `<div class="customer-history-summary"><div><small>Phone</small><strong>${esc(customer.phone || "Not specified")}</strong></div><div><small>Total due</small><strong>${money(customer.due)}</strong></div></div><h3>Sales history</h3>${table(["Date & time", "Invoice", "Total", "Paid", "Due"], saleRows, "No sales recorded for this customer.")}<h3 class="customer-history-payments">Payment history</h3><p class="muted customer-history-note">Payments made against the customer's total due.</p>${table(["Date & time", "Amount paid"], paymentRows, "No payments against total due recorded for this customer.")}<p class="muted customer-history-note">Dates and times are shown in your device’s time zone.</p><div class="modal-actions"><button type="button" class="btn" data-action="close">Close</button></div>`, "CUSTOMER DUES");
  modal.classList.add("customer-history-modal");
}
function saleForm() {
  if (!state.products.length) { notify("Add at least one product before making a sale.", true); return; }
  openModal("New sale", `<div class="sale-layout"><section class="sale-catalog"><div class="sale-section-head"><div><h3>Choose products</h3><p>Select items to add to the sale.</p></div></div><input id="sale-product-search" type="search" placeholder="Search products or SKU" aria-label="Search products"><div class="sale-product-grid">${state.products.map(saleProductCard).join("")}</div></section><form id="sale-form" class="sale-cart"><label>Customer<select name="customer_id" required>${customerOptions()}</select></label><button type="button" class="text-button sale-customer-toggle" data-action="toggle-sale-customer" aria-expanded="false" aria-controls="sale-new-customer">+ Add customer</button><div id="sale-new-customer" class="sale-new-customer" hidden><label>Customer name<input id="sale-customer-name" maxlength="150" autocomplete="name"></label><label>Phone <small>Optional</small><input id="sale-customer-phone" type="tel" maxlength="40" autocomplete="tel"></label><button type="button" class="btn small" data-action="save-sale-customer">Add and select customer</button></div><div class="sale-cart-heading"><h3>Sale items</h3><p>Adjust quantities before saving.</p></div><div id="sale-lines"></div><p id="sale-empty" class="sale-empty">Select a product to add it here.</p><div class="sale-summary"><div><span>Total</span><strong id="sale-total">${money(0)}</strong></div><div><span>Paid</span><strong id="sale-paid">${money(0)}</strong></div><div class="sale-due"><span>Due</span><strong id="sale-due">${money(0)}</strong></div></div><label>Amount paid now ৳<input name="initial_payment" type="number" min="0" max="0" step="0.01" value="0" required></label><p class="sale-note">Prices and stock are confirmed when the invoice is saved.</p>${actions("Complete sale")}</form></div>`, "SALES");
  modal.classList.add("sale-modal");
}
function pendingKey(type, body) {
  const storageKey = `oleyn.pending.${state.user.business_id}.${state.user.user_id}.${type}`;
  const signature = JSON.stringify(body); let previous;
  try { previous = JSON.parse(sessionStorage.getItem(storageKey) || "null"); } catch { previous = null; }
  const entry = previous?.signature === signature ? previous : {signature, key:crypto.randomUUID()};
  sessionStorage.setItem(storageKey, JSON.stringify(entry));
  return {key:entry.key, clear:() => sessionStorage.removeItem(storageKey)};
}
function readLines(form) {
  const rows = $$(".line-row", form);
  if (!rows.length) throw new Error("Add at least one item.");
  const ids = rows.map(row => Number($("[name=product_id]", row).value));
  if (new Set(ids).size !== ids.length) throw new Error("Each product can appear only once.");
  return rows.map(row => ({product_id:Number($("[name=product_id]",row).value), quantity:Number($("[name=quantity]",row).value), ...($("[name=unit_price]",row) ? {unit_price:$("[name=unit_price]",row).value} : {})}));
}
async function submitForm(form) {
  const values = formObject(form); const id = form.id;
  if (id === "dashboard-filter-form") {
    if (values.from && values.to && values.from > values.to) throw new Error("The start date must be on or before the end date.");
    state.dashboardRange = {from:values.from || "", to:values.to || ""}; renderPage(); return;
  }
  if (id === "analytics-form") {
    const report = await api("/analytics/funnel", {headers:{"X-Analytics-Token":values.token}});
    showAnalyticsReport(report); return;
  }
  if (id === "login-form") { const user = await api("/auth/login", {method:"POST", json:values}); form.reset(); await startWorkspace(user); return; }
  if (id === "register-form") { await api("/auth/register", {method:"POST", json:values}); $("#login-form [name=email]").value = values.email; $("#login-form [name=business_name]").value = values.business_name; form.reset(); showAuth("login"); notify("Business created. Sign in to continue."); return; }
  if (id === "product-form") {
    const image = $("[name=image]", form).files[0];
    if (image && (!['image/jpeg', 'image/png'].includes(image.type) || image.size > 2 * 1024 * 1024)) throw new Error("Choose a JPEG or PNG image up to 2 MB.");
    const data = {name:values.name, selling_price:values.selling_price, purchase_cost:values.purchase_cost || null};
    if (values.sku) data.sku = values.sku; if (!form.dataset.id) data.opening_stock = Number(values.opening_stock);
    const product = await api(form.dataset.id ? `/products/${form.dataset.id}` : "/products", {method:form.dataset.id ? "PATCH" : "POST", json:data});
    if (image) {
      const body = new FormData(); body.append("file", image);
      try { await api(`/products/${product.product_id}/image`, {method:"PUT", body}); }
      catch (error) { closeModal(); await navigate(state.page); notify(`Product saved, but image upload failed: ${error.message} Edit the product to try again.`, true); return; }
    }
    notify("Product saved.");
  } else if (id === "adjust-form") { await api(`/products/${form.dataset.id}/adjustments`, {method:"POST", json:{quantity_change:Number(values.quantity_change), reason:values.reason}}); notify("Stock adjusted.");
  } else if (id === "customer-form") { await api("/customers", {method:"POST", json:{name:values.name, phone:values.phone || null}}); notify("Customer added.");
  } else if (id === "employee-form") { await api("/employees", {method:"POST", json:values}); notify("Salesperson added.");
  } else if (id === "purchase-form") {
    const data = {supplier_name:values.supplier_name || null, items:readLines(form)}; const pending = pendingKey("purchase",data);
    await api("/purchases", {method:"POST", json:data, headers:{"Idempotency-Key":pending.key}}); pending.clear(); notify("Purchase saved and stock updated.");
  } else if (id === "sale-form") {
    const data = {customer_id:Number(values.customer_id), items:readLines(form), initial_payment:values.initial_payment}; const pending = pendingKey("sale",data);
    const invoice = await api("/sales", {method:"POST", json:data, headers:{"Idempotency-Key":pending.key}}); pending.clear(); closeModal(); notify(`Invoice ${reference("INV", invoice.invoice_id)} saved.`); await navigate("sales"); return;
  } else if (id === "payment-form") {
    const data = {amount:values.amount}; const pending = pendingKey(`payment.${form.dataset.id}`,data);
    await api(`/sales/${form.dataset.id}/payments`, {method:"POST", json:data, headers:{"Idempotency-Key":pending.key}}); pending.clear(); notify("Payment recorded.");
  } else if (id === "customer-payment-form") {
    const customerId = Number(form.dataset.customerId); const data = {amount:values.amount};
    const pending = pendingKey(`customer-payment.${customerId}`, data);
    await api(`/customers/${customerId}/payments`, {method:"POST", json:data, headers:{"Idempotency-Key":pending.key}}); pending.clear(); notify("Payment recorded.");
  } else if (id === "memo-form") {
    const file = $("[name=file]",form).files[0]; if (!file) throw new Error("Choose a memo image.");
    const body = new FormData(); body.append("file",file); const draft = await api("/purchases/memo-draft", {method:"POST", body});
    if (modal.open && form.isConnected) purchaseForm(draft, file); return;
  }
  closeModal(); await navigate(state.page);
}
document.addEventListener("submit", async event => {
  const form = event.target; event.preventDefault(); const submit = $("button[type=submit]", form); if (submit) submit.disabled = true;
  const progress = form.id === "memo-form" ? $("#memo-progress", form) : null;
  const label = submit?.textContent; if (progress) progress.hidden = false; if (progress && submit) submit.textContent = "Reading memo…";
  try { await submitForm(form); } catch (error) { notify(error.message, true); } finally { if (submit) { submit.disabled = false; submit.textContent = label; } if (progress) progress.hidden = true; }
});
document.addEventListener("click", async event => {
  const target = event.target.closest("button"); if (!target) return;
  if (target.dataset.auth) { showAuth(target.dataset.auth); return; }
  if (target.dataset.page) { await navigate(target.dataset.page); return; }
  const action = target.dataset.action; if (!action) return;
  try {
    const id = Number(target.dataset.id);
    if (action === "close") closeModal();
    else if (action === "analytics") openModal("Activation analytics", `<p class="muted">Enter the platform analytics token to view aggregate product adoption.</p><form id="analytics-form" class="form-stack"><label>Platform analytics token<input name="token" type="password" autocomplete="off" required></label>${actions("View analytics")}</form>`, "PLATFORM ANALYTICS");
    else if (action === "dashboard-all-time") { state.dashboardRange = {from:"", to:""}; renderPage(); }
    else if (action === "refresh") await navigate(state.page);
    else if (action === "new-product") productForm();
    else if (action === "edit-product") productForm(state.products.find(p => p.product_id === id));
    else if (action === "history") { const p = state.products.find(p => p.product_id === id); const rows = await api(`/products/${id}/history`); openModal(`${p.name} · stock history`, `<div class="history-list">${rows.length ? rows.map(r => `<div class="history-item"><strong>${r.quantity_change > 0 ? "+" : ""}${r.quantity_change} · ${esc(r.movement_type)}</strong>${r.reason ? ` · ${esc(movementReason(r))}` : ""}<small>${esc(r.created_at)} · User #${r.user_id}</small></div>`).join("") : `<p class="muted">No stock movements yet.</p>`}</div>`, "PRODUCTS & STOCK"); }
    else if (action === "adjust") { const p = state.products.find(p => p.product_id === id); openModal("Adjust stock", `<p class="muted">${esc(p.name)} currently has ${p.stock_quantity} units.</p><p class="info warning">If your connection fails, check stock history before retrying an adjustment.</p><form id="adjust-form" data-id="${id}" class="form-stack"><label>Change in quantity <small>Use a negative number to reduce stock.</small><input name="quantity_change" type="number" step="1" required></label><label>Reason<input name="reason" maxlength="255" required></label>${actions("Save adjustment")}</form>`, "PRODUCTS & STOCK"); }
    else if (action === "new-customer") openModal("Add customer", `<form id="customer-form" class="form-stack"><label>Customer name<input name="name" maxlength="150" required></label><label>Phone <small>Optional</small><input name="phone" type="tel" maxlength="40"></label>${actions("Add customer")}</form>`, "CUSTOMERS");
    else if (action === "customer-payment") { const customer = state.customers.find(c => c.customer_id === id); if (customer) customerPaymentForm(customer); }
    else if (action === "customer-history") showCustomerHistory(await api(`/customers/${id}/history`));
    else if (action === "new-employee") openModal("Add salesperson", `<p class="muted">Set the credentials your salesperson will use to sign in.</p><form id="employee-form" class="form-stack"><label>Name<input name="name" maxlength="150" required></label><label>Email<input name="email" type="email" required></label><label>Password<input name="password" type="password" minlength="8" maxlength="128" required><small>Share it privately. Password changes are not available yet.</small></label>${actions("Add salesperson")}</form>`, "TEAM");
    else if (action === "deactivate") { if (confirm("Deactivate this salesperson’s access?")) { await api(`/employees/${id}/deactivate`, {method:"PATCH"}); notify("Salesperson deactivated."); await navigate("employees"); } }
    else if (action === "team-sales-history") {
      if (state.user.role !== "owner") return;
      const person = id === state.user.user_id ? state.user : state.employees.find(employee => employee.user_id === id);
      if (person) showTeamSalesHistory(person, await api("/sales"));
    }
    else if (action === "new-purchase") purchaseForm();
    else if (action === "purchase-details") showPurchaseDetails(await api(`/purchases/${id}`));
    else if (action === "new-sale") saleForm();
    else if (action === "toggle-sale-customer") {
      const panel = $("#sale-new-customer"); panel.hidden = !panel.hidden;
      target.setAttribute("aria-expanded", String(!panel.hidden));
      if (!panel.hidden) $("#sale-customer-name").focus();
    }
    else if (action === "save-sale-customer") {
      const form = target.closest("#sale-form");
      const name = $("#sale-customer-name", form).value.trim();
      const phone = $("#sale-customer-phone", form).value.trim();
      if (!name) { notify("Enter the customer's name.", true); $("#sale-customer-name", form).focus(); return; }
      target.disabled = true;
      try {
        const customer = await api("/customers", {method:"POST", json:{name, phone:phone || null}});
        state.customers.push(customer);
        if (form.isConnected) {
          const select = $("[name=customer_id]", form); const option = document.createElement("option");
          option.value = customer.customer_id; option.textContent = customer.name; select.append(option); select.value = String(customer.customer_id);
          $("#sale-customer-name", form).value = ""; $("#sale-customer-phone", form).value = "";
          $("#sale-new-customer", form).hidden = true; $("[data-action=toggle-sale-customer]", form).setAttribute("aria-expanded", "false");
          notify("Customer added and selected.");
        }
      } finally { target.disabled = false; }
    }
    else if (action === "add-purchase-line") $("#purchase-lines").insertAdjacentHTML("beforeend", purchaseRow());
    else if (action === "add-sale-product") addSaleProduct(id);
    else if (action === "remove-sale-line") { target.closest(".sale-cart-line").remove(); updateSaleTotals(); }
    else if (action === "remove-line") target.closest(".line-row").remove();
    else if (action === "payment") { const invoice = state.sales.find(s => s.invoice_id === id); openModal("Record a payment", `<p class="muted">Invoice ${reference("INV", id)} · ${esc(invoice.customer_name)}</p><p class="info">Outstanding due: <strong>${money(invoice.due)}</strong></p><form id="payment-form" data-id="${id}" class="form-stack"><label>Amount received ৳<input name="amount" type="number" min="0.01" max="${esc(invoice.due)}" step="0.01" required></label>${actions("Record payment")}</form>`, "CUSTOMER DUES"); }
    else if (action === "memo") openModal("Scan a purchase memo", `<p class="muted">Upload a clear photo of a supplier memo. You’ll review the draft before anything is saved.</p><p class="info">The photo is sent to Google for extraction. Use JPEG or PNG, up to 5 MB. If scanning fails, enter the purchase manually.</p><form id="memo-form" class="form-stack"><label>Memo photo<input name="file" type="file" accept="image/png,image/jpeg" required></label><p id="memo-progress" class="info" role="status" aria-live="polite" hidden>Reading your memo. This can take a little while; please wait.</p>${actions("Read memo")}</form>`, "PURCHASES");
  } catch (error) { notify(error.message, true); }
});
document.addEventListener("input", event => {
  if (event.target.id === "customer-search") {
    const query = event.target.value.toLowerCase().trim(); const rows = $$("#customer-table tbody tr");
    rows.forEach(row => { row.hidden = !row.dataset.search.includes(query); });
    $("#customer-no-results").hidden = !query || !rows.length || rows.some(row => !row.hidden);
    return;
  }
  if (event.target.id === "purchase-search") {
    const query = event.target.value.toLowerCase().trim(); const rows = $$("#purchase-table tbody tr");
    rows.forEach(row => { row.hidden = !row.dataset.search.includes(query); });
    $("#purchase-no-results").hidden = !query || !rows.length || rows.some(row => !row.hidden);
    return;
  }
  if (event.target.id === "sale-product-search") {
    const query = event.target.value.toLowerCase().trim();
    $$(".sale-product").forEach(card => { card.hidden = !card.dataset.search.includes(query); });
    return;
  }
  if (event.target.closest("#sale-form") && (event.target.name === "quantity" || event.target.name === "initial_payment")) { updateSaleTotals(); return; }
  if (event.target.id !== "product-search") return;
  const query = event.target.value.toLowerCase().trim();
  $$("#product-table tbody tr").forEach(row => {row.hidden = !row.textContent.toLowerCase().includes(query);});
});
document.addEventListener("keydown", event => {
  if (event.key === "Enter" && event.target.closest("#sale-new-customer")) {
    event.preventDefault(); $("[data-action=save-sale-customer]", event.target.closest("#sale-form")).click();
  }
});
$("#modal-close").addEventListener("click", closeModal);
for (const button of [$("#logout"), $("#logout-top")]) button.addEventListener("click", async () => { try { await api("/auth/logout",{method:"POST"}); state.user = null; showAuth(); } catch (error) { notify(error.message,true); } });
api("/auth/me").then(startWorkspace).catch(() => showAuth());
