# Gelontrip

Mijozlar va admin paneli uchun backend (Node.js + Express). Ma'lumotlar JSON faylda saqlanadi.

## Talablar

- Node.js 18 yoki yuqori (`npm run dev` uchun 20.6+)
- express ^4.19.2 (`npm install` o'zi o'rnatadi)

## Papka tuzilmasi

```
gelontrip-backend/
├── server.js
├── package.json
├── .nvmrc
├── .env.example
├── .gitignore
├── render.yaml
├── README.md
├── data/              # baza va rasmlar (avtomatik)
└── public/            # frontend fayllari
    ├── index.html
    ├── style.css
    ├── app.js
    ├── admin.html
    ├── admin.css
    ├── admin.js
    ├── logo.svg
    └── bg.jpg
```

## Muhit o'zgaruvchilari

| Nomi | Vazifasi |
|---|---|
| ADMIN_LOGIN | admin logini (majburiy) |
| ADMIN_PASSWORD | admin paroli (majburiy) |
| SESSION_SECRET | cookie imzosi uchun uzun tasodifiy matn |
| DATA_DIR | baza papkasi (standart: ./data) |
| PORT | port (standart: 3000) |

## Ishga tushirish

```
npm install
cp .env.example .env     # qiymatlarni to'ldiring
npm run dev
```

Mijozlar: http://localhost:3000 · Admin: http://localhost:3000/admin

## Render'ga joylash

1. Loyihani GitHub'ga yuklang.
2. Render'da Blueprint (render.yaml) yoki Web Service yarating: Build `npm install`, Start `npm start`.
3. ADMIN_LOGIN va ADMIN_PASSWORD ni Environment'ga yozing.
4. Disk ulang (mount: `/var/data`) va `DATA_DIR=/var/data` qo'ying, aks holda har deployda ma'lumot o'chadi.
