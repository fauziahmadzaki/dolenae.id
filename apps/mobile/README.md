# Dolenae Mobile

Flutter (Android/iOS) app untuk pengalaman **Wisatawan** di Dolenae.id:
discovery destinasi alam, detail destinasi, kebutuhan pendukung, AI
rekomendasi, dan trip planning.

Katalog destinasi tersinkron dari backend Express; fitur lain masih memakai
sebagian data prototipe.

## Struktur

```
lib/
  main.dart
  src/
    app/
      app.dart                 # MaterialApp.router
      router/app_router.dart   # go_router
      theme/                   # token "Alam": warna, tipografi, spacing, radius, shadow
    core/                    # HTTP, konfigurasi, database, Result
    features/<fitur>/
      domain/                # entitas, kontrak repository, usecase
      data/                  # HTTP, Drift/SharedPreferences, seed
      presentation/          # controller provider, layar
    shared/
      icons/app_icons.dart     # pemetaan ikon (Material; mudah ditukar)
      widgets/                 # design-system widget (DnCard, DnChip, ...)
    features/
      onboarding/presentation/ # splash + onboarding
      auth/presentation/       # login (+ error state)
      home/presentation/       # beranda
      explore/presentation/    # eksplor / katalog
      placeholder/presentation/# "segera hadir" untuk tab lain
test/                          # smoke test widget + seed
```

## Menjalankan

```bash
flutter pub get
flutter run
```

### Menjalankan di HP asli dengan IP lokal

Default aplikasi hanya cocok untuk emulator (`10.0.2.2`) atau simulator
(`localhost`). Untuk HP asli, arahkan base URL ke **IP LAN komputer**.

1. **Cari IP LAN komputer** (adapter Wi-Fi, bukan VMware/Hyper-V/WSL):

   ```powershell
   ipconfig
   ```

   Contoh hasil: `192.168.1.10`. HP dan komputer harus berada di Wi-Fi yang
   sama (hindari Wi-Fi tamu yang memisahkan client).

2. **Jalankan backend** di komputer:

   ```bash
   cd apps/backend
   pnpm dev
   ```

3. **Cek dari browser HP** sebelum menjalankan Flutter:

   ```text
   http://192.168.1.10:3001/api/health
   ```

   Jika tidak terbuka, izinkan port 3001 di Windows Firewall (PowerShell
   sebagai Administrator):

   ```powershell
   New-NetFirewallRule -DisplayName "Dolenae API 3001" -Direction Inbound -Protocol TCP -LocalPort 3001 -Action Allow -Profile Private
   ```

   Pastikan juga profil jaringan Windows diset **Private**.

4. **Sambungkan HP** dengan USB debugging aktif, lalu cek perangkat:

   ```bash
   flutter devices
   ```

5. **Jalankan aplikasi** dengan override base URL:

   ```bash
   flutter run -d <device-id> --dart-define=API_BASE_URL=http://192.168.1.10:3001/api
   ```

   Base URL **wajib berakhir `/api`**. Nilai `--dart-define` dibaca saat
   compile-time — jika IP berubah, hentikan aplikasi lalu `flutter run` ulang
   (hot reload tidak mengubahnya).

**Alternatif lewat USB** (tanpa satu Wi-Fi / firewall rewel, Android saja):

```bash
adb reverse tcp:3001 tcp:3001
flutter run -d <device-id> --dart-define=API_BASE_URL=http://localhost:3001/api
```

**Catatan foto/upload:** jika backend memakai `STORAGE_DRIVER=local`, set juga
`PUBLIC_API_URL=http://192.168.1.10:3001` di `apps/backend/.env` lalu restart
backend, supaya URL gambar tidak menunjuk ke `localhost`.

**iOS:** HTTP ke IP lokal dapat diblokir ATS. Tambahkan pengecualian
`NSAppTransportSecurity` di `ios/Runner/Info.plist` atau gunakan HTTPS.

## Sinkronisasi destinasi

Jalankan backend `apps/backend` dengan database dan konfigurasi lokal yang valid.
Base URL harus berakhir `/api`:

- Emulator Android: bawaan `http://10.0.2.2:3001/api` (host komputer).
- Chrome/desktop/iOS simulator: bawaan `http://localhost:3001/api`.
- Perangkat fisik: gunakan IP LAN seperti pada bagian
  **“Menjalankan di HP asli dengan IP lokal”** di atas.

```bash
flutter run --dart-define=API_BASE_URL=http://192.168.1.10:3001/api
flutter build apk --debug --dart-define=API_BASE_URL=http://192.168.1.10:3001/api
```

- Katalog `published` diperiksa segera saat mulai/resume dan setiap **5 detik
  hanya saat foreground/resumed**. Perubahan biasanya tampak dalam 5 detik
  ditambah latensi HTTP, seluruh halaman, dan penulisan cache; bukan push instan.
  Jika permintaan masih berjalan, tick dilewati, bukan ditumpuk. Timer berhenti
  saat inactive/hidden/paused/detached dan saat controller dibuang. Permintaan
  yang sudah berjalan boleh selesai dan menyimpan cache.
- Semua halaman diambil sebelum mengganti cache. Respons rusak, halaman tidak
  lengkap, atau jaringan gagal mempertahankan cache terakhir; sinkron berikutnya
  mencoba lagi. Pagination bukan snapshot transaksi server: perubahan bersamaan
  yang terdeteksi ditolak agar katalog parsial tidak mengganti cache.
- Delete/unpublish hilang dari daftar setelah sinkron berhasil, termasuk katalog
  kosong. Status kosong tersimpan lewat SharedPreferences dan tidak berubah
  menjadi seed setelah restart offline. Seed hanya untuk instalasi yang belum
  pernah menyimpan katalog. Detail yang hilang menampilkan pesan tidak tersedia.

## Integrasi Backend Mobile (F1-F5)

Aplikasi mobile mengintegrasikan backend Express untuk data katalog dan navigasi:

1. **F1 — Dynamic Destination Images**
   - Menggunakan `DnRemoteImage` untuk memuat foto destinasi secara dinamis dengan placeholder stabil saat kosong, memuat, atau gagal.
   - Host rewriting otomatis lewat `resolveMediaUrl`: mengubah host URL media lokal (`localhost`, `127.0.0.1`, `10.0.2.2`) agar cocok dengan host backend aktif (termasuk saat pengujian fisik di LAN).
   - Backend dengan `STORAGE_DRIVER=local` membutuhkan `PUBLIC_API_URL` agar URL gambar menunjuk ke antarmuka yang dapat diakses perangkat.

2. **F2 — Backend-Driven Categories**
   - Kategori dimuat dinamis dari endpoint `/api/categories`.
   - Caching lokal menggunakan `SharedPreferences` dengan masa berlaku (TTL) 24 jam untuk ketahanan offline.
   - Filter katalog eksplorasi dan beranda menyaring destinasi berdasarkan `categoryIds` yang sinkron dengan backend.

3. **F3 — Live Detail Fields**
   - Menghapus nilai palsu statis (*fake static values*) pada harga tiket, musim terbaik, titik akses, dan kebutuhan pemandu (guide).
   - Data langsung dari backend; menampilkan label "Belum ada data" / "Belum tersedia" saat nilai field bernilai `null` tanpa fallback palsu.

4. **F4 — Travel Support (Kebutuhan Pendukung)**
   - Integrasi kebutuhan pendukung dari endpoint `/api/destinations/:id/supports` dan detail per item `/api/supports/:id`.
   - Cache lokal terintegrasi sebagai cadangan (*fallback*) saat offline.
   - Mendukung penyaringan kategori kebutuhan pendukung: Penginapan (`accommodation`), Transportasi (`transport`), dan Makanan (`food`).

5. **F5 — Routes & Elevation Profile**
   - Integrasi peta rute berbasis `flutter_map` dengan visualisasi koordinat titik jalur destinasi.
   - Pengambilan graf rute `/api/public/destinations/:id/route-graph` dan profil elevasi `/api/public/routes/:id/profile`.
   - Penataan gaya jalur berdasarkan status rute (utama, alternatif, darurat) serta jenis permukaan (aspal, setapak, tanah, batu, pasir, campuran).
   - Visualisasi profil elevasi dengan statistik akumulasi jarak, kenaikan/penurunan elevasi, dan kemiringan.

> **Catatan Status Fitur Lain:**
> Fitur AI trip planning (rekomendasi & itinerary), checklist perlengkapan, dan destinasi tersimpan (saved trips) saat ini masih menggunakan seed data di sisi klien (*client-side seed data*).

## AI Itinerary

- Mobile memanggil `POST /api/ai/itineraries` (butuh login) saat pengguna
  mengirim preferensi di layar AI.
- Backend meretrieve destinasi published + travel support + rute, lalu memakai
  Gemini bila `GEMINI_API_KEY` diisi. Tanpa key / timeout → fallback
  deterministik dari data DB.
- Respons berisi itinerary per hari, briefing (`grounded` vs `general`),
  warning, checklist, dan sumber.
- Offline/error jaringan → tampilan memakai hasil rule-based bawaan.

## Cek & test

```bash
flutter analyze
flutter test
```

## Autentikasi

Layar masuk (`features/auth`) mendukung:

- **Ingat saya** — menyimpan email terakhir di `SharedPreferences`
  (`dolenae.auth.remembered_email.v1`) lalu mengisinya otomatis saat layar
  masuk dibuka lagi. Sesi login tetap disimpan di secure storage.
- **Konfirmasi kata sandi** — wajib sama dengan kata sandi saat mendaftar.
- **Lupa kata sandi** — membuka `/auth/forgot-password?email=...`; backend
  mengirim tautan reset ke email terdaftar.
- **Masuk dengan Google** — menukar `idToken` Google ke
  `POST /api/auth/google`.

### Menyiapkan Google Sign-In

Status proyek saat ini (proyek `dolenae` / `644010143576` / `dolenae-515610`):

| Platform | Status |
| --- | --- |
| Web client ID (mobile `serverClientId` + backend) | ✅ terpasang |
| Android OAuth client | ⚠️ harus cocok dengan SHA-1 keystore build pada project yang sama |
| iOS OAuth client | ⚠️ opsional, belum dipasang |

> **Penting:** client ID Android **tidak dipakai di kode**. Aplikasi hanya
> mengirim `serverClientId` (web client) dan Google mencocokkan package +
> SHA-1 aplikasi dengan client Android yang terdaftar. Client Android dan web
> harus berada di **project Google Cloud yang sama**, kalau tidak Google
> membalas `DEVELOPER_ERROR` (kode 10) meskipun SHA-1 benar.

Langkah sekali jalan:

1. Google Cloud Console → **Credentials** → *Create credentials* → *OAuth client ID*
   → **Android** (di project yang sama dengan web client):
   - Package name: `id.dolenae.dolenae_mobile`
   - SHA-1 debug: ambil dari keystore mesin yang dipakai (beda per mesin):
     ```bash
     keytool -list -v -keystore ~/.android/debug.keystore        -alias androiddebugkey -storepass android -keypass android
     ```
     Salin baris **SHA1** ke Google Cloud Console. Kalau SHA terdaftar berbeda
     dengan keystore build, Google membalas `DEVELOPER_ERROR`.
   - Tambahkan juga SHA-1 release bila nanti dipakai.
2. Backend: `apps/backend/.env` → `GOOGLE_CLIENT_ID=<web client id>`
   (`AUTH_GOOGLE_ID` juga diterima sebagai alias).
3. Mobile: client ID web sudah menjadi nilai bawaan. Untuk menimpa:
   ```bash
   flutter run --dart-define=GOOGLE_SERVER_CLIENT_ID=<web client id>
   ```
4. iOS: buat client *iOS*, lalu tambahkan `GIDClientID` dan
   `CFBundleURLTypes` (`REVERSED_CLIENT_ID`) di `ios/Runner/Info.plist`, dan
   jalankan dengan `--dart-define=GOOGLE_IOS_CLIENT_ID=...`.

Tanpa Client ID, tombol Google menampilkan pesan ramah pengguna (`Masuk dengan Google sedang tidak tersedia saat ini. Coba lagi nanti atau masuk dengan email.`);
fitur lain tetap berjalan normal.

> **Perangkat fisik Android:** `10.0.2.2` hanya alias emulator. Jalankan dengan
> `flutter run --dart-define=API_BASE_URL=http://<IP-LAN-mesin>:3001/api`.

## Catatan

- Tema mengikuti `DESIGN.md` (tema "Alam"); `accent` hanya untuk penanda AI.
- Data destinasi dari API backend dan cache Drift; seed hanya fallback awal saat pertama kali dipasang tanpa koneksi.
- Foto destinasi dan kebutuhan pendukung dimuat melalui `DnRemoteImage` dengan resolusi URL media dinamis.
- Font memakai `google_fonts` (Poppins/Inter); saat offline bisa dibundel sebagai asset.
