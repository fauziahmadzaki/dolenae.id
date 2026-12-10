# Testimoni & Masukan Publik — Dolenae.id

Alur masukan wisatawan: form publik → moderasi admin → tampil di landing page.

## 1. Data

Tabel `testimonials` (migrasi `0020`), satu baris = satu masukan.

| Kolom | Tipe | Catatan |
| --- | --- | --- |
| `name` | varchar(120) | wajib, dipakai sebagai nama di kartu |
| `email` | varchar(160) | opsional, tidak ditampilkan publik |
| `role` | varchar(120) | konteks, mis. "Pendaki, Yogyakarta" |
| `category` | varchar(40) | `Bug` / `Saran` / `Konten` / `Lainnya` |
| `message` | text | isi masukan/cerita, 10–2000 karakter |
| `rating` | int | 1–5, opsional |
| `status` | `testimonial_status` | `pending` → `approved` / `rejected` |
| `source` | `testimonial_source` | `public`, `admin`, `seed` |

**Status flow:** kiriman publik selalu `pending`. Hanya `approved` yang
ditampilkan di landing page. `rejected` disimpan sebagai arsip; bisa dihapus.

## 2. Endpoint

| Method | Path | Akses | Fungsi |
| --- | --- | --- | --- |
| `GET` | `/api/testimonials` | publik | daftar **approved** (landing) |
| `POST` | `/api/testimonials` | publik | kirim masukan → `pending` |
| `GET` | `/api/admin/testimonials` | admin | semua status, filter `status`/`search` |
| `PATCH` | `/api/admin/testimonials/:id` | admin | ubah `status` (approve/reject) |
| `DELETE` | `/api/admin/testimonials/:id` | admin | hapus permanen |

## 3. UI

- **Publik** — `/masukan` (`features/public/feedback-form.tsx`): nama, email
  opsional, kategori, pesan, rating; sukses menampilkan konfirmasi bahwa
  masukan ditinjau admin.
- **Landing** — section "Kata mereka" (`features/landing/components/testimonials.tsx`)
  mengambil 3 testimoni `approved`; jika kosong/API gagal, memakai data statis
  di `features/landing/data.ts`.
- **Admin** — `/admin/testimoni` (`features/testimonials/admin-testimonials-page.tsx`),
  tab Menunggu/Tayang/Ditolak/Semua, aksi **Tampilkan di landing**, **Tolak**,
  **Hapus**. Tautan ada di sidebar admin.

## 4. Seed

`pnpm db:seed` menambahkan 3 testimoni `approved` bersumber `seed` (hanya jika
belum ada entri `source = 'seed'`), sehingga landing tidak kosong di DB baru.
