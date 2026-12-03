import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:dolenae_mobile/src/features/destinations/domain/entities/destination_simaksi.dart';
import 'package:dolenae_mobile/src/features/destinations/presentation/widgets/destination_simaksi_section.dart';

void main() {
  Widget wrap(Widget child) {
    return MaterialApp(home: Scaffold(body: SingleChildScrollView(child: child)));
  }

  testWidgets('tersembunyi saat simaksi null atau kosong', (tester) async {
    await tester.pumpWidget(
      wrap(const DestinationSimaksiSection(simaksi: null)),
    );
    expect(find.text('SIMAKSI & Izin Masuk'), findsNothing);

    await tester.pumpWidget(
      wrap(const DestinationSimaksiSection(simaksi: DestinationSimaksi())),
    );
    expect(find.text('SIMAKSI & Izin Masuk'), findsNothing);
  });

  testWidgets('menampilkan data SIMAKSI, hostname, dan memanggil onOpenUrl', (
    tester,
  ) async {
    String? openedUrl;
    const simaksi = DestinationSimaksi(
      required: true,
      url: 'https://booking.bromotenggersemeru.org/daftar',
      provider: 'BBTNBTS',
      feeWeekday: 29000,
      feeWeekend: 34000,
      quotaInfo: 'Kuota 2.500/hari',
      requirements: ['KTP asli', 'Surat sehat'],
      notes: 'Booking H-1',
      verifiedAt: '2026-12-01T00:00:00.000Z',
    );

    await tester.pumpWidget(
      wrap(
        DestinationSimaksiSection(
          simaksi: simaksi,
          onOpenUrl: (url) async {
            openedUrl = url;
            return true;
          },
        ),
      ),
    );

    expect(find.text('SIMAKSI & Izin Masuk'), findsOneWidget);
    expect(find.text('Wajib SIMAKSI'), findsOneWidget);
    expect(find.text('BBTNBTS'), findsOneWidget);
    expect(find.text('Rp 29.000'), findsOneWidget);
    expect(find.text('Rp 34.000'), findsOneWidget);
    expect(find.text('Kuota 2.500/hari'), findsOneWidget);
    expect(find.text('KTP asli'), findsOneWidget);
    expect(find.text('Tujuan resmi: booking.bromotenggersemeru.org'), findsOneWidget);

    await tester.tap(find.text('Daftar / Cek SIMAKSI Resmi'));
    await tester.pumpAndSettle();

    expect(openedUrl, 'https://booking.bromotenggersemeru.org/daftar');
  });

  testWidgets('menyembunyikan CTA untuk URL non-HTTPS, localhost, atau IP', (
    tester,
  ) async {
    for (final unsafeUrl in [
      'http://booking.bromotenggersemeru.org/',
      'https://localhost/simaksi',
      'https://127.0.0.1/simaksi',
      'https://0x7f.0.0.1/simaksi',
      'https://münchen.de/simaksi',
      'https://example.com:0443/simaksi',
      'https://g%6fogle.com/',
      'https://boo\u212Aing.example.go.id/simaksi',
      'https://\u0130stanbul.example.com/simaksi',
    ]) {
      await tester.pumpWidget(
        wrap(
          DestinationSimaksiSection(
            simaksi: DestinationSimaksi(
              required: true,
              url: unsafeUrl,
              provider: 'Pengelola Uji',
            ),
          ),
        ),
      );

      expect(find.text('SIMAKSI & Izin Masuk'), findsOneWidget);
      expect(find.text('Daftar / Cek SIMAKSI Resmi'), findsNothing);
      expect(find.text('Buka Tautan SIMAKSI'), findsNothing);
    }

    expect(
      DestinationSimaksi.isSafePublicHttpsUrl(
        'https://xn--mnchen-3ya.de/simaksi',
      ),
      isTrue,
    );
    expect(
      const DestinationSimaksi(
        url: 'https://XN--MNCHEN-3YA.DE/simaksi',
      ).safeHost,
      'xn--mnchen-3ya.de',
    );
  });

  testWidgets('memakai label netral sebelum terverifikasi', (tester) async {
    await tester.pumpWidget(
      wrap(
        const DestinationSimaksiSection(
          simaksi: DestinationSimaksi(
            required: true,
            url: 'https://booking.bromotenggersemeru.org/',
            verifiedAt: null,
          ),
        ),
      ),
    );

    expect(find.text('Buka Tautan SIMAKSI'), findsOneWidget);
    expect(
      find.text(
        'Tujuan eksternal (belum diverifikasi): booking.bromotenggersemeru.org',
      ),
      findsOneWidget,
    );
    expect(find.text('Daftar / Cek SIMAKSI Resmi'), findsNothing);
  });

  testWidgets('menampilkan toast gagal saat launcher gagal membuka URL', (
    tester,
  ) async {
    await tester.pumpWidget(
      wrap(
        DestinationSimaksiSection(
          simaksi: const DestinationSimaksi(
            required: true,
            url: 'https://booking.bromotenggersemeru.org/',
          ),
          onOpenUrl: (_) async => false,
        ),
      ),
    );

    await tester.tap(find.text('Buka Tautan SIMAKSI'));
    await tester.pump();

    expect(
      find.text(
        'Tautan resmi tidak dapat dibuka. Periksa browser atau koneksi Anda.',
      ),
      findsOneWidget,
    );
  });
}
