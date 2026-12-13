# Aanfx Market Terminal

Terminal analisa teknikal, model kuantitatif, likuidasi derivatif BTC, dan berita makro real-time untuk **XAUUSD** dan **BTCUSD**.

## Menjalankan Secara Lokal

```bash
npm install
cp .env.example .env
# Isi GEMINI_API_KEY pada .env (opsional; mesin kuantitatif lokal tetap berjalan tanpa API key)
npm run dev
```

## Deploy ke Vercel

Proyek ini sudah dikonfigurasi untuk Vercel (`vercel.json` + Serverless API di `api/index.ts`).

1. Upload repository ke GitHub/GitLab/Bitbucket atau jalankan `vercel` CLI dari root proyek.
2. Di **Vercel Project Settings → Environment Variables**, tambahkan `GEMINI_API_KEY` (opsional untuk modul riset lanjutan).
3. Framework preset akan terdeteksi sebagai **Vite** dengan output `dist` dan route `/api/*` diarahkan otomatis ke `api/index.ts`.
