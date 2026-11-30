import crypto from "crypto";
import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import cors from "cors";
import ws from "ws";
import { createClient } from "@supabase/supabase-js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, "public");

const app = express();
app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.static(publicDir));

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_SECRET_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_ANON_KEY;

const ADMIN_LOGIN = process.env.ADMIN_LOGIN;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const ADMIN_SECRET = process.env.ADMIN_SECRET || crypto.randomBytes(32).toString("hex");

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Supabase environment o'zgaruvchilari topilmadi!");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  realtime: {
    transport: ws,
  },
});

function hashPassword(password) {
  return crypto.createHash("sha256").update(String(password || "")).digest("hex");
}

function signAdminToken(login) {
  const payload = Buffer.from(
    JSON.stringify({ role: "admin", login, exp: Date.now() + 1000 * 60 * 60 * 12 })
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", ADMIN_SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function verifyAdminToken(token) {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", ADMIN_SECRET).update(payload).digest("base64url");
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function requireAdmin(req, res, next) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const admin = verifyAdminToken(token);
  if (!admin) {
    return res.status(401).json({ error: "Admin avtorizatsiyasi talab qilinadi" });
  }
  req.admin = admin;
  next();
}

async function fetchAccountsSafe() {
  const withDate = await supabase
    .from("accounts")
    .select("id, full_name, login, blocked, paid, created_at")
    .order("created_at", { ascending: false });

  if (!withDate.error) {
    return withDate;
  }

  return await supabase
    .from("accounts")
    .select("id, full_name, login, blocked, paid");
}

app.get("/", (req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

app.get("/admin", (req, res) => {
  res.sendFile(path.join(publicDir, "admin.html"));
});

app.get("/api/health", (req, res) => {
  res.json({ ok: true });
});

/* MIJOZ RO'YXATDAN O'TISH (BIR MARTALIK LOGIN) */
app.post("/api/auth/register", async (req, res) => {
  try {
    const fullName = String(req.body?.fullName || "").trim();
    const login = String(req.body?.login || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!fullName || !login || !password) {
      return res.status(400).json({ error: "Ism-familya, login va parol majburiy" });
    }

    const { data: existing, error: findErr } = await supabase
      .from("accounts")
      .select("id")
      .eq("login", login)
      .maybeSingle();

    if (findErr) return res.status(500).json({ error: findErr.message });
    if (existing) {
      return res.status(409).json({ error: "Bu login allaqachon ishlatilgan! Boshqa yangi login kiriting." });
    }

    const { data, error } = await supabase
      .from("accounts")
      .insert([
        {
          full_name: fullName,
          login,
          password_hash: hashPassword(password),
          blocked: false,
          paid: false
        }
      ])
      .select("id, full_name, login, blocked, paid")
      .single();

    if (error) return res.status(500).json({ error: error.message });
    res.status(201).json({ user: data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* MIJOZ KIRISH */
app.post("/api/auth/login", async (req, res) => {
  try {
    const login = String(req.body?.login || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!login || !password) {
      return res.status(400).json({ error: "Login va parolni kiriting" });
    }

    const { data: account, error } = await supabase
      .from("accounts")
      .select("id, full_name, login, password_hash, blocked, paid")
      .eq("login", login)
      .maybeSingle();

    if (error) return res.status(500).json({ error: error.message });
    if (!account) {
      return res.status(404).json({ error: "Bu login ro'yxatdan o'tmagan! Avval ro'yxatdan o'ting." });
    }

    if (account.password_hash !== hashPassword(password)) {
      return res.status(401).json({ error: "Parol noto'g'ri! Qayta kiriting." });
    }

    if (account.blocked) {
      return res.status(403).json({ error: "To'lov qilmaganligingiz sababli profilingiz Admin tomonidan o'chirib qo'yilgan." });
    }

    res.json({
      user: {
        id: account.id,
        full_name: account.full_name,
        login: account.login,
        blocked: account.blocked,
        paid: account.paid
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* KARTA MA'LUMOTLARI (MIJOZ TO'LOV SAHIFASI UCHUN) */
app.get("/api/settings/card", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("admin_settings")
      .select("card_number, card_owner")
      .eq("id", 1)
      .maybeSingle();

    if (error) return res.status(500).json({ error: error.message });
    res.json({
      card: data || { card_number: "8600 5544 3322 1100", card_owner: "Norboyev Nazarbek" }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* E'LONLARNI OLISH */
app.get("/api/listings", async (req, res) => {
  try {
    const { data, error } = await supabase
      .from("listings")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) return res.status(500).json({ error: error.message });
    res.json({ listings: data || [] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* YANGI E'LON QO'SHISH */
app.post("/api/listings", async (req, res) => {
  try {
    const { category, title, price, description, author_name, image_url } = req.body || {};
    if (!category || !title || !price || !description) {
      return res.status(400).json({ error: "E'lon ma'lumotlari to'liq emas" });
    }

    const { data, error } = await supabase
      .from("listings")
      .insert([
        {
          category: String(category).trim(),
          title: String(title).trim(),
          price: String(price).trim(),
          description: String(description).trim(),
          author_name: String(author_name || "Mijoz").trim(),
          image_url: image_url || ""
        }
      ])
      .select("*")
      .single();

    if (error) return res.status(500).json({ error: error.message });
    res.status(201).json({ listing: data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* TO'LOV SO'ROVI YUBORISH */
app.post("/api/payments", async (req, res) => {
  try {
    const payerName = String(req.body?.payer_name || "").trim();
    const phone = String(req.body?.phone || "").trim();
    if (!payerName || !phone) {
      return res.status(400).json({ error: "Ism va telefon raqam majburiy" });
    }

    const { data, error } = await supabase
      .from("payments")
      .insert([{ payer_name: payerName, phone, status: "pending" }])
      .select("*")
      .single();

    if (error) return res.status(500).json({ error: error.message });
    res.status(201).json({ payment: data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ADMIN KIRISH (PAROL FAQAT ENV ORQALI TEKSHIRILADI) */
app.post("/api/admin/login", (req, res) => {
  const login = String(req.body?.login || "").trim();
  const password = String(req.body?.password || "");

  if (!ADMIN_LOGIN || !ADMIN_PASSWORD) {
    return res.status(500).json({ error: "Render Environment da ADMIN_LOGIN yoki ADMIN_PASSWORD topilmadi" });
  }

  if (login === ADMIN_LOGIN && password === ADMIN_PASSWORD) {
    const token = signAdminToken(ADMIN_LOGIN);
    return res.json({ ok: true, token, adminLogin: ADMIN_LOGIN });
  }

  return res.status(401).json({ error: "Admin login yoki parol noto'g'ri" });
});

/* ADMIN DASHBOARD MA'LUMOTLARI */
app.get("/api/admin/dashboard", requireAdmin, async (req, res) => {
  try {
    const [usersRes, listingsRes, paymentsRes, ledgerRes, cardRes] = await Promise.all([
      fetchAccountsSafe(),
      supabase.from("listings").select("*").order("created_at", { ascending: false }),
      supabase.from("payments").select("*").order("created_at", { ascending: false }),
      supabase.from("ledger").select("*").order("created_at", { ascending: false }),
      supabase.from("admin_settings").select("card_number, card_owner").eq("id", 1).maybeSingle()
    ]);

    const firstErr =
      usersRes.error || listingsRes.error || paymentsRes.error || ledgerRes.error || cardRes.error;
    if (firstErr) return res.status(500).json({ error: firstErr.message });

    res.json({
      users: usersRes.data || [],
      listings: listingsRes.data || [],
      payments: paymentsRes.data || [],
      ledger: ledgerRes.data || [],
      card: cardRes.data || { card_number: "8600 5544 3322 1100", card_owner: "Norboyev Nazarbek" }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ADMIN KARTA SOZLAMALARINI SAQLASH */
app.put("/api/admin/card", requireAdmin, async (req, res) => {
  try {
    const cardNumber = String(req.body?.card_number || "").trim();
    const cardOwner = String(req.body?.card_owner || "").trim();
    if (!cardNumber || !cardOwner) {
      return res.status(400).json({ error: "Karta raqami va egasi majburiy" });
    }

    const { data, error } = await supabase
      .from("admin_settings")
      .upsert([{ id: 1, card_number: cardNumber, card_owner: cardOwner }], { onConflict: "id" })
      .select("card_number, card_owner")
      .single();

    if (error) return res.status(500).json({ error: error.message });
    res.json({ card: data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* FOYDALANUVCHINI BLOKLASH / TIKLASH */
app.patch("/api/admin/users/:id/block", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const blocked = Boolean(req.body?.blocked);

    const { data, error } = await supabase
      .from("accounts")
      .update({ blocked })
      .eq("id", id)
      .select("id, full_name, login, blocked, paid")
      .single();

    if (error) return res.status(500).json({ error: error.message });
    res.json({ user: data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* HISOB-KITOB DAFTARIGA YOZISH */
app.post("/api/admin/ledger", requireAdmin, async (req, res) => {
  try {
    const title = String(req.body?.title || "").trim();
    const amount = Number(req.body?.amount);
    const entryType = req.body?.entry_type === "chiqim" ? "chiqim" : "kirim";

    if (!title || Number.isNaN(amount) || amount <= 0) {
      return res.status(400).json({ error: "Tavsif va to'g'ri summa kiriting" });
    }

    const { data, error } = await supabase
      .from("ledger")
      .insert([{ title, amount, entry_type: entryType }])
      .select("*")
      .single();

    if (error) return res.status(500).json({ error: error.message });
    res.status(201).json({ entry: data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* TO'LOVNI TASDIQLASH / RAD ETISH */
app.patch("/api/admin/payments/:id", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const status = req.body?.status === "approved" ? "approved" : "rejected";

    const { data: payment, error } = await supabase
      .from("payments")
      .update({ status })
      .eq("id", id)
      .select("*")
      .single();

    if (error) return res.status(500).json({ error: error.message });

    if (status === "approved" && payment?.payer_name) {
      await supabase
        .from("accounts")
        .update({ paid: true, blocked: false })
        .ilike("full_name", payment.payer_name.trim());
    }

    res.json({ payment });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* E'LONNI O'CHIRISH */
app.delete("/api/admin/listings/:id", requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { error } = await supabase.from("listings").delete().eq("id", id);
    if (error) return res.status(500).json({ error: error.message });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`GilonTrip backend ishga tushdi: port ${PORT}`);
});
