import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';

import 'package:dolenae_mobile/src/core/result/result.dart';
import 'package:dolenae_mobile/src/core/utils/public_https_url.dart';
import 'package:dolenae_mobile/src/features/facilities/data/models/facility_model.dart';
import 'package:dolenae_mobile/src/features/facilities/domain/entities/facility.dart';
import 'package:dolenae_mobile/src/features/facilities/domain/repositories/facility_repository.dart';
import 'package:dolenae_mobile/src/features/facilities/presentation/controllers/facilities_controller.dart';
import 'package:dolenae_mobile/src/features/facilities/presentation/screens/facility_detail_screen.dart';

class _FakeFacilityRepository implements FacilityRepository {
  _FakeFacilityRepository(this.facility);
  final Facility facility;

  @override
  Future<Result<List<Facility>>> list(String destinationId) async =>
      Success([facility]);

  @override
  Future<Result<Facility>> getById(String id) async => Success(facility);
}

void main() {
  group('public_https_url & Google Maps Place helpers', () {
    test('menerima URL HTTPS publik sah dan menolak skema/host privat', () {
      expect(isSafePublicHttpsUrl('https://homestay.example.id/info'), isTrue);
      expect(
        tryParsePublicHttpsUri('  https://homestay.example.id  ')?.toString(),
        'https://homestay.example.id',
      );
      expect(isSafePublicHttpsUrl('http://homestay.example.id'), isFalse);
      expect(isSafePublicHttpsUrl('javascript:alert(1)'), isFalse);
      expect(isSafePublicHttpsUrl('https://localhost:3000'), isFalse);
      expect(isSafePublicHttpsUrl('https://sub.localhost'), isFalse);
      expect(isSafePublicHttpsUrl('https://127.0.0.1'), isFalse);
      expect(isSafePublicHttpsUrl('https://10.0.0.1'), isFalse);
      expect(isSafePublicHttpsUrl('https://172.16.0.1'), isFalse);
      expect(isSafePublicHttpsUrl('https://192.168.1.1'), isFalse);
      expect(isSafePublicHttpsUrl('https://169.254.169.254'), isFalse);
      expect(isSafePublicHttpsUrl('https://0.0.0.0'), isFalse);
      expect(isSafePublicHttpsUrl('https://[::1]'), isFalse);
      expect(isSafePublicHttpsUrl('https://[fe80::1]'), isFalse);
      expect(isSafePublicHttpsUrl('https://[fc00::1]'), isFalse);
    });

    test('buildGoogleMapsPlaceUri menurunkan URL valid hanya untuk ID sah', () {
      expect(
        buildGoogleMapsPlaceUri('ChIJN1t_tDeuEmsRUsoyG83frY4')?.toString(),
        'https://www.google.com/maps/place/?q=place_id:ChIJN1t_tDeuEmsRUsoyG83frY4',
      );
      expect(buildGoogleMapsPlaceUri(''), isNull);
      expect(buildGoogleMapsPlaceUri('short'), isNull);
      expect(buildGoogleMapsPlaceUri('bad id'), isNull);
    });
  });

  group('FacilityModel.fromJson external link parsing', () {
    test('mem-parsing camelCase dan snake_case googlePlaceId/googleMapsUrl', () {
      final camel = FacilityModel.fromJson({
        'id': 'f-1',
        'destinationId': 'd-1',
        'name': 'Homestay Cemoro',
        'category': 'accommodation',
        'location': {'latitude': -7.94, 'longitude': 112.95},
        'googlePlaceId': 'ChIJN1t_tDeuEmsRUsoyG83frY4',
        'googleMapsUrl':
            'https://www.google.com/maps/place/?q=place_id:ChIJN1t_tDeuEmsRUsoyG83frY4',
        'website': 'https://cemoro.example.id',
      });
      expect(camel.googlePlaceId, 'ChIJN1t_tDeuEmsRUsoyG83frY4');
      expect(
        camel.resolvedGoogleMapsUri?.toString(),
        'https://www.google.com/maps/place/?q=place_id:ChIJN1t_tDeuEmsRUsoyG83frY4',
      );
      expect(
        camel.resolvedWebsiteUri?.toString(),
        'https://cemoro.example.id',
      );

      final snakeFallback = FacilityModel.fromJson({
        'id': 'f-2',
        'destinationId': 'd-1',
        'name': 'Warung Bromo',
        'category': 'food',
        'location': {'latitude': -7.94, 'longitude': 112.95},
        'google_place_id': 'ChIJa1b2c3d4e5f6g7h8i9j0k1l',
        'google_maps_url': 'http://insecure.example.id',
        'website': 'http://insecure-site.example.id',
      });
      expect(
        snakeFallback.resolvedGoogleMapsUri?.toString(),
        'https://www.google.com/maps/place/?q=place_id:ChIJa1b2c3d4e5f6g7h8i9j0k1l',
      );
      expect(snakeFallback.resolvedWebsiteUri, isNull);
    });
  });

  group('FacilityDetailScreen TAUTAN & LOKASI', () {
    Widget buildScreen(
      Facility facility, {
      Future<bool> Function(Uri uri)? onOpenUrl,
    }) {
      final controller = FacilitiesController(_FakeFacilityRepository(facility));
      return ChangeNotifierProvider<FacilitiesController>.value(
        value: controller,
        child: MaterialApp(
          home: FacilityDetailScreen(
            facilityId: facility.id,
            onOpenUrl: onOpenUrl,
          ),
        ),
      );
    }

    testWidgets('tersembunyi saat tidak ada URL valid atau hanya http', (
      tester,
    ) async {
      const unsafeFacility = Facility(
        id: 'f-unsafe',
        destinationId: 'd-1',
        name: 'Warung Tanpa Link',
        category: FacilityCategory.makanan,
        website: 'http://insecure.example.id',
        googleMapsUrl: 'http://maps.insecure.example.id',
      );

      await tester.pumpWidget(buildScreen(unsafeFacility));
      await tester.pumpAndSettle();

      expect(find.text('TAUTAN & LOKASI'), findsNothing);
      expect(find.text('Buka di Google Maps'), findsNothing);
      expect(find.text('Kunjungi Situs Web'), findsNothing);
    });

    testWidgets('tampil dengan target >= 48dp dan memanggil onOpenUrl', (
      tester,
    ) async {
      final opened = <Uri>[];
      const linkedFacility = Facility(
        id: 'f-linked',
        destinationId: 'd-1',
        name: 'Homestay Cemoro Indah',
        category: FacilityCategory.penginapan,
        googlePlaceId: 'ChIJN1t_tDeuEmsRUsoyG83frY4',
        website: 'https://cemoro.example.id',
      );

      await tester.pumpWidget(
        buildScreen(
          linkedFacility,
          onOpenUrl: (uri) async {
            opened.add(uri);
            return true;
          },
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('TAUTAN & LOKASI'), findsOneWidget);
      final mapsLabel = find.text('Buka di Google Maps');
      final webLabel = find.text('Kunjungi Situs Web');
      expect(mapsLabel, findsOneWidget);
      expect(webLabel, findsOneWidget);

      final mapsRow = find.ancestor(
        of: mapsLabel,
        matching: find.byType(InkWell),
      );
      final webRow = find.ancestor(
        of: webLabel,
        matching: find.byType(InkWell),
      );
      expect(tester.getSize(mapsRow).height, greaterThanOrEqualTo(48));
      expect(tester.getSize(webRow).height, greaterThanOrEqualTo(48));

      await tester.ensureVisible(mapsLabel);
      await tester.pumpAndSettle();
      await tester.tap(mapsLabel);
      await tester.pump();
      await tester.ensureVisible(webLabel);
      await tester.pumpAndSettle();
      await tester.tap(webLabel);
      await tester.pump();

      expect(opened.map((u) => u.toString()).toList(), [
        'https://www.google.com/maps/place/?q=place_id:ChIJN1t_tDeuEmsRUsoyG83frY4',
        'https://cemoro.example.id',
      ]);
    });
  });
}
