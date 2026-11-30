"use strict";
/* Gilontrip admin paneli. Kirish serverda (Render > Environment) tekshiriladi. */

const ADM_CATS = [
  ["barchasi", "Barchasi"],
  ["taksi", "Taksilar"],
  ["restoran", "Restoranlar"],
  ["dacha", "Dachalar"],
  ["turistik", "Turistik joylar"]
];
const CAT_LIST = [
  ["taksi", "Taksi e'lonlari"],
  ["dacha", "Dacha e'lonlari"],
  ["restoran", "Restoran e'lonlari"],
  ["turistik", "Turistik joylar e'lonlari"]
];
const ADMIN_TOKEN_KEY = "gelontrip_admin_token_v1";
const $ = id => document.getElementById(id);

let D = { accounts: [], listings: [], payments: [], resets: [], card: { number: "", owner: "" }, prices: [] };
let admCat = "barchasi", admSort = "num", authed = false, pollTimer = null;
let adminToken = localStorage.getItem(ADMIN_TOKEN_KEY) || "";

function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function escapeAttr(s) {
  return escapeHtml(s).replace(/'/g, "&#39;");
}
const fmtDate = iso => {
  try { return iso ? new Date(iso).toLocaleString() : ""; } catch (e) { return ""; }
};

function setToken(tok) {
  adminToken = tok || "";
  if (adminToken) localStorage.setItem(ADMIN_TOKEN_KEY, adminToken);
  else localStorage.removeItem(ADMIN_TOKEN_KEY);
}

async function api(method, url, body) {
  const opt = { method, headers: {} };
  if (adminToken) opt.headers["Authorization"] = "Bearer " + adminToken;
  if (body !== undefined) {
    opt.headers["Content-Type"] = "application/json";
    opt.body = JSON.stringify(body);
  }
  let r;
  try {
    r = await fetch(url, opt);
  } catch (e) {
    const err = new Error("Internet bilan aloqa yo'q.");
    err.network = true;
    throw err;
  }
  let data = {};
  try { data = await r.json(); } catch (e) {}
  if (!r.ok) {
    const err = new Error(data.error || "Xatolik yuz berdi.");
    err.status = r.status;
    throw err;
  }
  return data;
}

function admToast(msg) {
  const old = $("admToast");
  if (old) old.remove();
  const t = document.createElement("div");
  t.id = "admToast";
  t.className = "adm-toast";
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

async function run(fn) {
  try {
    await fn();
  } catch (err) {
    if (err.status === 401) {
      authed = false;
      setToken("");
      admShowState();
      admToast("Sessiya tugadi. Qayta kiring.");
    } else {
      admToast(err.message);
    }
  }
}

function normalizeDashboard(raw) {
  const users = Array.isArray(raw.users) ? raw.users : [];
  const listings = Array.isArray(raw.listings) ? raw.listings : [];
  const payments = Array.isArray(raw.payments) ? raw.payments : [];
  const cardRaw = raw.card || {};

  const accounts = users.map((u, idx) => ({
    no: idx + 1,
    id: u.id,
    name: u.full_name || u.name || "",
    login: u.login || "",
    phone: u.phone || "",
    role: u.role || "provider",
    paid: Boolean(u.paid),
    blocked: Boolean(u.blocked)
  }));

  const normListings = listings.map(l => ({
    id: l.id,
    category: l.category || "barchasi",
    title: l.title || "",
    price: l.price || "",
    desc: l.description || l.desc || "",
    author: l.author_name || l.author || "Mijoz",
    authorLogin: l.author_login || l.authorLogin || "",
    blocked: Boolean(l.blocked),
    image: l.image_url || l.image || ""
  }));

  const normPayments = payments.map(p => ({
    id: p.id,
    payerName: p.payer_name || p.payerName || "",
    phone: p.phone || "",
    login: p.login || "",
    status: p.status || "pending",
    createdAt: p.created_at || p.createdAt || ""
  }));

  return {
    accounts,
    listings: normListings,
    payments: normPayments,
    resets: Array.isArray(raw.resets) ? raw.resets : [],
    card: {
      number: cardRaw.card_number || cardRaw.number || "",
      owner: cardRaw.card_owner || cardRaw.owner || ""
    },
    prices: Array.isArray(raw.prices) ? raw.prices : []
  };
}

/* ---------- Kirish ---------- */
function admShowState() {
  if ($("admLoginBox")) $("admLoginBox").classList.toggle("hidden", authed);
  if ($("admArea")) $("admArea").classList.toggle("hidden", !authed);
  if ($("admTabs")) $("admTabs").classList.toggle("hidden", !authed);
  if ($("admLogoutBtn")) $("admLogoutBtn").classList.toggle("hidden", !authed);
  clearInterval(pollTimer);
  if (authed) pollTimer = setInterval(() => refresh(true), 15000);
}

async function admLogin(e) {
  e.preventDefault();
  const btn = e.submitter || e.target.querySelector("button[type=submit]");
  if (btn) btn.disabled = true;
  try {
    const res = await api("POST", "/api/admin/login", {
      login: $("admUser").value.trim(),
      password: $("admPass").value
    });
    if (!res.token) throw new Error("Token olinmadi.");
    setToken(res.token);
    $("admUser").value = "";
    $("admPass").value = "";
    if ($("admLoginErr")) $("admLoginErr").classList.add("hidden");
    authed = true;
    admShowState();
    await refresh();
  } catch (err) {
    if ($("admLoginErr")) {
      $("admLoginErr").textContent = err.message;
      $("admLoginErr").classList.remove("hidden");
    } else {
      admToast(err.message);
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function admLogout() {
  setToken("");
  authed = false;
  admShowState();
}

function admTab(t) {
  ["Stats", "Listings", "Card", "Prices", "Pass"].forEach(n => {
    if ($("admSec" + n)) $("admSec" + n).classList.toggle("hidden", n !== t);
  });
  document.querySelectorAll(".adm-tab").forEach(b => b.classList.toggle("active", b.dataset.t === t));
  if ($("admArea")) $("admArea").scrollTop = 0;
}

/* ---------- Ma'lumotni olish ---------- */
async function refresh(quiet) {
  if (!adminToken) {
    authed = false;
    admShowState();
    return;
  }
  try {
    const raw = await api("GET", "/api/admin/dashboard");
    D = normalizeDashboard(raw);
    authed = true;
    admShowState();
  } catch (err) {
    if (err.status === 401) {
      authed = false;
      setToken("");
      admShowState();
    } else if (!quiet) {
      admToast(err.message);
    }
    return;
  }
  admRenderStats();
  admRenderListings();
  admRenderCard();
  admRenderPrices();
  if (!document.querySelector("#admPassList input:focus")) admRenderPass();
}

/* ---------- 1. Statistika ---------- */
const roleBadge = role =>
  role === "provider"
    ? `<span class="adm-badge ok">E'lon beruvchi</span>`
    : `<span class="adm-badge cat">Turist</span>`;

function admSetSort(k) {
  admSort = k;
  admRenderStats();
}

function admRenderStats() {
  const pend = D.payments.filter(p => p.status === "pending").length;
  const blockedAds = D.listings.filter(l => l.blocked).length;
  const prov = D.accounts.filter(a => a.role === "provider").length;
  const catCards = CAT_LIST.map(
    c => `<div class="adm-stat"><b>${D.listings.filter(x => x.category === c[0]).length}</b><span>${c[1]}</span></div>`
  ).join("");

  if ($("admStatCards")) {
    $("admStatCards").innerHTML = `
      <div class="adm-stat"><b>${D.accounts.length}</b><span>Ro'yxatdan o'tgan mijozlar</span></div>
      <div class="adm-stat"><b>${D.listings.length}</b><span>Jami e'lonlar</span></div>
      <div class="adm-stat-title">E'lonlar turi bo'yicha</div>
      ${catCards}
      <div class="adm-stat-title">Mijozlar va to'lovlar</div>
      <div class="adm-stat"><b>${prov}</b><span>E'lon beruvchilar</span></div>
      <div class="adm-stat"><b>${D.accounts.length - prov}</b><span>Turistlar</span></div>
      <div class="adm-stat gold"><b>${pend}</b><span>Kutilayotgan to'lovlar</span></div>
      <div class="adm-stat"><b>${blockedAds}</b><span>Bloklangan e'lonlar</span></div>`;
  }

  if ($("admSortChips")) {
    $("admSortChips").innerHTML =
      `<button type="button" class="adm-chip ${admSort === "num" ? "active" : ""}" onclick="admSetSort('num')">№ bo'yicha</button>
       <button type="button" class="adm-chip ${admSort === "name" ? "active" : ""}" onclick="admSetSort('name')">Ism familya bo'yicha (A-Z)</button>`;
  }

  const rows = D.accounts.slice();
  if (admSort === "name") rows.sort((x, y) => String(x.name).localeCompare(String(y.name)));

  const body = $("admUsersBody");
  if (!body) return;
  if (!rows.length) {
    body.innerHTML = `<tr><td colspan="6" style="text-align:center;">Hali hech kim ro'yxatdan o'tmagan</td></tr>`;
    return;
  }
  body.innerHTML = rows.map(a => {
    const st = a.blocked
      ? `<span class="adm-badge bad">Bloklangan</span>`
      : a.paid
        ? `<span class="adm-badge ok">To'lagan</span>`
        : `<span class="adm-badge wait">To'lamagan</span>`;
    const act = a.blocked
      ? `<button type="button" class="btn-approve-sm" onclick="admToggleUser('${escapeAttr(a.id)}', false)">Ochish</button>`
      : `<button type="button" class="btn-danger-sm" onclick="admToggleUser('${escapeAttr(a.id)}', true)">Bloklash</button>`;
    return `<tr>
      <td>${a.no}</td>
      <td>${escapeHtml(a.name)}${a.phone ? `<div style="font-size:.7rem;color:var(--blue-muted);">${escapeHtml(a.phone)}</div>` : ""}</td>
      <td>${escapeHtml(a.login)}</td>
      <td>${roleBadge(a.role)}</td>
      <td>${st}</td>
      <td>${act}</td>
    </tr>`;
  }).join("");
}

function admToggleUser(id, blocked) {
  run(async () => {
    await api("PATCH", "/api/admin/users/" + encodeURIComponent(id) + "/block", { blocked });
    await refresh();
    admToast(blocked ? "Mijoz bloklandi" : "Mijoz blokdan chiqarildi");
  });
}

/* ---------- 2. E'lonlar ---------- */
function admRenderListings() {
  if ($("admChips")) {
    $("admChips").innerHTML = ADM_CATS.map(([k, label]) => {
      const n = k === "barchasi" ? D.listings.length : D.listings.filter(l => l.category === k).length;
      return `<button type="button" class="adm-chip ${admCat === k ? "active" : ""}" onclick="admSetCat('${k}')">${label} (${n})</button>`;
    }).join("");
  }
  const list = D.listings.filter(l => admCat === "barchasi" || l.category === admCat);
  const box = $("admListings");
  if (!box) return;
  if (!list.length) {
    box.innerHTML = `<div class="adm-empty">Bu bo'limda e'lonlar yo'q</div>`;
    return;
  }
  box.innerHTML = list.map(l => {
    const acc = D.accounts.find(a => a.login && l.authorLogin && a.login === l.authorLogin);
    const paid = !!(acc && acc.paid);
    const catLabel = (ADM_CATS.find(c => c[0] === l.category) || [0, l.category])[1];
    return `<div class="adm-item ${l.blocked ? "blocked" : ""}">
      <div class="adm-item-top">
        <h4>${escapeHtml(l.title)}</h4>
        <span class="adm-badge ${l.blocked ? "bad" : "ok"}">${l.blocked ? "Bloklangan" : "Faol"}</span>
      </div>
      <p><span class="adm-badge cat">${escapeHtml(catLabel)}</span> &nbsp;${escapeHtml(l.price)}</p>
      <p>${escapeHtml(l.desc)}</p>
      <p><i class="fa-solid fa-user"></i> ${escapeHtml(l.author)}
         &nbsp;<span class="adm-badge ${paid ? "ok" : "wait"}">${paid ? "Oylik to'lov: bor" : "Oylik to'lov: yo'q"}</span></p>
      <div class="adm-actions">
        <button type="button" class="btn-danger-sm" onclick="admDeleteListing('${escapeAttr(l.id)}')">
          <i class="fa-solid fa-trash"></i> O'chirish
        </button>
      </div>
    </div>`;
  }).join("");
}

function admSetCat(k) {
  admCat = k;
  admRenderListings();
}

function admDeleteListing(id) {
  run(async () => {
    await api("DELETE", "/api/admin/listings/" + encodeURIComponent(id));
    await refresh();
    admToast("E'lon o'chirildi");
  });
}

/* ---------- 3. Hisob ---------- */
function admRenderCard() {
  const n = $("admCardNum"), o = $("admCardOwner");
  if (n && document.activeElement !== n) n.value = D.card.number || "";
  if (o && document.activeElement !== o) o.value = D.card.owner || "";

  const pend = D.payments.filter(p => p.status === "pending").length;
  const dot = $("admPendDot");
  if (dot) {
    dot.textContent = pend;
    dot.classList.toggle("hidden", !pend);
  }

  const box = $("admPayments");
  if (!box) return;
  if (!D.payments.length) {
    box.innerHTML = `<div class="adm-empty">Hozircha to'lov so'rovlari yo'q</div>`;
    return;
  }
  const label = {
    pending: ["wait", "Kutilmoqda"],
    approved: ["ok", "Tushgan"],
    rejected: ["bad", "Tushmagan, bloklangan"]
  };
  const order = { pending: 0, approved: 1, rejected: 2 };
  const list = D.payments.slice().sort((a, b) => (order[a.status] || 0) - (order[b.status] || 0));

  box.innerHTML = list.map(p => {
    const lb = label[p.status] || label.pending;
    return `<div class="adm-item ${p.status === "rejected" ? "blocked" : ""}">
      <div class="adm-item-top">
        <h4>${escapeHtml(p.payerName)}</h4>
        <span class="adm-badge ${lb[0]}">${lb[1]}</span>
      </div>
      <p><i class="fa-solid fa-phone"></i> ${escapeHtml(p.phone)}${p.login ? ` &nbsp;·&nbsp; login: ${escapeHtml(p.login)}` : ""}</p>
      <p>${escapeHtml(fmtDate(p.createdAt))}</p>
      <div class="adm-actions">
        <button type="button" class="btn-blue" onclick="admDecide('${escapeAttr(p.id)}', 'approved')"><i class="fa-solid fa-check"></i> Tushdi</button>
        <button type="button" class="btn-gold btn-red" onclick="admDecide('${escapeAttr(p.id)}', 'rejected')"><i class="fa-solid fa-ban"></i> Tushmadi</button>
      </div>
    </div>`;
  }).join("");
}

function admSaveCard() {
  run(async () => {
    await api("PUT", "/api/admin/card", {
      card_number: $("admCardNum").value.trim(),
      card_owner: $("admCardOwner").value.trim()
    });
    await refresh();
    admToast("Karta saqlandi, mijozlarga ko'rinadi");
  });
}

function admDecide(id, status) {
  run(async () => {
    await api("PATCH", "/api/admin/payments/" + encodeURIComponent(id), { status });
    await refresh();
    admToast(status === "approved" ? "To'lov tasdiqlandi" : "To'lov rad etildi");
  });
}

/* ---------- 4. Narxlar ---------- */
let admPriceDraft = [], admPriceDirty = false;
function admSyncDraft() {
  admPriceDraft = admPriceDraft.map((r, i) => {
    const t = $("prT" + i), p = $("prP" + i), n = $("prN" + i);
    return t ? { id: r.id, title: t.value, price: p.value, note: n ? n.value : "" } : r;
  });
}
function admRenderPrices() {
  if (!$("admPrices")) return;
  if (admPriceDirty) admSyncDraft();
  else admPriceDraft = JSON.parse(JSON.stringify(D.prices || []));
  $("admPrices").innerHTML = admPriceDraft.length
    ? admPriceDraft.map((r, i) => `
      <div class="adm-item">
        <input type="text" class="blue-input" id="prT${i}" placeholder="Nomi" value="${escapeAttr(r.title)}" />
        <input type="text" class="blue-input" id="prP${i}" placeholder="Narxi" value="${escapeAttr(r.price)}" />
        <input type="text" class="blue-input" id="prN${i}" placeholder="Izoh" value="${escapeAttr(r.note || "")}" />
        <button type="button" class="btn-danger-sm" onclick="admPriceDel(${i})">O'chirish</button>
      </div>`).join("")
    : `<div class="adm-empty">Narxlar bo'limi hozircha faol emas</div>`;
}
function admPriceAdd() {
  admSyncDraft();
  admPriceDraft.push({ id: Date.now(), title: "", price: "", note: "" });
  admPriceDirty = true;
  admRenderPrices();
}
function admPriceDel(i) {
  admSyncDraft();
  admPriceDraft.splice(i, 1);
  admPriceDirty = true;
  admRenderPrices();
}
function admPriceSave() {
  admToast("Narxlar backendda hali ulanmagan");
}

/* ---------- 5. Parol so'rovlari ---------- */
function admRenderPass() {
  const dot = $("admPassDot");
  if (dot) dot.classList.add("hidden");
  const box = $("admPassList");
  if (!box) return;
  box.innerHTML = `<div class="adm-empty">Parol so'rovlari bo'limi hozircha faol emas</div>`;
}

function admSetPass() {
  admToast("Parol tiklash backendda hali ulanmagan");
}

function admDelReset() {
  admToast("So'rov o'chirish backendda hali ulanmagan");
}

/* ---------- Boshlash ---------- */
(async function init() {
  if (!adminToken) {
    authed = false;
    admShowState();
    return;
  }
  try {
    const raw = await api("GET", "/api/admin/dashboard");
    D = normalizeDashboard(raw);
    authed = true;
    admShowState();
    await refresh(true);
  } catch (e) {
    authed = false;
    setToken("");
    admShowState();
  }
})();
window.addEventListener("focus", () => {
  if (authed) refresh(true);
});
