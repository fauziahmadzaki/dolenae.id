import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart' as gmaps;
import 'package:latlong2/latlong.dart';

import 'package:dolenae_mobile/src/app/theme/app_colors.dart';
import 'package:dolenae_mobile/src/app/theme/app_radius.dart';
import 'package:dolenae_mobile/src/app/theme/app_spacing.dart';
import 'package:dolenae_mobile/src/core/config/app_config.dart';
import 'package:dolenae_mobile/src/shared/icons/app_icons.dart';
import 'package:dolenae_mobile/src/shared/widgets/google_map_type_switcher.dart';

class DestinationLocationMap extends StatefulWidget {
  const DestinationLocationMap({
    super.key,
    required this.latitude,
    required this.longitude,
    required this.destinationName,
    this.useGoogleMaps,
  });

  final double latitude;
  final double longitude;
  final String destinationName;
  final bool? useGoogleMaps;

  @override
  State<DestinationLocationMap> createState() => _DestinationLocationMapState();
}

class _DestinationLocationMapState extends State<DestinationLocationMap> {
  final _flutterMapController = MapController();
  gmaps.GoogleMapController? _googleController;
  gmaps.MapType _mapType = gmaps.MapType.terrain;
  bool _disposed = false;

  bool get _useGoogleMaps =>
      widget.useGoogleMaps ?? AppConfig.useGoogleMapsOnCurrentPlatform;

  @override
  void dispose() {
    _disposed = true;
    _flutterMapController.dispose();
    _googleController = null;
    super.dispose();
  }

  Future<void> _zoomIn() async {
    if (_useGoogleMaps) {
      final controller = _googleController;
      if (_disposed || controller == null) return;
      try {
        await controller.animateCamera(gmaps.CameraUpdate.zoomIn());
      } on Object {
        // Abaikan error kamera jika widget sudah dilepas.
      }
      return;
    }
    _flutterMapController.move(
      _flutterMapController.camera.center,
      (_flutterMapController.camera.zoom + 1).clamp(3, 18),
    );
  }

  Future<void> _zoomOut() async {
    if (_useGoogleMaps) {
      final controller = _googleController;
      if (_disposed || controller == null) return;
      try {
        await controller.animateCamera(gmaps.CameraUpdate.zoomOut());
      } on Object {
        // Abaikan error kamera jika widget sudah dilepas.
      }
      return;
    }
    _flutterMapController.move(
      _flutterMapController.camera.center,
      (_flutterMapController.camera.zoom - 1).clamp(3, 18),
    );
  }

  Future<void> _recenter() async {
    if (_useGoogleMaps) {
      final controller = _googleController;
      if (_disposed || controller == null) return;
      try {
        await controller.animateCamera(
          gmaps.CameraUpdate.newLatLngZoom(
            gmaps.LatLng(widget.latitude, widget.longitude),
            13.0,
          ),
        );
      } on Object {
        // Abaikan error kamera jika widget sudah dilepas.
      }
      return;
    }
    _flutterMapController.move(
      LatLng(widget.latitude, widget.longitude),
      13,
    );
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(AppRadius.lg),
          child: Container(
            height: 200,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(AppRadius.lg),
              border: Border.all(color: AppColors.hairline),
            ),
            child: _useGoogleMaps ? _buildGoogleMap() : _buildFlutterMap(),
          ),
        ),
        const SizedBox(height: AppSpacing.s2),
        _DestinationMapControls(
          onZoomIn: () => unawaited(_zoomIn()),
          onZoomOut: () => unawaited(_zoomOut()),
          onRecenter: () => unawaited(_recenter()),
        ),
      ],
    );
  }

  Widget _buildGoogleMap() {
    final target = gmaps.LatLng(widget.latitude, widget.longitude);
    return Stack(
      children: [
        gmaps.GoogleMap(
          mapType: _mapType,
          padding: const EdgeInsets.only(top: 64),
          initialCameraPosition: gmaps.CameraPosition(
            target: target,
            zoom: 13.0,
          ),
          markers: {
            gmaps.Marker(
              markerId: const gmaps.MarkerId('destination-pin'),
              position: target,
              infoWindow: gmaps.InfoWindow(title: widget.destinationName),
            ),
          },
          rotateGesturesEnabled: false,
          zoomControlsEnabled: false,
          myLocationButtonEnabled: false,
          mapToolbarEnabled: true,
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
    );
  }

  Widget _buildFlutterMap() {
    return FlutterMap(
      mapController: _flutterMapController,
      options: MapOptions(
        initialCenter: LatLng(widget.latitude, widget.longitude),
        initialZoom: 13.0,
        interactionOptions: const InteractionOptions(
          flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
        ),
      ),
      children: [
        TileLayer(
          urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          userAgentPackageName: 'id.dolenae.mobile',
        ),
        MarkerLayer(
          markers: [
            Marker(
              point: LatLng(widget.latitude, widget.longitude),
              width: 38,
              height: 38,
              child: Container(
                decoration: const BoxDecoration(
                  color: AppColors.primary,
                  shape: BoxShape.circle,
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black26,
                      blurRadius: 6,
                      offset: Offset(0, 3),
                    ),
                  ],
                ),
                child: const Icon(
                  AppIcons.mapPin,
                  size: 20,
                  color: AppColors.onPrimary,
                ),
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class _DestinationMapControls extends StatelessWidget {
  const _DestinationMapControls({
    required this.onZoomIn,
    required this.onZoomOut,
    required this.onRecenter,
  });

  final VoidCallback onZoomIn;
  final VoidCallback onZoomOut;
  final VoidCallback onRecenter;

  @override
  Widget build(BuildContext context) {
    Widget button(IconData icon, String tooltip, VoidCallback onTap) {
      return Material(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(AppRadius.lg),
          child: SizedBox(
            width: 44,
            height: 44,
            child: Tooltip(
              message: tooltip,
              child: Icon(icon, size: 20, color: AppColors.ink),
            ),
          ),
        ),
      );
    }

    return Row(
      spacing: AppSpacing.s2,
      children: [
        button(AppIcons.plus, 'Perbesar peta', onZoomIn),
        button(AppIcons.minus, 'Perkecil peta', onZoomOut),
        button(AppIcons.locateFixed, 'Kembali ke titik destinasi', onRecenter),
      ],
    );
  }
}
