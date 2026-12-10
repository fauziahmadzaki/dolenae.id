# UI/UX Low-Fi Mobile — Dolenae.id

Wireframe **low-fidelity** aplikasi mobile yang **diturunkan dari layar hi-fi**
(`ui-ux-hifi-mobile.md`). Struktur, urutan section, dan proporsi mengikuti
hi-fi, tetapi tampilannya diabstract: media jadi kotak silang, ikon jadi kotak
placeholder, body copy jadi bar, dan seluruh warna direduksi ke skala netral.
Dokumen ini mencatat aturan abstraksi, token, dan inventarisnya.

- Page: **`Lo-Fi (Mobile)`** (`584:2`), lebar `390px`.
- Koleksi variabel: **`Dolenae Low-Fi System`** (`19` variabel: 9 warna +
  radius/spacing).
- Jumlah: **11 section, 69 layar** — section dan urutan layar identik dengan
  page `Hi-Fi (Mobile)`.

---

## 1. Palet wireframe

Diambil dari `Dolenae Low-Fi System` (bukan raw hex saat render):

| Token | Nilai | Fungsi |
| --- | --- | --- |
| `lofi-canvas` | `#FAFAFA` | latar halaman |
| `lofi-surface` | `#FFFFFF` | kartu, app bar, modal |
| `lofi-action-secondary` | `#F3F4F6` | kartu netral, chip pasif |
| `lofi-border` | `#E5E7EB` | garis 1px, placeholder media |
| `lofi-border-strong` | `#9CA3AF` | garis tegas, ikon sekunder |
| `lofi-text-primary` | `#111827` | judul, label utama |
| `lofi-text-secondary` | `#6B7280` | deskripsi, caption |
| `lofi-action-primary` | `#1F2937` | tombol utama, app bar, band CTA |
| `lofi-placeholder` | `#D1D5DB` | isi media yang fotonya dibuang |

---

## 2. Aturan abstraksi (hi-fi → wireframe)

Tiap frame hi-fi dikloning, instance-nya di-detach, lalu diabstract. Detach
diperlukan karena Figma tidak mengizinkan menambah/mengganti isi instance —
konsekuensinya page ini adalah **artefak statis** (tidak terhubung ke component
set "Alam").

1. **Media → placeholder silang.** Semua fill `IMAGE` diganti kotak
   `lofi-surface` + border 1px `lofi-border-strong` + dua garis diagonal
   (opacity 55%), sudut 4px. Overlay (judul/tombol) tetap di atasnya.
2. **Ikon → kotak placeholder.** Frame `lucide:*` jadi kotak ber-border, glyph
   aslinya disembunyikan.
3. **Bidang gelap → outline.** App bar, kartu, dan badge gelap jadi putih +
   border 1px. Panel besar (>160px, mis. hero) jadi `lofi-action-secondary`
   supaya terbaca sebagai blok media. **Tombol primary tetap**
   `lofi-action-primary`.
4. **Tipografi.** Teks ≥16px dan ≤60 karakter = **judul** (dipertahankan, warna
   `lofi-text-primary`). Sisanya jadi **bar**: tinggi ≈62% font-size, lebar
   64–92% lebar asli, radius 2, fill `lofi-placeholder`.
5. **Label kontrol dipertahankan** (tombol, chip, tab, nav, input). Warna teks
   mengikuti latar terdekat: latar gelap → `lofi-surface`, latar terang →
   `lofi-text-primary`.
6. **Radius & elevasi.** Radius di-clamp 4px (pill hanya untuk elemen ≤44px);
   semua shadow dihapus.
7. **Nama 1:1.** `Hi-Fi - X (Mobile)` → `Lo-Fi - X (Mobile)`; posisi layar di
   dalam section dipertahankan, section disusun baris per baris.

## 3. Inventaris

| Section | Node | Ukuran | Posisi | Layar |
| --- | --- | --- | --- | --- |
| `01 · Onboarding & Auth` | `585:8299` | 5060×964 | 0,0 | 10 |
| `02 · Beranda & Pencarian` | `585:8651` | 4040×1959 | 5460,0 | 8 |
| `03 · Detail Destinasi & Fasilitas` | `585:9527` | 2510×1993 | 9900,0 | 5 |
| `04 · AI Recommendation` | `585:10134` | 2510×1524 | 12810,0 | 5 |
| `05 · Rencana & Checklist` | `585:10446` | 2510×1152 | 15720,0 | 5 |
| `06 · Buat & Tambah Rencana` | `585:10804` | 4550×964 | 0,2393 | 9 |
| `07 · Daftar & Tersimpan` | `585:11135` | 2000×964 | 4950,2393 | 4 |
| `08 · Fasilitas Diusulkan` | `585:11247` | 2000×964 | 7350,2393 | 4 |
| `09 · Profil & Pengaturan` | `585:11372` | 5060×1077 | 9750,2393 | 10 |
| `10 · Notifikasi & Tersimpan` | `585:12001` | 1490×964 | 15210,2393 | 3 |
| `11 · Error & Empty State` | `585:12106` | 3020×1347 | 0,3870 | 6 |

Daftar nama layar per alur mengikuti tabel di `ui-ux-hifi-mobile.md` §1
(tambah `Splash Screen`, `Onboarding 2/3`, `Daftar`, `Masuk - Error`,
`AI Memproses`, `AI Belum Ada Hasil`, `Edit Rencana Manual`, `Memproses Rencana`,
`Pembaruan Aplikasi`, dan `Beranda Pencarian Hasil/Kosong`).

---

## 4. Menjaga sinkronisasi

- Wireframe **tidak diedit manual**; perubahan desain dilakukan di hi-fi lalu
  layar terkait diturunkan ulang (kloning + konversi).
- Node id bisa berubah setelah regenerasi — **nama node** adalah acuan, bukan id.
- Component set low-fi lama (`Button (Low-Fi)`, `Input (Low-Fi)`, dst.) dihapus
  bersama page `Lo-Fi Design System`. Wireframe sekarang berupa layar utuh;
  design system komponen tetap satu: `design-system-hifi.md`.
- Web low-fi (`Lo-Fi Web`) juga dihapus. Wireframe web belum dibangun ulang
  (menunggu versi mobile disetujui lebih dulu).
