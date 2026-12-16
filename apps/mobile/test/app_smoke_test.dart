import 'package:dolenae_mobile/src/features/destinations/data/data_sources/destination_seed_data_source.dart';
import 'package:dolenae_mobile/src/features/facilities/data/data_sources/facility_seed_data_source.dart';
import 'package:dolenae_mobile/src/shared/icons/app_icons.dart';
import 'package:dolenae_mobile/src/shared/widgets/dn_google_logo.dart';
import 'package:dolenae_mobile/src/features/auth/presentation/screens/login_screen.dart';
import 'package:dolenae_mobile/src/features/checklist/presentation/screens/add_checklist_item_screen.dart';
import 'package:dolenae_mobile/src/features/checklist/presentation/screens/checklist_screen.dart';
import 'package:dolenae_mobile/src/features/destinations/presentation/screens/destination_detail_screen.dart';
import 'package:dolenae_mobile/src/features/explore/presentation/screens/explore_screen.dart';
import 'package:dolenae_mobile/src/features/plan/presentation/screens/create_plan_screen.dart';
import 'package:dolenae_mobile/src/features/plan/presentation/screens/plan_item_detail_screen.dart';
import 'package:dolenae_mobile/src/features/plan/presentation/screens/select_destination_screen.dart';
import 'package:dolenae_mobile/src/features/plan/presentation/screens/select_facility_screen.dart';
import 'package:dolenae_mobile/src/features/plan/presentation/screens/trip_plan_screen.dart';
import 'package:dolenae_mobile/src/features/profile/presentation/screens/edit_profile_screen.dart';
import 'package:dolenae_mobile/src/features/profile/presentation/screens/profile_screen.dart';
import 'package:dolenae_mobile/src/features/home/presentation/screens/beranda_screen.dart';
import 'package:dolenae_mobile/src/features/onboarding/presentation/screens/onboarding_screen.dart';
import 'package:dolenae_mobile/src/features/onboarding/presentation/screens/splash_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';

import 'helpers/test_harness.dart';

const _phone = Size(390, 844);

void main() {
  setUpAll(() {
    GoogleFonts.config.allowRuntimeFetching = false;
  });

  test('seed data tidak kosong', () {
    expect(DestinationSeedData.items, isNotEmpty);
    expect(FacilitySeedData.facilities, isNotEmpty);
  });

  testWidgets('Splash menampilkan Dolenae.id', (tester) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(wrapScreen(const SplashScreen()));
    await tester.pump();
    expect(find.text('Dolenae.id'), findsOneWidget);
  });

  testWidgets('Onboarding menampilkan tiga langkah dan CTA terakhir', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(wrapScreen(const OnboardingScreen()));
    expect(find.text('PERJALANAN ALAM'), findsOneWidget);
    await tester.ensureVisible(find.text('Lanjut'));
    await tester.tap(find.text('Lanjut'));
    await tester.pumpAndSettle();
    expect(find.text('RENCANAKAN PERJALANAN'), findsOneWidget);
    await tester.ensureVisible(find.text('Lanjut'));
    await tester.tap(find.text('Lanjut'));
    await tester.pumpAndSettle();
    expect(find.text('PERSIAPAN MATANG'), findsOneWidget);
    expect(find.text('Mulai Jelajah'), findsOneWidget);
    expect(find.text('Lewati'), findsOneWidget);
  });

  testWidgets('Login menampilkan form', (tester) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(wrapScreen(const LoginScreen()));
    await tester.pumpAndSettle();
    expect(find.text('Selamat datang'), findsOneWidget);
    expect(find.text('Masuk'), findsWidgets);
    expect(find.byType(DnGoogleLogo), findsOneWidget);
  });

  testWidgets('Beranda menampilkan seksi utama', (tester) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(wrapScreen(const BerandaScreen()));
    expect(find.text('Mau ke mana?'), findsOneWidget);
    expect(find.text('Destinasi populer'), findsOneWidget);
  });

  testWidgets('Beranda memuat fasilitas tanpa membuka detail destinasi', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(wrapScreen(const BerandaScreen()));
    await tester.pumpAndSettle();

    await scrollTo(tester, find.text('Fasilitas sekitar'));
    expect(find.text('Fasilitas sekitar'), findsOneWidget);
    expect(find.text(FacilitySeedData.facilities.first.name), findsWidgets);
  });

  testWidgets('Lonceng Beranda membuka halaman notifikasi', (tester) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(wrapScreen(const BerandaScreen()));
    await tester.pumpAndSettle();

    await tester.tap(find.byIcon(AppIcons.bell));
    await tester.pumpAndSettle();

    expect(find.text('Notifikasi'), findsOneWidget);
    expect(find.byTooltip(RegExp(r'^\d+ belum dibaca$')), findsOneWidget);
    expect(find.text('HARI INI'), findsOneWidget);
  });

  testWidgets('Avatar Beranda membuka halaman Profil', (tester) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(wrapScreen(const BerandaScreen()));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('home-avatar')));
    await tester.pumpAndSettle();

    expect(find.text('Layar lain'), findsOneWidget);
  });

  testWidgets('Eksplor menampilkan daftar destinasi', (tester) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(wrapScreen(const ExploreScreen()));
    await tester.pumpAndSettle();
    expect(find.text('Jelajahi'), findsOneWidget);
    expect(find.text('Gunung Bromo'), findsWidgets);
  });

  testWidgets('Detail Destinasi menampilkan spesifikasi dan CTA', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      wrapScreen(const DestinationDetailScreen(destinationId: 'dest-bromo')),
    );
    expect(find.text('Gunung Bromo'), findsWidgets);
    expect(find.text('Sunrise di lautan pasir'), findsOneWidget);
    expect(find.text('Tiket masuk'), findsOneWidget);
    expect(find.text('Ketinggian'), findsOneWidget);
    expect(find.text('Guide'), findsOneWidget);
    expect(find.text('Musim terbaik'), findsOneWidget);
    expect(find.text('Akses'), findsOneWidget);
    expect(find.text('Berbagai Fasilitas'), findsOneWidget);
    expect(find.text('Checklist'), findsOneWidget);
    expect(find.text('Tambah ke rencana'), findsOneWidget);
  });

  testWidgets('Rencana menampilkan daftar dan membuka detail rencana', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(wrapScreen(const TripPlanScreen()));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    expect(find.text('Rencana'), findsWidgets);
    expect(find.text('Trip Dieng'), findsOneWidget);
    expect(find.text('Trip Bromo'), findsOneWidget);

    await tester.tap(find.text('Trip Dieng'));
    await tester.pumpAndSettle();

    expect(find.text('Rencana Perjalanan'), findsOneWidget);
    expect(find.text('RINGKASAN AI'), findsOneWidget);
    expect(find.text('HARI 1'), findsOneWidget);
    expect(find.text('Gunung Prau'), findsWidgets);
    expect(find.text('ESTIMASI BIAYA'), findsOneWidget);
  });

  testWidgets('Buat Rencana Baru menampilkan form dan stepper orang', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(wrapScreen(const CreatePlanScreen()));
    expect(find.text('Buat rencana baru'), findsOneWidget);
    expect(find.text('Nama rencana'), findsOneWidget);
    expect(find.text('Destinasi'), findsOneWidget);
    expect(find.text('Tanggal'), findsOneWidget);
    expect(find.text('Jumlah orang'), findsOneWidget);
    expect(find.text('Buat rencana'), findsOneWidget);
    // Cek stepper
    expect(find.text('2'), findsOneWidget);
    await tester.tap(find.byIcon(AppIcons.plus));
    await tester.pump();
    expect(find.text('3'), findsOneWidget);
  });

  testWidgets(
    'Pilih Destinasi menampilkan search, daftar destinasi, dan tombol konfirmasi',
    (tester) async {
      await tester.binding.setSurfaceSize(_phone);
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(wrapScreen(const SelectDestinationScreen()));
      expect(find.text('Pilih destinasi'), findsWidgets);
      expect(find.text('Gunung Bromo'), findsOneWidget);
      expect(find.text('Gunung Prau'), findsOneWidget);
      expect(find.text('Gunung Papandayan'), findsOneWidget);
      expect(find.byType(FilledButton), findsOneWidget);
      // Tap unselected destination to toggle
      await tester.tap(find.text('Gunung Papandayan'));
      await tester.pump();
      expect(find.text('Tambahkan 1 destinasi'), findsOneWidget);
    },
  );

  testWidgets(
    'Pilih Fasilitas menampilkan segmented tabs, fasilitas, dan konfirmasi',
    (tester) async {
      await tester.binding.setSurfaceSize(_phone);
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(wrapScreen(const SelectFacilityScreen()));
      expect(find.text('Pilih fasilitas'), findsWidgets);
      expect(find.text('Penginapan'), findsOneWidget);
      expect(find.text('Transport'), findsOneWidget);
      expect(find.text('Makanan'), findsOneWidget);
      expect(find.text('Homestay Cemoro Indah'), findsOneWidget);
      expect(find.text('Tambahkan 1 fasilitas'), findsOneWidget);
      // Tap to toggle selection
      await tester.tap(find.text('Homestay Cemoro Indah'));
      await tester.pump();
      expect(find.text('Pilih fasilitas'), findsWidgets);
    },
  );

  testWidgets(
    'Detail Item Rencana menampilkan item, catatan, fasilitas, dan tombol aksi',
    (tester) async {
      await tester.binding.setSurfaceSize(_phone);
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(wrapScreen(const PlanItemDetailScreen()));
      expect(find.text('Detail item'), findsOneWidget);
      expect(find.text('Gunung Bromo'), findsOneWidget);
      expect(find.text('Hari 1'), findsOneWidget);
      expect(find.text('CATATAN'), findsOneWidget);
      expect(find.text('FASILITAS TERKAIT'), findsOneWidget);
      expect(find.text('Homestay Cemoro Indah'), findsOneWidget);
      expect(find.text('Ubah urutan'), findsOneWidget);
      expect(find.text('Hapus item'), findsOneWidget);
    },
  );

  testWidgets(
    'Checklist Persiapan menampilkan progress, filter kategori, dan item toggle',
    (tester) async {
      await tester.binding.setSurfaceSize(_phone);
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(wrapScreen(const ChecklistScreen()));
      expect(find.text('Checklist Persiapan'), findsOneWidget);
      expect(find.text('Gunung Bromo'), findsOneWidget);
      expect(find.text('Semua'), findsOneWidget);
      expect(find.text('Perlengkapan'), findsOneWidget);
      expect(find.text('PERLENGKAPAN'), findsOneWidget);
      expect(find.text('Jaket windproof'), findsOneWidget);
      expect(find.text('Senter / headlamp'), findsOneWidget);
      expect(find.text('Tambah item'), findsOneWidget);
      expect(find.text('Tandai siap'), findsOneWidget);

      // Toggle item checklist
      await tester.tap(find.text('Senter / headlamp'));
      await tester.pump();
      expect(find.text('Checklist Persiapan'), findsOneWidget);
    },
  );

  testWidgets(
    'Tambah Item Checklist menampilkan form input, switch, dan chip kategori',
    (tester) async {
      await tester.binding.setSurfaceSize(_phone);
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(wrapScreen(const AddChecklistItemScreen()));
      expect(find.text('Tambah item'), findsWidgets);
      expect(find.text('Nama item'), findsOneWidget);
      expect(find.text('Kategori'), findsOneWidget);
      expect(find.text('Tandai sebagai wajib'), findsOneWidget);
      expect(find.text('Catatan'), findsOneWidget);
      expect(find.text('Perlengkapan'), findsOneWidget);
      expect(find.text('Kesehatan'), findsOneWidget);
      expect(find.text('Konservasi'), findsOneWidget);
      expect(find.text('Administrasi'), findsOneWidget);

      // Tap kategori
      await tester.tap(find.text('Kesehatan'));
      await tester.pump();
      expect(find.text('Tambah item'), findsWidgets);
    },
  );

  testWidgets('Profil menampilkan identitas, stats, menu grup, dan BottomNav', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(wrapScreen(const ProfileScreen()));
    expect(find.text('Profil'), findsWidgets);
    expect(find.text('Pengguna'), findsOneWidget);
    expect(find.text('-'), findsOneWidget);
    expect(find.text('Wisatawan'), findsOneWidget);
    expect(find.text('Tersimpan'), findsOneWidget);
    // Stat, BottomNav, dan menu memakai label "Rencana".
    expect(find.text('Rencana'), findsNWidgets(3));
    expect(find.text('Checklist'), findsNWidgets(2));
    expect(find.text('Ubah profil'), findsOneWidget);
    expect(find.text('AKUN & KEAMANAN'), findsOneWidget);
    // "Ubah profil" sudah menjadi satu-satunya pintu ke halaman edit.
    expect(find.text('Edit profil'), findsNothing);
    expect(find.text('PERJALANAN'), findsOneWidget);
    expect(find.text('Destinasi tersimpan'), findsOneWidget);
    expect(find.text('PREFERENSI'), findsNothing);
    expect(find.text('Setelan notifikasi'), findsNothing);
    expect(find.text('Tema & bahasa'), findsNothing);
    expect(find.text('Privasi & keamanan'), findsNothing);
    expect(find.text('BANTUAN'), findsOneWidget);
    expect(find.text('Keluar'), findsOneWidget);
  });

  testWidgets('angka Profil mengikuti data tersimpan, rencana, checklist', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final stores = TestStores();
    await stores.plan.load();
    await stores.saved.toggleSavedDestination(stores.destinations.items.first);

    await tester.pumpWidget(wrapScreen(const ProfileScreen(), store: stores));
    await tester.pumpAndSettle();

    void expectStat(String label, int expected) {
      final tile = find.ancestor(
        of: find.text(label).first,
        matching: find.byType(InkWell),
      );
      expect(
        find.descendant(of: tile, matching: find.text('$expected')),
        findsOneWidget,
        reason: label,
      );
    }

    expectStat('Tersimpan', stores.saved.savedDestinations.length);
    expectStat('Rencana', stores.plan.plans.length);
    expectStat('Checklist', stores.plan.readyChecklistCount);

    await stores.plan.markAllChecklistReady(stores.plan.plans.first.id);
    await tester.pumpAndSettle();
    expectStat('Checklist', 1);
  });

  testWidgets('Profil memuat rencana saat halaman dibuka langsung', (
    tester,
  ) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final stores = TestStores();
    expect(stores.plan.plans, isEmpty);

    await tester.pumpWidget(wrapScreen(const ProfileScreen(), store: stores));
    await tester.pumpAndSettle();

    expect(stores.plan.plans, hasLength(3));
    final tile = find.ancestor(
      of: find.text('Rencana').first,
      matching: find.byType(InkWell),
    );
    expect(find.descendant(of: tile, matching: find.text('3')), findsOneWidget);
  });

  testWidgets('Baris menu Profil membuka halaman terkait', (tester) async {
    await tester.binding.setSurfaceSize(_phone);
    addTearDown(() => tester.binding.setSurfaceSize(null));

    Future<void> tapMenu(String label, {Finder? expected}) async {
      await tester.pumpWidget(wrapScreen(const ProfileScreen()));
      await tester.pumpAndSettle();
      final finder = find.text(label).last;
      await tester.scrollUntilVisible(
        finder,
        120,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.tap(finder);
      await tester.pumpAndSettle();
      expect(
        expected ?? find.text('Layar lain'),
        findsOneWidget,
        reason: label,
      );
    }

    await tapMenu('Destinasi tersimpan');
    await tapMenu('Rencana', expected: find.byType(TripPlanScreen));
    await tapMenu('Checklist');
    await tapMenu('Ubah kata sandi');
    await tapMenu('Bantuan & FAQ');
    await tapMenu('Kirim masukan');
  });

  testWidgets(
    'Edit Profil menampilkan avatar, fields lengkap, dan tombol Simpan',
    (tester) async {
      await tester.binding.setSurfaceSize(_phone);
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(wrapScreen(const EditProfileScreen()));
      expect(find.text('Edit profil'), findsOneWidget);
      expect(find.text('Simpan'), findsOneWidget);
      expect(find.text('Ganti foto'), findsOneWidget);
      expect(find.text('Nama'), findsOneWidget);
      expect(find.text('Email'), findsOneWidget);
      expect(find.text('Nomor telepon'), findsOneWidget);
      expect(find.text('Kota'), findsOneWidget);
      expect(find.text('Bio'), findsOneWidget);
      expect(find.text('Simpan perubahan'), findsOneWidget);
    },
  );
}
