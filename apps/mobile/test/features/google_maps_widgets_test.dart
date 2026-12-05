import 'package:dolenae_mobile/src/features/destinations/presentation/widgets/destination_location_map.dart';
import 'package:dolenae_mobile/src/features/routes/domain/entities/route_graph.dart';
import 'package:dolenae_mobile/src/features/routes/presentation/widgets/route_map.dart';
import 'package:dolenae_mobile/src/shared/widgets/google_map_type_switcher.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart' as gmaps;
import 'package:latlong2/latlong.dart';

import '../helpers/test_harness.dart';

RouteGraph _sampleGraph() {
  const node1 = TrackNode(
    id: 'n1',
    name: 'Basecamp Cemoro Lawang',
    type: 'basecamp',
    point: RoutePoint(-7.919, 112.961, 2200, 'n1'),
  );
  const node2 = TrackNode(
    id: 'n2',
    name: 'Kawah Bromo',
    type: 'puncak',
    point: RoutePoint(-7.942, 112.953, 2329, 'n2'),
  );
  const route = TrailRoute(
    id: 'r1',
    name: 'Jalur Utama',
    status: 'terverifikasi',
    surface: 'pasir',
    grade: 'sedang',
    difficulty: 'menengah',
    points: [
      RoutePoint(-7.919, 112.961, 2200, 'n1'),
      RoutePoint(-7.942, 112.953, 2329, 'n2'),
    ],
    nodeIds: ['n1', 'n2'],
    segmentIds: [],
    traversableBy: ['pejalan'],
    recommended: true,
  );
  return const RouteGraph(
    nodes: [node1, node2],
    segments: [],
    routes: [route],
  );
}

void main() {
  setUpAll(useTestFonts);

  group('RouteMap with useGoogleMaps: true', () {
    testWidgets('defaults to MapType.terrain, renders polylines/markers, and switches map types', (
      tester,
    ) async {
      await usePhone(tester);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RouteMap(
              graph: _sampleGraph(),
              useGoogleMaps: true,
            ),
          ),
        ),
      );
      await tester.pump();

      var map = tester.widget<gmaps.GoogleMap>(find.byType(gmaps.GoogleMap));
      expect(map.mapType, gmaps.MapType.terrain);
      expect(map.polylines, hasLength(1));
      expect(map.markers, hasLength(2));
      expect(map.rotateGesturesEnabled, isFalse);
      expect(map.zoomControlsEnabled, isFalse);

      await tester.tap(find.text('Peta'));
      await tester.pump();
      map = tester.widget<gmaps.GoogleMap>(find.byType(gmaps.GoogleMap));
      expect(map.mapType, gmaps.MapType.normal);

      await tester.tap(find.text('Satelit'));
      await tester.pump();
      map = tester.widget<gmaps.GoogleMap>(find.byType(gmaps.GoogleMap));
      expect(map.mapType, gmaps.MapType.hybrid);

      await tester.tap(find.text('Terrain'));
      await tester.pump();
      map = tester.widget<gmaps.GoogleMap>(find.byType(gmaps.GoogleMap));
      expect(map.mapType, gmaps.MapType.terrain);
    });

    testWidgets('handles empty and single-point graphs cleanly and disposes without error', (
      tester,
    ) async {
      await usePhone(tester);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: RouteMap(
              routes: const [],
              nodes: const [
                TrackNode(
                  id: 'n1',
                  name: 'Titik Tunggal',
                  type: 'pos',
                  point: RoutePoint(-7.919, 112.961, null, 'n1'),
                ),
              ],
              useGoogleMaps: true,
            ),
          ),
        ),
      );
      await tester.pump();
      expect(find.byType(gmaps.GoogleMap), findsOneWidget);

      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
    });
  });

  group('DestinationLocationMap with useGoogleMaps: true', () {
    testWidgets('defaults to MapType.terrain, toggles switcher, and exposes zoom/recenter controls', (
      tester,
    ) async {
      await usePhone(tester);
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: DestinationLocationMap(
              latitude: -7.9425,
              longitude: 112.953,
              destinationName: 'Gunung Bromo',
              useGoogleMaps: true,
            ),
          ),
        ),
      );
      await tester.pump();

      var map = tester.widget<gmaps.GoogleMap>(find.byType(gmaps.GoogleMap));
      expect(map.mapType, gmaps.MapType.terrain);
      expect(map.markers, hasLength(1));
      expect(map.mapToolbarEnabled, isTrue);

      await tester.tap(find.text('Peta'));
      await tester.pump();
      map = tester.widget<gmaps.GoogleMap>(find.byType(gmaps.GoogleMap));
      expect(map.mapType, gmaps.MapType.normal);

      // Tapping zoom/recenter controls when controller is null in test environment is safe
      await tester.tap(find.byTooltip('Perbesar peta'));
      await tester.tap(find.byTooltip('Perkecil peta'));
      await tester.tap(find.byTooltip('Kembali ke titik destinasi'));
      await tester.pump();

      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
    });
  });

  group('computeShortestCameraBounds', () {
    test('wraps across antimeridian (±180°) with shortest span', () {
      final bounds = computeShortestCameraBounds(const [
        LatLng(-7.5, 179.5),
        LatLng(-7.4, -179.5),
      ]);
      expect(bounds, isNotNull);
      expect(bounds!.southwest.latitude, closeTo(-7.5, 1e-6));
      expect(bounds.southwest.longitude, closeTo(179.5, 1e-6));
      expect(bounds.northeast.latitude, closeTo(-7.4, 1e-6));
      expect(bounds.northeast.longitude, closeTo(-179.5, 1e-6));
    });

    test('computes normal, identical, and empty bounds', () {
      final normal = computeShortestCameraBounds(const [
        LatLng(-7.9, 112.9),
        LatLng(-7.8, 113.1),
      ]);
      expect(normal, isNotNull);
      expect(normal!.southwest.longitude, closeTo(112.9, 1e-6));
      expect(normal.northeast.longitude, closeTo(113.1, 1e-6));

      final identical = computeShortestCameraBounds(const [
        LatLng(-7.5, 110.5),
        LatLng(-7.5, 110.5),
      ]);
      expect(identical, isNotNull);
      expect(identical!.southwest.latitude, closeTo(-7.5, 1e-6));
      expect(identical.northeast.longitude, closeTo(110.5, 1e-6));

      expect(computeShortestCameraBounds(const []), isNull);
    });
  });

  group('GoogleMapTypeSwitcher accessibility & layout', () {
    testWidgets('meets >= 48 dp touch target height and fits 320px width without overflow', (
      tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SizedBox(
              width: 320,
              child: Align(
                alignment: Alignment.topLeft,
                child: GoogleMapTypeSwitcher(
                  value: gmaps.MapType.terrain,
                  onChanged: (_) {},
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(tester.takeException(), isNull);
      for (final label in ['Terrain', 'Peta', 'Satelit']) {
        final rect = tester.getRect(
          find.ancestor(of: find.text(label), matching: find.byType(InkWell)),
        );
        expect(rect.height, greaterThanOrEqualTo(48));
      }
    });

    testWidgets('preserves >= 48 dp touch target height at 272 dp width with 2x text scale', (
      tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          home: MediaQuery(
            data: const MediaQueryData(
              size: Size(320, 640),
              textScaler: TextScaler.linear(2.0),
            ),
            child: Scaffold(
              body: SizedBox(
                width: 272,
                child: Align(
                  alignment: Alignment.topLeft,
                  child: GoogleMapTypeSwitcher(
                    value: gmaps.MapType.terrain,
                    onChanged: (_) {},
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(tester.takeException(), isNull);
      for (final label in ['Terrain', 'Peta', 'Satelit']) {
        final rect = tester.getRect(
          find.ancestor(of: find.text(label), matching: find.byType(InkWell)),
        );
        expect(rect.height, greaterThanOrEqualTo(48.0));
      }
    });
  });
}
