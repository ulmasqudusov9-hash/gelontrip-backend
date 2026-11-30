"use strict";
/* Gelontrip backend: Express + JSON fayl bazasi. Frontend fayllari ./public papkada turadi. */
const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, "data"));
const IMG_DIR = path.join(DATA_DIR, "img");
const DB_FILE = path.join(DATA_DIR, "db.json");
const ADMIN_LOGIN = process.env.ADMIN_LOGIN || "";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString("hex");
if (!process.env.SESSION_SECRET) console.warn("OGOHLANTIRISH: SESSION_SECRET berilmagan, qayta ishga tushganda hamma chiqib ketadi.");
if (!ADMIN_LOGIN || !ADMIN_PASSWORD) console.warn("OGOHLANTIRISH: ADMIN_LOGIN va ADMIN_PASSWORD berilmagan, admin kira olmaydi.");

/* ---------- Baza ---------- */
fs.mkdirSync(IMG_DIR, { recursive: true });
let db = { accounts: [], listings: [], payments: [], resets: [], card: { number: "", owner: "" }, prices: [], seq: { account: 0, listing: 0, payment: 0, reset: 0 } };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(DB_FILE, "utf8"))); } catch (e) {}
function save() { const tmp = DB_FILE + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, DB_FILE); }
const nid = k => ++db.seq[k];

/* ---------- Yordamchilar ---------- */
const fail = (status, message, code) => { const e = new Error(message); e.status = status; e.code = code; return e; };
const h = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res)).catch(next);
const norm = s => String(s || "").trim().toLowerCase();
const str = (s, max) => String(s == null ? "" : s).trim().slice(0, max);
const LOGIN_RE = /^[a-z0-9_.]{3,32}$/;
const PHONE_RE = /^[+\d\s()-]{7,20}$/;
const CATS = ["dacha", "taksi", "restoran", "turistik"];
const now = () => new Date().toISOString();

const hashPw = pw => { const salt = crypto.randomBytes(16); return salt.toString("hex") + ":" + crypto.scryptSync(pw, salt, 32).toString("hex"); };
const checkPw = (pw, stored) => {
  const [s, hx] = String(stored).split(":");
  const x = crypto.scryptSync(pw, Buffer.from(s, "hex"), 32);
  return crypto.timingSafeEqual(x, Buffer.from(hx, "hex"));
};
const sha = s => crypto.createHash("sha256").update(String(s)).digest();
const safeEq = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));

/* imzolangan token (cookie) */
const sign = v => crypto.createHmac("sha256", SECRET).update(v).digest("base64url");
function makeToken(kind, id, days) {
  const b = Buffer.from(`${kind}|${id}|${Date.now() + days * 864e5}`).toString("base64url");
  return b + "." + sign(b);
}
function readToken(tok) {
  if (!tok) return null;
  const [b, s] = tok.split(".");
  if (!b || !s) return null;
  const e = sign(b);
  if (e.length !== s.length || !crypto.timingSafeEqual(Buffer.from(e), Buffer.from(s))) return null;
  const [kind, id, exp] = Buffer.from(b, "base64url").toString().split("|");
  if (Number(exp) < Date.now()) return null;
  return { kind, id };
}
function getCookie(req, name) {
  const m = (req.headers.cookie || "").split(/;\s*/).find(c => c.startsWith(name + "="));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : "";
}
function setCookie(req, res, name, val, days) {
  res.append("Set-Cookie", `${name}=${encodeURIComponent(val)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(days * 86400)}${req.secure ? "; Secure" : ""}`);
}
const clearCookie = (res, name) => res.append("Set-Cookie", `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);

/* oddiy urinishlar chegarasi */
const hits = new Map();
function limit(key, max, ms) {
  const t = Date.now(), a = (hits.get(key) || []).filter(x => t - x < ms);
  if (a.length >= max) { hits.set(key, a); throw fail(429, "Juda ko'p urinish. Birozdan keyin qayta urinib ko'ring."); }
  a.push(t); hits.set(key, a);
}
setInterval(() => hits.clear(), 3600e3).unref();

/* ---------- Ma'lumot funksiyalari ---------- */
const findAcc = l => db.accounts.find(a => a.login === l);
const isPaid = login => {
  const p = db.payments.filter(x => x.login === login).sort((a, b) => b.id - a.id)[0];
  return !!p && p.status === "approved";
};
const roleOf = a => db.listings.some(l => l.authorLogin === a.login) ? "provider" : "tourist";
const meOf = a => ({ name: a.name, login: a.login, no: a.no, phone: a.phone || "", role: roleOf(a), card: db.card, prices: db.prices });
function setBlocked(a, blocked) {
  a.blocked = blocked;
  db.listings.forEach(l => { if (l.authorLogin === a.login) l.blocked = blocked; });
}
function saveImage(id, dataUrl) {
  if (!dataUrl) return "";
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw fail(400, "Rasm formati noto'g'ri.");
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 4e6) throw fail(413, "Rasm juda katta.");
  const ext = m[1] === "jpeg" ? "jpg" : m[1];
  fs.writeFileSync(path.join(IMG_DIR, id + "." + ext), buf);
  return ext;
}

/* ---------- Auth middleware ---------- */
function userAuth(req, res, next) {
  const t = readToken(getCookie(req, "gt_user"));
  if (!t || t.kind !== "u") return next(fail(401, "Avval tizimga kiring."));
  const a = findAcc(t.id);
  if (!a) { clearCookie(res, "gt_user"); return next(fail(401, "Hisob topilmadi. Qayta kiring.")); }
  if (a.blocked) return next(fail(403, "Hisobingiz bloklangan. Admin bilan bog'laning."));
  req.acc = a; next();
}
function adminAuth(req, res, next) {
  const t = readToken(getCookie(req, "gt_admin"));
  if (!t || t.kind !== "a") return next(fail(401, "Admin sifatida kiring."));
  next();
}

/* ---------- Ilova ---------- */
const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin" });
  next();
});
app.use(express.json({ limit: "6mb" }));
app.use("/api", (req, res, next) => { res.set("Cache-Control", "no-store"); next(); });

/* ----- Mijoz: kirish ----- */
app.post("/api/register", h((req, res) => {
  limit("reg:" + req.ip, 10, 3600e3);
  const name = str(req.body.name, 60), login = norm(req.body.login), pw = String(req.body.password || "");
  if (name.length < 2) throw fail(400, "Ism va familyangizni yozing.");
  if (!LOGIN_RE.test(login)) throw fail(400, "Login 3-32 belgi bo'lsin: lotin harflari, raqam, nuqta yoki pastki chiziq.");
  if (pw.length < 4 || pw.length > 100) throw fail(400, "Parol kamida 4 ta belgidan iborat bo'lsin.");
  if (findAcc(login)) throw fail(409, "Bu login band. Boshqa login tanlang.");
  const a = { no: nid("account"), name, login, pass: hashPw(pw), phone: "", blocked: false, createdAt: now() };
  db.accounts.push(a); save();
  setCookie(req, res, "gt_user", makeToken("u", a.login, 30), 30);
  res.json(meOf(a));
}));

app.post("/api/login", h((req, res) => {
  limit("login:" + req.ip, 15, 600e3);
  const login = norm(req.body.login), a = findAcc(login);
  if (!a) throw fail(404, "Bunday login topilmadi. Ro'yxatdan o'tishingiz mumkin.", "no_account");
  if (!checkPw(String(req.body.password || ""), a.pass)) throw fail(401, "Parol noto'g'ri.");
  if (a.blocked) throw fail(403, "Hisobingiz bloklangan. Admin bilan bog'laning.");
  setCookie(req, res, "gt_user", makeToken("u", a.login, 30), 30);
  res.json(meOf(a));
}));

app.post("/api/logout", (req, res) => { clearCookie(res, "gt_user"); res.json({ ok: true }); });
app.get("/api/me", userAuth, (req, res) => res.json(meOf(req.acc)));

app.post("/api/forgot", h((req, res) => {
  limit("forgot:" + req.ip, 5, 600e3);
  const login = norm(req.body.login), phone = str(req.body.phone, 20);
  if (!login) throw fail(400, "Loginni yozing.");
  if (!PHONE_RE.test(phone)) throw fail(400, "Telefon raqamini to'g'ri yozing.");
  const old = db.resets.find(r => r.login === login && r.status === "pending");
  if (old) old.phone = phone;
  else { db.resets.push({ id: nid("reset"), login, phone, status: "pending", createdAt: now() }); db.resets = db.resets.slice(-500); }
  save(); res.json({ ok: true });
}));

app.post("/api/me/phone", userAuth, h((req, res) => {
  const phone = str(req.body.phone, 20);
  if (phone && !PHONE_RE.test(phone)) throw fail(400, "Telefon raqamini to'g'ri yozing.");
  req.acc.phone = phone; save(); res.json(meOf(req.acc));
}));

app.post("/api/me/password", userAuth, h((req, res) => {
  limit("pw:" + req.acc.login, 10, 600e3);
  const oldP = String(req.body.oldPassword || ""), newP = String(req.body.newPassword || "");
  if (!checkPw(oldP, req.acc.pass)) throw fail(400, "Eski parol noto'g'ri.");
  if (newP.length < 4 || newP.length > 100) throw fail(400, "Yangi parol kamida 4 ta belgidan iborat bo'lsin.");
  req.acc.pass = hashPw(newP); save(); res.json({ ok: true });
}));

/* ----- Mijoz: e'lonlar ----- */
app.get("/api/listings", userAuth, (req, res) => {
  const blockedUsers = new Set(db.accounts.filter(a => a.blocked).map(a => a.login));
  res.json(db.listings
    .filter(l => !l.blocked && !blockedUsers.has(l.authorLogin))
    .sort((a, b) => b.id - a.id)
    .map(l => ({ id: l.id, category: l.category, title: l.title, desc: l.desc, price: l.price, author: l.author,
      authorPhone: (findAcc(l.authorLogin) || {}).phone || "", hasImage: !!l.image })));
});

app.get("/api/listings/:id/image", userAuth, (req, res, next) => {
  const l = db.listings.find(x => x.id === Number(req.params.id));
  if (!l || !l.image || l.blocked) return next(fail(404, "Rasm topilmadi."));
  res.set("Cache-Control", "private, max-age=86400");
  res.sendFile(path.join(IMG_DIR, l.id + "." + l.image));
});

app.post("/api/listings", userAuth, h((req, res) => {
  limit("post:" + req.acc.login, 20, 3600e3);
  const category = String(req.body.category || ""), title = str(req.body.title, 100), price = str(req.body.price, 50), desc = str(req.body.desc, 2000);
  if (!CATS.includes(category)) throw fail(400, "Bo'limni tanlang.");
  if (!title || !price || !desc) throw fail(400, "Sarlavha, narx va ma'lumotni to'ldiring.");
  const id = nid("listing");
  const image = saveImage(id, req.body.image);
  db.listings.push({ id, category, title, price, desc, image, author: req.acc.name, authorLogin: req.acc.login, blocked: false, createdAt: now() });
  save(); res.json({ ok: true, id });
}));

/* ----- Mijoz: to'lov ----- */
app.post("/api/payments", userAuth, h((req, res) => {
  const payerName = str(req.body.payerName, 60), phone = str(req.body.phone, 20);
  if (payerName.length < 2) throw fail(400, "Ism va familyangizni yozing.");
  if (!PHONE_RE.test(phone)) throw fail(400, "Telefon raqamini to'g'ri yozing.");
  if (db.payments.some(p => p.login === req.acc.login && p.status === "pending")) throw fail(409, "So'rovingiz allaqachon yuborilgan. Admin tekshirmoqda.");
  db.payments.push({ id: nid("payment"), login: req.acc.login, payerName, phone, status: "pending", createdAt: now() });
  save(); res.json({ ok: true });
}));

/* ----- Admin ----- */
app.post("/api/admin/login", h((req, res) => {
  if (!ADMIN_LOGIN || !ADMIN_PASSWORD) throw fail(503, "Admin kirishi serverda sozlanmagan (ADMIN_LOGIN, ADMIN_PASSWORD).");
  limit("adm:" + req.ip, 8, 600e3);
  const okL = safeEq(req.body.login || "", ADMIN_LOGIN), okP = safeEq(req.body.password || "", ADMIN_PASSWORD);
  if (!(okL && okP)) throw fail(401, "Login yoki parol noto'g'ri");
  setCookie(req, res, "gt_admin", makeToken("a", "admin", 1), 1);
  res.json({ ok: true });
}));
app.post("/api/admin/logout", (req, res) => { clearCookie(res, "gt_admin"); res.json({ ok: true }); });

app.get("/api/admin/data", adminAuth, (req, res) => {
  res.json({
    accounts: db.accounts.map(a => ({ no: a.no, name: a.name, login: a.login, phone: a.phone || "", role: roleOf(a), blocked: !!a.blocked, paid: isPaid(a.login) })),
    listings: db.listings.slice().sort((a, b) => b.id - a.id).map(l => ({ id: l.id, category: l.category, title: l.title, price: l.price, desc: l.desc, author: l.author, authorLogin: l.authorLogin, blocked: !!l.blocked })),
    payments: db.payments.slice().sort((a, b) => b.id - a.id).map(p => ({ id: p.id, payerName: p.payerName, phone: p.phone, login: p.login, status: p.status, createdAt: p.createdAt })),
    resets: db.resets.slice().sort((a, b) => b.id - a.id).map(r => ({ id: r.id, login: r.login, phone: r.phone, status: r.status, createdAt: r.createdAt, accountName: (findAcc(r.login) || {}).name || "" })),
    card: db.card, prices: db.prices
  });
});

app.post("/api/admin/users/:login/block", adminAuth, h((req, res) => {
  const a = findAcc(norm(req.params.login));
  if (!a) throw fail(404, "Mijoz topilmadi.");
  setBlocked(a, !!req.body.blocked); save(); res.json({ ok: true });
}));

app.post("/api/admin/listings/:id/block", adminAuth, h((req, res) => {
  const l = db.listings.find(x => x.id === Number(req.params.id));
  if (!l) throw fail(404, "E'lon topilmadi.");
  l.blocked = !!req.body.blocked; save(); res.json({ ok: true });
}));

app.put("/api/admin/card", adminAuth, h((req, res) => {
  db.card = { number: str(req.body.number, 30), owner: str(req.body.owner, 60) };
  save(); res.json(db.card);
}));

app.post("/api/admin/payments/:id", adminAuth, h((req, res) => {
  const p = db.payments.find(x => x.id === Number(req.params.id));
  const status = req.body.status;
  if (!p) throw fail(404, "So'rov topilmadi.");
  if (!["approved", "rejected"].includes(status)) throw fail(400, "Holat noto'g'ri.");
  p.status = status;
  const a = findAcc(p.login);
  if (status === "rejected" && a) setBlocked(a, true);
  save(); res.json({ ok: true, hasAccount: !!a });
}));

app.put("/api/admin/prices", adminAuth, h((req, res) => {
  const list = Array.isArray(req.body.prices) ? req.body.prices.slice(0, 50) : [];
  db.prices = list.map((p, i) => ({ id: Number(p.id) || Date.now() + i, title: str(p.title, 100), price: str(p.price, 50), note: str(p.note, 300) }))
    .filter(p => p.title || p.price);
  save(); res.json({ ok: true });
}));

app.post("/api/admin/resets/:id/password", adminAuth, h((req, res) => {
  const r = db.resets.find(x => x.id === Number(req.params.id));
  const a = r && findAcc(r.login);
  const pw = String(req.body.password || "").trim();
  if (!a) throw fail(404, "Mijoz topilmadi.");
  if (pw.length < 4 || pw.length > 100) throw fail(400, "Parol kamida 4 ta belgidan iborat bo'lsin.");
  a.pass = hashPw(pw); r.status = "done"; save(); res.json({ ok: true });
}));

app.delete("/api/admin/resets/:id", adminAuth, h((req, res) => {
  db.resets = db.resets.filter(x => x.id !== Number(req.params.id));
  save(); res.json({ ok: true });
}));

/* ---------- Statik fayllar va xatolar ---------- */
app.use("/api", (req, res, next) => next(fail(404, "Topilmadi.")));
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"] }));
app.use((err, req, res, next) => {
  let status = err.status || 500, msg = err.message;
  if (err.type === "entity.too.large") { status = 413; msg = "Rasm juda katta."; }
  else if (err.type === "entity.parse.failed") { status = 400; msg = "So'rov noto'g'ri."; }
  else if (status >= 500) { console.error(err); msg = "Serverda xatolik. Keyinroq urinib ko'ring."; }
  res.status(status).json({ error: msg, code: err.code });
});

app.listen(PORT, () => console.log("Gelontrip server: http://localhost:" + PORT));
