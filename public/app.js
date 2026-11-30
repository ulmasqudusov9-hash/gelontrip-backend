const API_BASE = "https://gelontrip-backend.onrender.com/api";
const CLIENT_KEY = "gilontrip_client_session_v1";

let currentCategory = "barchasi";
let base64Image = "";
let currentClient = JSON.parse(localStorage.getItem(CLIENT_KEY)) || null;
let adminToken = "";

let listings = [];
let payments = [];
let registeredUsers = [];
let cardInfo = {
  number: "8600 5544 3322 1100",
  owner: "Norboyev Nazarbek"
};
let ledger = [];

function showAuthNotice(message, type = "warn", suggestedLogin = "") {
  const box = document.getElementById("authNoticeBox");
  if (!box) return;
  box.className = "auth-notice" + (type === "error" ? " error" : "");
  let html = `<div>${escapeHtml(message)}</div>`;
  if (suggestedLogin) {
    html += `<button type="button" class="auth-notice-action" onclick="moveToRegister('${escapeAttr(suggestedLogin)}')"><i class="fa-solid fa-user-plus"></i> "${escapeHtml(suggestedLogin)}" bilan ro'yxatdan o'tish</button>`;
  }
  box.innerHTML = html;
  box.classList.remove("hidden");
}

function clearAuthNotice() {
  const box = document.getElementById("authNoticeBox");
  if (!box) return;
  box.classList.add("hidden");
  box.innerHTML = "";
}

function moveToRegister(loginVal) {
  setEntryMode("register");
  document.getElementById("entryRegLogin").value = loginVal;
  clearAuthNotice();
  document.getElementById("entryRegName").focus();
}

function syncGate() {
  const gate = document.getElementById("entryGate");
  const shell = document.getElementById("appShell");
  if (currentClient) {
    gate.classList.add("hidden");
    shell.classList.add("unlocked");
    document.getElementById("drawerClientName").textContent = currentClient.name;
  } else {
    gate.classList.remove("hidden");
    shell.classList.remove("unlocked");
  }
  renderCardDetails();
}

function renderCardDetails() {
  document.getElementById("displayCardNum").textContent = cardInfo.number;
  document.getElementById("displayCardOwner").textContent = cardInfo.owner;
}

async function fetchPublicCard() {
  try {
    const res = await fetch(`${API_BASE}/settings/card`);
    const data = await res.json();
    if (res.ok && data.card) {
      cardInfo = {
        number: data.card.card_number || cardInfo.number,
        owner: data.card.card_owner || cardInfo.owner
      };
      renderCardDetails();
    }
  } catch {
    renderCardDetails();
  }
}

function setEntryMode(mode) {
  clearAuthNotice();
  const isLogin = mode === "login";
  document.getElementById("modeLoginBtn").classList.toggle("active", isLogin);
  document.getElementById("modeRegBtn").classList.toggle("active", !isLogin);
  document.getElementById("entryLoginForm").classList.toggle("hidden", !isLogin);
  document.getElementById("entryRegForm").classList.toggle("hidden", isLogin);
}

async function submitEntryLogin(e) {
  e.preventDefault();
  clearAuthNotice();
  const rawLogin = document.getElementById("entryLoginUser").value.trim();
  const passVal = document.getElementById("entryLoginPass").value;
  if (!rawLogin || !passVal) return;

  try {
    // 1. Avval admin login/parol ekanligini tekshiramiz
    const adminRes = await fetch(`${API_BASE}/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login: rawLogin, password: passVal })
    });

    if (adminRes.ok) {
      const adminData = await adminRes.json();
      if (adminData.token) {
        adminToken = adminData.token;
        document.getElementById("entryLoginPass").value = "";
        const gate = document.getElementById("entryGate");
        if (gate) gate.classList.add("hidden");
        const adminModal = document.getElementById("adminModal");
        if (adminModal) {
          adminModal.classList.add("open");
          const loginStep = document.getElementById("adminLoginStep");
          const areaStep = document.getElementById("adminAreaStep");
          if (loginStep) loginStep.classList.add("hidden");
          if (areaStep) areaStep.classList.remove("hidden");
          await loadAdminDashboard();
        } else {
          window.location.href = "/admin.html";
        }
        return;
      }
    }

    // 2. Admin bo'lmasa, oddiy mijoz sifatida kiramiz
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login: rawLogin, password: passVal })
    });
    const data = await res.json();

    if (!res.ok || !data.user) {
      const notFound = res.status === 404;
      showAuthNotice(data.error || "Kirishda xatolik", notFound ? "warn" : "error", notFound ? rawLogin : "");
      return;
    }

    currentClient = {
      id: data.user.id,
      name: data.user.full_name,
      login: data.user.login
    };
    localStorage.setItem(CLIENT_KEY, JSON.stringify(currentClient));
    document.getElementById("entryLoginPass").value = "";
    syncGate();
    await fetchListings();
  } catch {
    showAuthNotice("Serverga ulanib bo'lmadi. Internet yoki Render serverini tekshiring.", "error");
  }
}

async function submitEntryRegister(e) {
  e.preventDefault();
  clearAuthNotice();
  const fullName = document.getElementById("entryRegName").value.trim();
  const loginRaw = document.getElementById("entryRegLogin").value.trim();
  const passVal = document.getElementById("entryRegPass").value;
  if (!fullName || !loginRaw || !passVal) return;

  try {
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName, login: loginRaw, password: passVal })
    });
    const data = await res.json();

    if (!res.ok || !data.user) {
      showAuthNotice(data.error || "Ro'yxatdan o'tishda xatolik", "error");
      return;
    }

    currentClient = {
      id: data.user.id,
      name: data.user.full_name,
      login: data.user.login
    };
    localStorage.setItem(CLIENT_KEY, JSON.stringify(currentClient));
    document.getElementById("entryRegName").value = "";
    document.getElementById("entryRegLogin").value = "";
    document.getElementById("entryRegPass").value = "";
    syncGate();
    await fetchListings();
    if (adminToken) await loadAdminDashboard();
  } catch {
    showAuthNotice("Serverga ulanib bo'lmadi.", "error");
  }
}

function logoutClient() {
  currentClient = null;
  localStorage.removeItem(CLIENT_KEY);
  document.getElementById("entryLoginPass").value = "";
  document.getElementById("entryRegPass").value = "";
  clearAuthNotice();
  syncGate();
}

function toggleDrawer(open) {
  document.getElementById("drawerOverlay").classList.toggle("active", open);
  document.getElementById("drawerMenu").classList.toggle("active", open);
}

function selectDrawerCategory(cat, btn) {
  currentCategory = cat;
  document.querySelectorAll(".drawer-item").forEach(i => i.classList.remove("active"));
  if (btn) btn.classList.add("active");
  toggleDrawer(false);
  switchTab("tabListings", document.getElementById("bNavHome"));
  renderListings();
}

function selectDrawerTab(tabId, btn) {
  document.querySelectorAll(".drawer-item").forEach(i => i.classList.remove("active"));
  if (btn) btn.classList.add("active");
  toggleDrawer(false);
  switchTab(tabId, document.getElementById("bNavPay"));
}

function switchTab(tabId, btn) {
  ["tabListings", "tabPayment"].forEach(id => {
    document.getElementById(id).classList.toggle("hidden", id !== tabId);
  });
  if (btn) {
    document.querySelectorAll(".bar-item").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
  }
}

function handleImageSelect(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(e) {
    base64Image = e.target.result;
    document.getElementById("imagePreview").src = base64Image;
    document.getElementById("uploadBox").style.display = "none";
    document.getElementById("previewContainer").style.display = "block";
  };
  reader.readAsDataURL(file);
}

function removeSelectedImage() {
  base64Image = "";
  document.getElementById("postImageFile").value = "";
  document.getElementById("uploadBox").style.display = "block";
  document.getElementById("previewContainer").style.display = "none";
}

function openAddModal() {
  document.getElementById("addModal").classList.add("open");
}

function closeAddModal() {
  document.getElementById("addModal").classList.remove("open");
}

async function fetchListings() {
  try {
    const res = await fetch(`${API_BASE}/listings`);
    const data = await res.json();
    if (res.ok && Array.isArray(data.listings)) {
      listings = data.listings.map(item => ({
        id: item.id,
        category: item.category,
        title: item.title,
        price: item.price,
        desc: item.description,
        author: item.author_name,
        image: item.image_url || ""
      }));
      renderListings();
    }
  } catch {
    renderListings();
  }
}

async function saveNewListing(e) {
  e.preventDefault();
  const category = document.getElementById("postCat").value;
  const title = document.getElementById("postTitle").value.trim();
  const price = document.getElementById("postPrice").value.trim();
  const desc = document.getElementById("postDesc").value.trim();
  const authorName = currentClient ? currentClient.name : "Mijoz";

  try {
    const res = await fetch(`${API_BASE}/listings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        category,
        title,
        price,
        description: desc,
        author_name: authorName,
        image_url: base64Image || ""
      })
    });
    const data = await res.json();
    if (!res.ok) return;

    closeAddModal();
    removeSelectedImage();
    document.getElementById("postTitle").value = "";
    document.getElementById("postPrice").value = "";
    document.getElementById("postDesc").value = "";
    await fetchListings();
    if (adminToken) await loadAdminDashboard();
  } catch {
    // xato yuz bersa modal yopilmaydi
  }
}

function renderListings() {
  const container = document.getElementById("listingsContainer");
  const query = (document.getElementById("searchInput").value || "").toLowerCase().trim();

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
        <button type="button" class="btn-gold" onclick="openAddModal()">
          <i class="fa-solid fa-plus-circle"></i> E'lon qo'shish
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(item => `
    <article class="app-card">
      <div class="app-card-img">
        ${item.image ? `<img src="${item.image}" alt="${escapeHtml(item.title)}" />` : `<div style="display:flex; align-items:center; justify-content:center; height:100%; color:var(--blue-muted); font-size:2rem;"><i class="fa-solid fa-image"></i></div>`}
        <span class="cat-badge">${escapeHtml(item.category.toUpperCase())}</span>
      </div>
      <div class="app-card-body">
        <h3 class="app-card-title">${escapeHtml(item.title)}</h3>
        <p class="app-card-desc">${escapeHtml(item.desc)}</p>
        <div class="app-card-author"><i class="fa-solid fa-user"></i> ${escapeHtml(item.author)}</div>
        <div class="app-card-foot">
          <span class="price-tag">${escapeHtml(item.price)}</span>
          <button type="button" class="btn-blue" style="width:auto; min-height:36px; padding:4px 12px; font-size:0.76rem;" onclick="showContactInfo('${escapeAttr(item.author)}')">Bog'lanish</button>
        </div>
      </div>
    </article>
  `).join("");
}

function showContactInfo(author) {
  const existing = document.getElementById("contactToast");
  if (existing) existing.remove();
  const toast = document.createElement("div");
  toast.id = "contactToast";
  toast.style.cssText = "position:fixed;bottom:76px;left:1rem;right:1rem;z-index:550;background:#0c214d;border:1px solid #38bdf8;color:#fff;padding:10px 14px;border-radius:10px;font-size:0.82rem;display:flex;justify-content:space-between;align-items:center;";
  toast.innerHTML = `<span><i class="fa-solid fa-phone" style="color:#38bdf8;"></i> Aloqa: <strong>${escapeHtml(author)}</strong></span><button type="button" style="background:none;border:none;color:#93c5fd;font-weight:800;cursor:pointer;" onclick="this.parentElement.remove()">Yopish</button>`;
  document.body.appendChild(toast);
}

async function submitPayment(e) {
  e.preventDefault();
  const payerName = document.getElementById("payName").value.trim();
  const phone = document.getElementById("payPhone").value.trim();
  if (!payerName || !phone) return;

  try {
    const res = await fetch(`${API_BASE}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payer_name: payerName, phone })
    });
    if (!res.ok) return;
    document.getElementById("payName").value = "";
    document.getElementById("payPhone").value = "";
    if (adminToken) await loadAdminDashboard();
  } catch {
    // xato
  }
}

/* ADMIN PANEL BO'LIMLARI */
function openAdminModal() {
  document.getElementById("adminModal").classList.add("open");
  if (adminToken) {
    document.getElementById("adminLoginStep").classList.add("hidden");
    document.getElementById("adminAreaStep").classList.remove("hidden");
    loadAdminDashboard();
  }
}

function closeAdminModal() {
  document.getElementById("adminModal").classList.remove("open");
}

async function verifyAdminLogin(e) {
  e.preventDefault();
  const login = document.getElementById("adminUserInput").value.trim();
  const pass = document.getElementById("adminPassInput").value;
  if (!login || !pass) return;

  try {
    const res = await fetch(`${API_BASE}/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login, password: pass })
    });
    const data = await res.json();

    if (!res.ok || !data.token) {
      return;
    }

    adminToken = data.token;
    document.getElementById("adminPassInput").value = "";
    document.getElementById("adminLoginStep").classList.add("hidden");
    document.getElementById("adminAreaStep").classList.remove("hidden");
    await loadAdminDashboard();
  } catch {
    // xato
  }
}

function lockAdminModal() {
  adminToken = "";
  document.getElementById("adminUserInput").value = "";
  document.getElementById("adminPassInput").value = "";
  document.getElementById("adminAreaStep").classList.add("hidden");
  document.getElementById("adminLoginStep").classList.remove("hidden");
}

async function loadAdminDashboard() {
  if (!adminToken) return;
  try {
    const res = await fetch(`${API_BASE}/admin/dashboard`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    if (res.status === 401) {
      lockAdminModal();
      return;
    }
    const data = await res.json();
    if (!res.ok) return;

    registeredUsers = (data.users || []).map(u => ({
      id: u.id,
      name: u.full_name,
      paid: Boolean(u.paid),
      blocked: Boolean(u.blocked)
    }));

    payments = (data.payments || []).map(p => ({
      id: p.id,
      payerName: p.payer_name,
      phone: p.phone,
      status: p.status
    }));

    ledger = (data.ledger || []).map(item => ({
      id: item.id,
      title: item.title,
      amount: item.amount,
      type: item.entry_type
    }));

    if (data.card) {
      cardInfo = {
        number: data.card.card_number || cardInfo.number,
        owner: data.card.card_owner || cardInfo.owner
      };
      document.getElementById("adminCardNumInput").value = cardInfo.number;
      document.getElementById("adminCardOwnerInput").value = cardInfo.owner;
      renderCardDetails();
    }

    renderAdminTables();
  } catch {
    // xato
  }
}

async function saveAdminCardDetails() {
  if (!adminToken) return;
  const num = document.getElementById("adminCardNumInput").value.trim();
  const owner = document.getElementById("adminCardOwnerInput").value.trim();
  if (!num || !owner) return;

  try {
    const res = await fetch(`${API_BASE}/admin/card`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ card_number: num, card_owner: owner })
    });
    const data = await res.json();
    if (res.ok && data.card) {
      cardInfo = { number: data.card.card_number, owner: data.card.card_owner };
      renderCardDetails();
    }
  } catch {
    // xato
  }
}

async function toggleBlockUser(idx) {
  if (!adminToken) return;
  const user = registeredUsers[idx];
  if (!user || !user.id) return;

  try {
    const res = await fetch(`${API_BASE}/admin/users/${user.id}/block`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ blocked: !user.blocked })
    });
    if (res.ok) await loadAdminDashboard();
  } catch {
    // xato
  }
}

async function addLedgerEntry() {
  if (!adminToken) return;
  const title = document.getElementById("ledgerTitle").value.trim();
  const amount = document.getElementById("ledgerAmount").value.trim();
  const type = document.getElementById("ledgerType").value;
  if (!title || !amount) return;

  try {
    const res = await fetch(`${API_BASE}/admin/ledger`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ title, amount: Number(amount), entry_type: type })
    });
    if (res.ok) {
      document.getElementById("ledgerTitle").value = "";
      document.getElementById("ledgerAmount").value = "";
      await loadAdminDashboard();
    }
  } catch {
    // xato
  }
}

async function decideAdminPayment(id, status) {
  if (!adminToken) return;
  try {
    const res = await fetch(`${API_BASE}/admin/payments/${id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ status })
    });
    if (res.ok) await loadAdminDashboard();
  } catch {
    // xato
  }
}

async function adminDeleteListing(id) {
  if (!adminToken) return;
  try {
    const res = await fetch(`${API_BASE}/admin/listings/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    if (res.ok) {
      await fetchListings();
      await loadAdminDashboard();
    }
  } catch {
    // xato
  }
}

function renderAdminTables() {
  const uBody = document.getElementById("adminUsersStatusBody");
  if (!registeredUsers.length) {
    uBody.innerHTML = `<tr><td colspan="3" style="text-align:center;">Foydalanuvchilar yo'q</td></tr>`;
  } else {
    uBody.innerHTML = registeredUsers.map((u, idx) => `
      <tr>
        <td>${escapeHtml(u.name)}</td>
        <td>${u.paid ? `<span style="color:var(--blue-accent);">To'langan</span>` : `<span style="color:var(--gold-accent);">To'lanmagan</span>`}</td>
        <td><button type="button" class="btn-danger-sm" onclick="toggleBlockUser(${idx})">${u.blocked ? "Tiklash" : "O'chirish (Yopish)"}</button></td>
      </tr>
    `).join("");
  }

  const lBody = document.getElementById("adminLedgerBody");
  if (!ledger.length) {
    lBody.innerHTML = `<tr><td colspan="3" style="text-align:center;">Daftarda yozuvlar yo'q</td></tr>`;
  } else {
    lBody.innerHTML = ledger.map(item => `
      <tr>
        <td>${escapeHtml(item.title)}</td>
        <td>${escapeHtml(item.amount)} UZS</td>
        <td><strong style="color:${item.type === "kirim" ? "var(--blue-accent)" : "var(--danger)"};">${escapeHtml(String(item.type || "").toUpperCase())}</strong></td>
      </tr>
    `).join("");
  }

  const pBody = document.getElementById("adminPaymentsBody");
  if (!payments.length) {
    pBody.innerHTML = `<tr><td colspan="4" style="text-align:center;">To'lovlar yo'q</td></tr>`;
  } else {
    pBody.innerHTML = payments.map(p => `
      <tr>
        <td>${escapeHtml(p.payerName)}</td>
        <td>${escapeHtml(p.phone)}</td>
        <td>${p.status === "approved" ? "1 oy ochiq" : p.status === "rejected" ? "Yo'q" : "Kutilmoqda"}</td>
        <td style="display:flex; gap:4px;">
          <button type="button" class="btn-approve-sm" onclick="decideAdminPayment('${escapeAttr(p.id)}', 'approved')">1 oy och</button>
          <button type="button" class="btn-danger-sm" onclick="decideAdminPayment('${escapeAttr(p.id)}', 'rejected')">Yo'q</button>
        </td>
      </tr>
    `).join("");
  }

  const listBody = document.getElementById("adminListingsBody");
  if (!listings.length) {
    listBody.innerHTML = `<tr><td colspan="3" style="text-align:center;">E'lonlar yo'q</td></tr>`;
  } else {
    listBody.innerHTML = listings.map(item => `
      <tr>
        <td>${escapeHtml(item.category)}</td>
        <td>${escapeHtml(item.title)}</td>
        <td><button type="button" class="btn-danger-sm" onclick="adminDeleteListing('${escapeAttr(item.id)}')">O'chirish</button></td>
      </tr>
    `).join("");
  }
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, "&#39;");
}

syncGate();
fetchPublicCard();
fetchListings();
