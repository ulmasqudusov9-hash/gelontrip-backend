"use strict";
/* Gilontrip: mijozlar sahifasi. Hamma ma'lumot serverdan (API) olinadi, brauzerda faqat ko'rinish. */

let me = null;            // kirgan mijoz: {name, login, no, phone, role, card, prices}
let listings = [];        // serverdan kelgan e'lonlar
let currentCategory = "barchasi";
let imageData = "";       // yuklanayotgan rasm (data URL)
let heartbeatTimer = null;

/* ---------- Yordamchilar ---------- */
function escapeHtml(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function escapeAttr(s) { return escapeHtml(s).replace(/'/g, "&#39;"); }
const $ = id => document.getElementById(id);

async function api(method, url, body) {
  const opt = { method, credentials: "same-origin", headers: {} };
  if (body !== undefined) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
  let r;
  try { r = await fetch(url, opt); } catch (e) { const err = new Error("Internet bilan aloqa yo'q. Qayta urinib ko'ring."); err.network = true; throw err; }
  let data = {};
  try { data = await r.json(); } catch (e) {}
  if (!r.ok) { const err = new Error(data.error || "Xatolik yuz berdi."); err.status = r.status; err.code = data.code; throw err; }
  return data;
}

function toast(msg) {
  const old = $("toastMsg"); if (old) old.remove();
  const t = document.createElement("div");
  t.id = "toastMsg"; t.className = "toast-msg"; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2400);
}

function busy(btn, on) { if (btn) btn.disabled = !!on; }

/* ---------- Xabarnoma (kirish oynasi) ---------- */
function showAuthNotice(message, type, suggestedLogin) {
  const box = $("authNoticeBox");
  box.className = "auth-notice" + (type === "error" ? " error" : "");
  let html = `<div>${escapeHtml(message)}</div>`;
  if (suggestedLogin) {
    html += `<button type="button" class="auth-notice-action" onclick="moveToRegister('${escapeAttr(suggestedLogin)}')">
      <i class="fa-solid fa-user-plus"></i> "${escapeHtml(suggestedLogin)}" bilan ro'yxatdan o'tish</button>`;
  }
  box.innerHTML = html;
  box.classList.remove("hidden");
}
function clearAuthNotice() { const b = $("authNoticeBox"); b.classList.add("hidden"); b.innerHTML = ""; }
function moveToRegister(loginVal) {
  setEntryMode("register");
  $("entryRegLogin").value = loginVal;
  clearAuthNotice();
  $("entryRegName").focus();
}

/* ---------- Kirish / ro'yxatdan o'tish ---------- */
function setEntryMode(mode) {
  clearAuthNotice();
  $("entryForgotForm").classList.add("hidden");
  const isLogin = mode === "login";
  $("modeLoginBtn").classList.toggle("active", isLogin);
  $("modeRegBtn").classList.toggle("active", !isLogin);
  $("entryLoginForm").classList.toggle("hidden", !isLogin);
  $("entryRegForm").classList.toggle("hidden", isLogin);
}

function togglePw(id, btn) {
  const inp = $(id), show = inp.type === "password";
  inp.type = show ? "text" : "password";
  btn.innerHTML = show ? '<i class="fa-regular fa-eye-slash"></i>' : '<i class="fa-regular fa-eye"></i>';
  btn.setAttribute("aria-label", show ? "Parolni yashirish" : "Parolni ko'rsatish");
}

async function submitEntryLogin(e) {
  e.preventDefault();
  clearAuthNotice();
  const btn = e.submitter || e.target.querySelector("button[type=submit]");
  const raw = $("entryLoginUser").value.trim();
  busy(btn, true);
  try {
    me = await api("POST", "/api/login", { login: raw, password: $("entryLoginPass").value });
    $("entryLoginPass").value = "";
    await enterApp();
  } catch (err) {
    if (err.code === "no_account") showAuthNotice(err.message, "warn", raw);
    else showAuthNotice(err.message, "error");
  } finally { busy(btn, false); }
}

async function submitEntryRegister(e) {
  e.preventDefault();
  clearAuthNotice();
  const btn = e.submitter || e.target.querySelector("button[type=submit]");
  busy(btn, true);
  try {
    me = await api("POST", "/api/register", { name: $("entryRegName").value, login: $("entryRegLogin").value, password: $("entryRegPass").value });
    ["entryRegName", "entryRegLogin", "entryRegPass"].forEach(id => $(id).value = "");
    await enterApp();
  } catch (err) { showAuthNotice(err.message, "error"); } finally { busy(btn, false); }
}

async function logoutClient() {
  try { await api("POST", "/api/logout"); } catch (e) {}
  leaveApp();
  setEntryMode("login");
}

/* ---------- Parolni unutdingizmi ---------- */
function openForgot() {
  clearAuthNotice();
  const l = $("entryLoginUser").value.trim();
  $("entryLoginForm").classList.add("hidden");
  $("entryRegForm").classList.add("hidden");
  $("entryForgotForm").classList.remove("hidden");
  if (l) $("forgotLogin").value = l;
}
async function submitForgot(e) {
  e.preventDefault();
  const btn = e.submitter || e.target.querySelector("button[type=submit]");
  busy(btn, true);
  try {
    await api("POST", "/api/forgot", { login: $("forgotLogin").value, phone: $("forgotPhone").value });
    $("forgotPhone").value = "";
    showAuthNotice("So'rov adminga yuborildi. Admin parolni o'zgartirib, yangi parolni telefon orqali aytadi.", "warn");
  } catch (err) { showAuthNotice(err.message, "error"); } finally { busy(btn, false); }
}

/* ---------- Ilovaga kirish / chiqish ---------- */
async function enterApp() {
  $("entryGate").classList.add("hidden");
  $("appShell").classList.add("unlocked");
  document.body.classList.add("in-app");
  applyMe();
  $("payName").value = me.name;
  switchTab("tabListings", $("bNavHome"));
  await loadListings();
  clearInterval(heartbeatTimer);
  heartbeatTimer = setInterval(heartbeat, 8000);
}
function leaveApp() {
  clearInterval(heartbeatTimer);
  me = null; listings = [];
  $("entryGate").classList.remove("hidden");
  $("appShell").classList.remove("unlocked");
  document.body.classList.remove("in-app");
  $("entryLoginPass").value = "";
  toggleDrawer(false);
}
function forceLogout(message) {
  leaveApp();
  setEntryMode("login");
  showAuthNotice(message, "error");
}
function applyMe() {
  $("drawerClientName").textContent = me.name;
  $("drawerRole").innerHTML = roleBadge(me.role);
  const c = me.card || {};
  $("displayCardNum").textContent = c.number || "Admin hali karta kiritmagan";
  $("displayCardOwner").textContent = c.owner || "";
  if (!$("tabPrices").classList.contains("hidden")) renderPrices();
  if (!$("tabSettings").classList.contains("hidden")) renderSettings();
}
function roleBadge(role) {
  return role === "provider" ? `<span class="pill ok">E'lon beruvchi</span>` : `<span class="pill cat">Turist</span>`;
}
async function heartbeat() {
  if (!me) return;
  try { me = await api("GET", "/api/me"); applyMe(); }
  catch (err) { if (err.status === 401 || err.status === 403) forceLogout(err.message); }
}

/* ---------- Menyu va tablar ---------- */
function toggleDrawer(open) {
  $("drawerOverlay").classList.toggle("active", open);
  $("drawerMenu").classList.toggle("active", open);
}
const CLIENT_TABS = ["tabListings", "tabPayment", "tabPrices", "tabSettings"];
function switchTab(tabId, btn) {
  CLIENT_TABS.forEach(id => { const el = $(id); if (el) el.classList.toggle("hidden", id !== tabId); });
  if (btn) { document.querySelectorAll(".bar-item").forEach(b => b.classList.remove("active")); btn.classList.add("active"); }
  if (tabId === "tabPrices") renderPrices();
  if (tabId === "tabSettings") renderSettings();
  if (tabId === "tabListings" && me) loadListings();
  window.scrollTo(0, 0);
}
function selectDrawerCategory(cat, btn) {
  currentCategory = cat;
  document.querySelectorAll(".drawer-item").forEach(i => i.classList.remove("active"));
  if (btn) btn.classList.add("active");
  toggleDrawer(false);
  switchTab("tabListings", $("bNavHome"));
  renderListings();
}
function selectDrawerTab(tabId, btn) {
  document.querySelectorAll(".drawer-item").forEach(i => i.classList.remove("active"));
  if (btn) btn.classList.add("active");
  toggleDrawer(false);
  switchTab(tabId, $("bNavPay"));
}
function openExtraTab(tabId, btn) {
  document.querySelectorAll(".drawer-item").forEach(i => i.classList.remove("active"));
  if (btn) btn.classList.add("active");
  document.querySelectorAll(".bar-item").forEach(b => b.classList.remove("active"));
  toggleDrawer(false);
  switchTab(tabId, null);
}

/* ---------- E'lonlar ---------- */
async function loadListings() {
  try { listings = await api("GET", "/api/listings"); renderListings(); }
  catch (err) { if (err.status === 401 || err.status === 403) forceLogout(err.message); }
}

function renderListings() {
  const container = $("listingsContainer");
  const query = ($("searchInput").value || "").toLowerCase().trim();
  const filtered = listings.filter(item => {
    const matchCat = currentCategory === "barchasi" || item.category === currentCategory;
    const matchQuery = !query || item.title.toLowerCase().includes(query) || item.desc.toLowerCase().includes(query);
    return matchCat && matchQuery;
  });
  if (!filtered.length) {
    container.innerHTML = `
      <div class="client-card-box" style="text-align:center; padding:2.2rem 1rem;">
        <i class="fa-solid fa-folder-open" style="font-size:2.2rem; color:var(--blue-accent); margin-bottom:8px;"></i>
        <h4 style="color:#ffffff; margin-bottom:6px;">E'lonlar topilmadi</h4>
        <p style="font-size:0.8rem; color:var(--blue-muted); margin-bottom:14px;">Birinchi bo'lib rasm bilan e'lon qo'shing</p>
        <button type="button" class="btn-gold" onclick="openAddModal()"><i class="fa-solid fa-plus-circle"></i> E'lon qo'shish</button>
      </div>`;
    return;
  }
  container.innerHTML = filtered.map(item => `
    <article class="app-card">
      <div class="app-card-img">
        ${item.hasImage ? `<img src="/api/listings/${item.id}/image" alt="${escapeAttr(item.title)}" loading="lazy" />` : `<div style="display:flex; align-items:center; justify-content:center; height:100%; color:var(--blue-muted); font-size:2rem;"><i class="fa-solid fa-image"></i></div>`}
        <span class="cat-badge">${escapeHtml(item.category.toUpperCase())}</span>
      </div>
      <div class="app-card-body">
        <h3 class="app-card-title">${escapeHtml(item.title)}</h3>
        <p class="app-card-desc">${escapeHtml(item.desc)}</p>
        <div class="app-card-author"><i class="fa-solid fa-user"></i> ${escapeHtml(item.author)}</div>
        <div class="app-card-foot">
          <span class="price-tag">${escapeHtml(item.price)}</span>
          <button type="button" class="btn-blue" style="width:auto; min-height:36px; padding:4px 12px; font-size:0.76rem;" onclick="showContactInfo(${item.id})">Bog'lanish</button>
        </div>
      </div>
    </article>`).join("");
}

function showContactInfo(id) {
  const item = listings.find(x => x.id === id); if (!item) return;
  const old = $("contactToast"); if (old) old.remove();
  const toastEl = document.createElement("div");
  toastEl.id = "contactToast";
  toastEl.style.cssText = "position:fixed;bottom:76px;left:1rem;right:1rem;z-index:550;background:#0c214d;border:1px solid #38bdf8;color:#fff;padding:10px 14px;border-radius:10px;font-size:0.82rem;display:flex;justify-content:space-between;align-items:center;gap:10px;";
  toastEl.innerHTML = `<span><i class="fa-solid fa-phone" style="color:#38bdf8;"></i> Aloqa: <strong>${escapeHtml(item.author)}</strong>${item.authorPhone ? ` · <span style="user-select:text;">${escapeHtml(item.authorPhone)}</span>` : ""}</span><button type="button" style="background:none;border:none;color:#93c5fd;font-weight:800;cursor:pointer;" onclick="this.parentElement.remove()">Yopish</button>`;
  document.body.appendChild(toastEl);
}

/* ---------- E'lon qo'shish ---------- */
function handleImageSelect(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function (e) {
    const img = new Image();
    img.onload = function () {
      // rasmni kichraytiramiz (server va telefon uchun yengil bo'lsin)
      const max = 1200, k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      imageData = c.toDataURL("image/jpeg", 0.8);
      $("imagePreview").src = imageData;
      $("uploadBox").style.display = "none";
      $("previewContainer").style.display = "block";
    };
    img.onerror = () => toast("Rasmni o'qib bo'lmadi. Boshqa rasm tanlang.");
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}
function removeSelectedImage() {
  imageData = "";
  $("postImageFile").value = "";
  $("uploadBox").style.display = "block";
  $("previewContainer").style.display = "none";
}
function openAddModal() { $("addModal").classList.add("open"); }
function closeAddModal() { $("addModal").classList.remove("open"); }

async function saveNewListing(e) {
  e.preventDefault();
  const btn = e.submitter || e.target.querySelector("button[type=submit]");
  busy(btn, true);
  try {
    await api("POST", "/api/listings", {
      category: $("postCat").value, title: $("postTitle").value, price: $("postPrice").value,
      desc: $("postDesc").value, image: imageData
    });
    closeAddModal(); removeSelectedImage();
    $("postTitle").value = ""; $("postPrice").value = ""; $("postDesc").value = "";
    toast("E'lon joylashtirildi");
    await loadListings();
    me = await api("GET", "/api/me"); applyMe();
  } catch (err) {
    if (err.status === 401 || err.status === 403) forceLogout(err.message); else toast(err.message);
  } finally { busy(btn, false); }
}

/* ---------- To'lov ---------- */
async function submitPayment(e) {
  e.preventDefault();
  const btn = e.submitter || e.target.querySelector("button[type=submit]");
  busy(btn, true);
  try {
    await api("POST", "/api/payments", { payerName: $("payName").value, phone: $("payPhone").value });
    $("payPhone").value = "";
    toast("To'lov so'rovi adminga yuborildi");
  } catch (err) { toast(err.message); } finally { busy(btn, false); }
}

/* ---------- Narxlar va Sozlamalar ---------- */
function renderPrices() {
  const list = (me && me.prices) || [];
  $("pricesList").innerHTML = list.length ? list.map(p => `
    <div class="price-card">
      <div class="price-card-top"><h4>${escapeHtml(p.title)}</h4><b>${escapeHtml(p.price)}</b></div>
      ${p.note ? `<p>${escapeHtml(p.note)}</p>` : ""}
    </div>`).join("") : `<div class="empty-note">Narxlar hali kiritilmagan</div>`;
}
function renderSettings() {
  if (!me) return;
  $("setInfo").innerHTML = `
    <div class="set-row"><span>Raqami (№)</span><b>${me.no}</b></div>
    <div class="set-row"><span>Ism familya</span><b>${escapeHtml(me.name)}</b></div>
    <div class="set-row"><span>Login</span><b>${escapeHtml(me.login)}</b></div>
    <div class="set-row"><span>Telefon raqami</span><b>${me.phone ? escapeHtml(me.phone) : "kiritilmagan"}</b></div>
    <div class="set-row"><span>Holati</span><b>${roleBadge(me.role)}</b></div>`;
  const ph = $("setPhone");
  if (document.activeElement !== ph) ph.value = me.phone || "";
}
async function saveMyPhone(e) {
  e.preventDefault();
  try { me = await api("POST", "/api/me/phone", { phone: $("setPhone").value }); renderSettings(); toast("Telefon raqami saqlandi"); }
  catch (err) { toast(err.message); }
}
async function changeMyPass(e) {
  e.preventDefault();
  try {
    await api("POST", "/api/me/password", { oldPassword: $("setOldPass").value, newPassword: $("setNewPass").value });
    $("setOldPass").value = ""; $("setNewPass").value = "";
    toast("Parol o'zgartirildi");
  } catch (err) { toast(err.message); }
}

/* ---------- Qo'shimcha elementlar (forma, menyu, bo'limlar) ---------- */
function injectExtras() {
  $("entryLoginForm").insertAdjacentHTML("beforeend", `<button type="button" class="link-btn" onclick="openForgot()">Parolni unutdingizmi?</button>`);
  $("entryRegForm").insertAdjacentHTML("afterend", `
    <form id="entryForgotForm" class="hidden" onsubmit="submitForgot(event)">
      <p class="forgot-help">Loginingiz va telefon raqamingizni yozing. So'rov adminga boradi, admin parolni o'zgartirib, yangi parolni sizga aytadi.</p>
      <div class="field"><i class="fa-solid fa-user lead"></i><input type="text" id="forgotLogin" class="blue-input" placeholder="Login" oninput="clearAuthNotice()" required /></div>
      <div class="field"><i class="fa-solid fa-phone lead"></i><input type="tel" id="forgotPhone" class="blue-input" placeholder="+998 90 123 45 67" required /></div>
      <button type="submit" class="btn-gold" style="margin-top:6px;"><i class="fa-solid fa-paper-plane"></i> Adminga yuborish</button>
      <button type="button" class="link-btn" onclick="setEntryMode('login')">Kirishga qaytish</button>
    </form>`);
  $("drawerClientName").insertAdjacentHTML("afterend", `<div id="drawerRole" style="margin-top:6px;"></div>`);
  $("drawerMenu").insertAdjacentHTML("beforeend", `
    <button class="drawer-item" onclick="openExtraTab('tabPrices', this)"><i class="fa-solid fa-tags" style="color:var(--gold-accent);"></i> Platforma narxlari</button>
    <div class="drawer-spacer"></div>
    <button class="drawer-item" onclick="openExtraTab('tabSettings', this)"><i class="fa-solid fa-gear" style="color:var(--blue-accent);"></i> Sozlamalar</button>`);
  document.querySelector(".app-main").insertAdjacentHTML("beforeend", `
    <section id="tabPrices" class="hidden">
      <div class="client-card-box">
        <h3 style="color:#fff; font-size:1.1rem; margin-bottom:6px;">Platformadan foydalanish narxlari</h3>
        <p style="font-size:0.82rem; color:var(--blue-muted);">Tanlagan tarifingiz uchun to'lovni "To'lov" bo'limidagi admin kartasiga o'tkazing.</p>
      </div>
      <div id="pricesList"></div>
      <button type="button" class="btn-gold" onclick="switchTab('tabPayment', document.getElementById('bNavPay'))"><i class="fa-solid fa-credit-card"></i> To'lov qilish</button>
    </section>
    <section id="tabSettings" class="hidden">
      <div class="client-card-box">
        <h3 style="color:#fff; font-size:1.1rem; margin-bottom:6px;">Sozlamalar</h3>
        <div id="setInfo"></div>
      </div>
      <form class="client-card-box" onsubmit="saveMyPhone(event)">
        <h4 style="color:#fff; margin-bottom:10px;">Telefon raqami</h4>
        <input type="tel" id="setPhone" class="blue-input" placeholder="+998 90 123 45 67" />
        <button type="submit" class="btn-blue"><i class="fa-solid fa-floppy-disk"></i> Saqlash</button>
      </form>
      <form class="client-card-box" onsubmit="changeMyPass(event)">
        <h4 style="color:#fff; margin-bottom:10px;">Parolni o'zgartirish</h4>
        <input type="password" id="setOldPass" class="blue-input" placeholder="Eski parol" autocomplete="current-password" required />
        <input type="password" id="setNewPass" class="blue-input" placeholder="Yangi parol" autocomplete="new-password" required />
        <button type="submit" class="btn-blue"><i class="fa-solid fa-key"></i> Parolni yangilash</button>
      </form>
    </section>`);
}

/* ---------- Ishga tushirish ---------- */
(async function init() {
  injectExtras();
  try { me = await api("GET", "/api/me"); await enterApp(); }
  catch (err) {
    $("entryGate").classList.remove("hidden");
    if (err.status === 403) showAuthNotice(err.message, "error");
  }
})();
document.addEventListener("visibilitychange", () => { if (!document.hidden) heartbeat(); });
setInterval(() => { if (me) loadListings(); }, 30000);
