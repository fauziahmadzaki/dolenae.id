import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart' as gmaps;
import 'package:latlong2/latlong.dart';

import 'package:dolenae_mobile/src/app/theme/app_colors.dart';
import 'package:dolenae_mobile/src/core/config/app_config.dart';
import 'package:dolenae_mobile/src/features/routes/domain/entities/route_graph.dart';
import 'package:dolenae_mobile/src/features/routes/presentation/widgets/route_style.dart';
import 'package:dolenae_mobile/src/shared/widgets/google_map_type_switcher.dart';

class RouteMap extends StatefulWidget {
  RouteMap({
    super.key,
    this.graph,
    List<TrailRoute>? routes,
    this.selectedRoute,
    List<TrackNode>? nodes,
    this.height = 280,
    this.useGoogleMaps,
  }) : routes = routes ?? graph?.routes ?? const [],
       nodes = nodes ?? graph?.nodes ?? const [];

  final RouteGraph? graph;
  final List<TrailRoute> routes;
  final TrailRoute? selectedRoute;
  final List<TrackNode> nodes;
  final double height;
  final bool? useGoogleMaps;

  @override
  State<RouteMap> createState() => _RouteMapState();
}

class _RouteMapState extends State<RouteMap> {
  gmaps.MapType _mapType = gmaps.MapType.terrain;
  gmaps.GoogleMapController? _googleController;
  bool _disposed = false;

  bool get _useGoogleMaps =>
      widget.useGoogleMaps ?? AppConfig.useGoogleMapsOnCurrentPlatform;

  @override
  void didUpdateWidget(covariant RouteMap oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!_useGoogleMaps) return;
    final oldSelected = oldWidget.selectedRoute?.id;
    final newSelected = widget.selectedRoute?.id;
    if (oldSelected != newSelected ||
        oldWidget.routes.length != widget.routes.length ||
        oldWidget.nodes.length != widget.nodes.length) {
      final activeRoute = widget.selectedRoute ?? widget.routes.firstOrNull;
      unawaited(_fitCameraToPoints(_resolveFitPoints(activeRoute)));
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _googleController = null;
    super.dispose();
  }

  Future<void> _fitCameraToPoints(List<LatLng> fitPoints) async {
    final controller = _googleController;
    if (_disposed || !mounted || controller == null || fitPoints.isEmpty) {
      return;
    }
    try {
      if (fitPoints.length == 1) {
        final pt = fitPoints.first;
        await controller.moveCamera(
          gmaps.CameraUpdate.newLatLngZoom(
            gmaps.LatLng(pt.latitude, pt.longitude),
            14,
          ),
        );
        return;
      }

      final bounds = computeShortestCameraBounds(fitPoints);
      if (bounds == null) return;

      if ((bounds.northeast.latitude - bounds.southwest.latitude).abs() < 1e-6 &&
          (bounds.northeast.longitude - bounds.southwest.longitude).abs() < 1e-6) {
        await controller.moveCamera(
          gmaps.CameraUpdate.newLatLngZoom(bounds.southwest, 14),
        );
        return;
      }

      await controller.moveCamera(
        gmaps.CameraUpdate.newLatLngBounds(bounds, 40),
      );
    } on Object {
      // Abaikan error kamera jika widget/platform sudah dilepas.
    }
  }

  @override
  Widget build(BuildContext context) {
    final activeRoute = widget.selectedRoute ?? widget.routes.firstOrNull;
    final fitPoints = _resolveFitPoints(activeRoute);

    if (_useGoogleMaps) {
      return _buildGoogleMap(activeRoute, fitPoints);
    }
    return _buildFlutterMap(activeRoute, fitPoints);
  }

  Widget _buildGoogleMap(TrailRoute? activeRoute, List<LatLng> fitPoints) {
    final initialTarget = fitPoints.isNotEmpty
        ? gmaps.LatLng(fitPoints.first.latitude, fitPoints.first.longitude)
        : const gmaps.LatLng(-7.5, 110.5);

    final polylines = <gmaps.Polyline>{};
    for (final route in widget.routes) {
      if (route.points.length < 2) continue;
      final isSelected = activeRoute?.id == route.id;
      final color = isSelected
          ? routeStatusColor(route.status)
          : routeStatusColor(route.status).withValues(alpha: 0.35);
      polylines.add(
        gmaps.Polyline(
          polylineId: gmaps.PolylineId('route-${route.id}'),
          points: route.points
              .map((p) => gmaps.LatLng(p.latitude, p.longitude))
              .toList(),
          color: color,
          width: isSelected ? 5 : 3,
          zIndex: isSelected ? 2 : 1,
          patterns: routeGooglePatterns(
            status: route.status,
            surface: route.surface,
          ),
        ),
      );
    }

    final markers = widget.nodes
        .map(
          (node) => gmaps.Marker(
            markerId: gmaps.MarkerId('node-${node.id}'),
            position: gmaps.LatLng(node.point.latitude, node.point.longitude),
            infoWindow: gmaps.InfoWindow(
              title: node.name,
              snippet: node.type,
            ),
            icon: gmaps.BitmapDescriptor.defaultMarkerWithHue(
              nodeMarkerHue(node.type),
            ),
          ),
        )
        .toSet();

    return Container(
      height: widget.height,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.hairline),
      ),
      clipBehavior: Clip.antiAlias,
      child: Stack(
        children: [
          gmaps.GoogleMap(
            mapType: _mapType,
            padding: const EdgeInsets.only(top: 64),
            initialCameraPosition: gmaps.CameraPosition(
              target: initialTarget,
              zoom: fitPoints.length == 1 ? 14 : 11,
            ),
            polylines: polylines,
            markers: markers,
            rotateGesturesEnabled: false,
            zoomControlsEnabled: false,
            myLocationButtonEnabled: false,
            mapToolbarEnabled: false,
            gestureRecognizers: <Factory<OneSequenceGestureRecognizer>>{
              Factory<OneSequenceGestureRecognizer>(
                EagerGestureRecognizer.new,
              ),
            },
            onMapCreated: (controller) {
              if (_disposed || !mounted) {
                controller.dispose();
                return;
              }
              _googleController = controller;
              unawaited(_fitCameraToPoints(fitPoints));
            },
          ),
          Positioned(
            top: 8,
            left: 8,
            right: 8,
            child: Align(
              alignment: Alignment.topLeft,
              child: GoogleMapTypeSwitcher(
                value: _mapType,
                onChanged: (next) => setState(() => _mapType = next),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildFlutterMap(TrailRoute? activeRoute, List<LatLng> fitPoints) {
    final mapOptions = fitPoints.isNotEmpty
        ? MapOptions(
            initialCameraFit: CameraFit.bounds(
              bounds: LatLngBounds.fromPoints(fitPoints),
              padding: const EdgeInsets.all(32),
              maxZoom: 15,
            ),
            interactionOptions: const InteractionOptions(
              flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
            ),
          )
        : const MapOptions(
            initialCenter: LatLng(-7.5, 110.5),
            initialZoom: 11,
            interactionOptions: InteractionOptions(
              flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
            ),
          );

    final unselected = <Polyline>[];
    Polyline? selectedPolyline;

    for (final route in widget.routes) {
      if (route.points.length < 2) continue;
      final latLngs = route.points
          .map((p) => LatLng(p.latitude, p.longitude))
          .toList();
      final isSelected = activeRoute?.id == route.id;
      final color = isSelected
          ? routeStatusColor(route.status)
          : routeStatusColor(route.status).withValues(alpha: 0.35);
      final polyline = Polyline(
        points: latLngs,
        strokeWidth: isSelected ? 5.0 : 2.5,
        color: color,
        pattern: routeStrokePattern(
          status: route.status,
          surface: route.surface,
        ),
      );
      if (isSelected) {
        selectedPolyline = polyline;
      } else {
        unselected.add(polyline);
      }
    }

    final polylines = [...unselected, ?selectedPolyline];

    final markers = widget.nodes.map((node) {
      final color = nodeMarkerColor(node.type);
      return Marker(
        point: LatLng(node.point.latitude, node.point.longitude),
        width: 32,
        height: 32,
        alignment: Alignment.center,
        child: Tooltip(
          message: '${node.name} (${node.type})',
          child: Container(
            decoration: BoxDecoration(
              color: Colors.white,
              shape: BoxShape.circle,
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.2),
                  blurRadius: 4,
                  offset: const Offset(0, 2),
                ),
              ],
              border: Border.all(color: color, width: 2),
            ),
            padding: const EdgeInsets.all(4),
            child: Icon(nodeMarkerIcon(node.type), size: 16, color: color),
          ),
        ),
      );
    }).toList();

    return Container(
      height: widget.height,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.hairline),
      ),
      clipBehavior: Clip.antiAlias,
      child: FlutterMap(
        key: ValueKey(activeRoute?.id ?? 'map-default'),
        options: mapOptions,
        children: [
          TileLayer(
            urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            userAgentPackageName: 'id.dolenae.mobile',
          ),
          PolylineLayer(polylines: polylines),
          MarkerLayer(markers: markers),
          const SimpleAttributionWidget(
            source: Text('OpenStreetMap contributors'),
          ),
        ],
      ),
    );
  }

  List<LatLng> _resolveFitPoints(TrailRoute? activeRoute) {
    if (activeRoute != null && activeRoute.points.isNotEmpty) {
      return activeRoute.points
          .map((p) => LatLng(p.latitude, p.longitude))
          .toList();
    }
    final allRoutePts = widget.routes
        .expand((r) => r.points)
        .map((p) => LatLng(p.latitude, p.longitude))
        .toList();
    if (allRoutePts.isNotEmpty) return allRoutePts;
    return widget.nodes
        .map((n) => LatLng(n.point.latitude, n.point.longitude))
        .toList();
  }
}

@visibleForTesting
gmaps.LatLngBounds? computeShortestCameraBounds(List<LatLng> points) {
  if (points.isEmpty) return null;

  var minLat = points.first.latitude;
  var maxLat = points.first.latitude;
  final normalizedLngs = <double>[];

  for (final pt in points) {
    minLat = math.min(minLat, pt.latitude);
    maxLat = math.max(maxLat, pt.latitude);
    final norm = ((pt.longitude + 180.0) % 360.0 + 360.0) % 360.0 - 180.0;
    normalizedLngs.add(norm);
  }

  normalizedLngs.sort();

  var maxGap = (normalizedLngs.first + 360.0) - normalizedLngs.last;
  var west = normalizedLngs.first;
  var east = normalizedLngs.last;

  for (var i = 0; i < normalizedLngs.length - 1; i++) {
    final gap = normalizedLngs[i + 1] - normalizedLngs[i];
    if (gap > maxGap) {
      maxGap = gap;
      west = normalizedLngs[i + 1];
      east = normalizedLngs[i];
    }
  }

  return gmaps.LatLngBounds(
    southwest: gmaps.LatLng(minLat, west),
    northeast: gmaps.LatLng(maxLat, east),
  );
}
