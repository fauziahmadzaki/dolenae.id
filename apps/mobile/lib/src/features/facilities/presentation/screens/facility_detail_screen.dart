import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';

import 'package:dolenae_mobile/src/app/theme/app_colors.dart';
import 'package:dolenae_mobile/src/app/theme/app_radius.dart';
import 'package:dolenae_mobile/src/app/theme/app_spacing.dart';
import 'package:dolenae_mobile/src/app/theme/app_text_styles.dart';
import 'package:dolenae_mobile/src/features/facilities/domain/entities/facility.dart';
import 'package:dolenae_mobile/src/features/facilities/presentation/controllers/facilities_controller.dart';
import 'package:dolenae_mobile/src/shared/icons/app_icons.dart';
import 'package:dolenae_mobile/src/shared/widgets/dn_app_bar.dart';
import 'package:dolenae_mobile/src/shared/widgets/dn_buttons.dart';
import 'package:dolenae_mobile/src/shared/widgets/dn_media_placeholder.dart';
import 'package:dolenae_mobile/src/shared/widgets/dn_toast.dart';

/// Layar Detail Fasilitas (Node Figma: 69:1517 / 69:1597 / 69:1679).
///
/// Satu template untuk tiga jenis fasilitas; isi diambil dari
/// [Facility.infoRows], [Facility.specLabels], dan [Facility.products].
class FacilityDetailScreen extends StatefulWidget {
  const FacilityDetailScreen({
    super.key,
    this.facilityId = 'sup-homestay',
    this.onSave,
    this.onContact,
    this.onBack,
    this.onOpenUrl,
  });

  final String facilityId;
  final VoidCallback? onSave;
  final VoidCallback? onContact;
  final VoidCallback? onBack;
  final Future<bool> Function(Uri uri)? onOpenUrl;

  @override
  State<FacilityDetailScreen> createState() => _FacilityDetailScreenState();
}

class _FacilityDetailScreenState extends State<FacilityDetailScreen> {
  String get facilityId => widget.facilityId;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant FacilityDetailScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.facilityId != widget.facilityId) _load();
  }

  void _load() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) context.read<FacilitiesController>().loadDetail(facilityId);
    });
  }

  static IconData _iconFor(FacilityCategory category) => switch (category) {
    FacilityCategory.penginapan => AppIcons.bedDouble,
    FacilityCategory.transportasi => AppIcons.car,
    FacilityCategory.makanan => AppIcons.utensils,
  };

  Future<void> _openExternalUri(BuildContext context, Uri uri) async {
    var opened = false;
    try {
      opened = widget.onOpenUrl != null
          ? await widget.onOpenUrl!(uri)
          : await launchUrl(uri, mode: LaunchMode.externalApplication);
    } catch (_) {
      opened = false;
    }
    if (!opened && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Tautan tidak dapat dibuka. Periksa browser atau koneksi Anda.',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = context.watch<FacilitiesController>();
    final facility = state.resolve(facilityId);
    if (facility == null) {
      return Scaffold(
        appBar: DnAppBar(
          title: 'Fasilitas',
          showBack: true,
          onBack:
              widget.onBack ??
              () {
                if (context.canPop()) context.pop();
              },
        ),
        body: SafeArea(
          child: Center(
            child: state.detailId != facilityId || state.detailLoading
                ? const CircularProgressIndicator()
                : Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(
                        state.detailFailure?.message ??
                            'Fasilitas tidak tersedia.',
                      ),
                      TextButton(
                        onPressed: () => state.loadDetail(facilityId),
                        child: const Text('Coba lagi'),
                      ),
                    ],
                  ),
          ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: AppColors.canvas,
      appBar: DnAppBar(
        title: facility.categoryLabel,
        showBack: true,
        onBack: widget.onBack ?? () => context.pop(),
      ),
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            Expanded(
              child: ListView(
                padding: EdgeInsets.zero,
                children: [
                  _Banner(facility: facility),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(
                      AppSpacing.s5,
                      AppSpacing.s5,
                      AppSpacing.s5,
                      AppSpacing.s5,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    facility.name,
                                    style: AppTextStyles.title,
                                  ),
                                  const SizedBox(height: AppSpacing.s2),
                                  Wrap(
                                    spacing: AppSpacing.s2,
                                    runSpacing: AppSpacing.s1,
                                    crossAxisAlignment:
                                        WrapCrossAlignment.center,
                                    children: [
                                      Text(
                                        [
                                          facility.categoryLabel,
                                          if (facility.type.isNotEmpty)
                                            facility.type,
                                          if (facility
                                              .destinationName
                                              .isNotEmpty)
                                            facility.destinationName,
                                        ].join(' · '),
                                        style: AppTextStyles.bodySm,
                                      ),
                                      if (facility.verified)
                                        Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: AppSpacing.s2,
                                            vertical: 3,
                                          ),
                                          decoration: BoxDecoration(
                                            color: AppColors.success,
                                            borderRadius: BorderRadius.circular(
                                              AppRadius.pill,
                                            ),
                                          ),
                                          child: Row(
                                            mainAxisSize: MainAxisSize.min,
                                            children: [
                                              const Icon(
                                                AppIcons.badgeCheck,
                                                size: 12,
                                                color: AppColors.onPrimary,
                                              ),
                                              const SizedBox(width: 4),
                                              Text(
                                                'Terverifikasi',
                                                style: AppTextStyles.labelSm
                                                    .copyWith(
                                                      fontSize: 11,
                                                      color:
                                                          AppColors.onPrimary,
                                                    ),
                                              ),
                                            ],
                                          ),
                                        ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: AppSpacing.s3),
                            _HeaderPrice(priceLabel: facility.priceLabel),
                          ],
                        ),
                        const SizedBox(height: AppSpacing.s5),
                        _InfoGrid(rows: facility.infoRows),
                        const SizedBox(height: AppSpacing.s4),
                        Wrap(
                          spacing: AppSpacing.s2,
                          runSpacing: AppSpacing.s2,
                          children: facility.specLabels
                              .map(
                                (label) => Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: AppSpacing.s3,
                                    vertical: 4,
                                  ),
                                  decoration: BoxDecoration(
                                    color: AppColors.canvas,
                                    borderRadius: BorderRadius.circular(
                                      AppRadius.pill,
                                    ),
                                    border: Border.all(
                                      color: AppColors.hairline,
                                    ),
                                  ),
                                  child: Text(
                                    label,
                                    style: AppTextStyles.caption,
                                  ),
                                ),
                              )
                              .toList(),
                        ),
                        const SizedBox(height: AppSpacing.s4),
                        Text('TENTANG', style: AppTextStyles.overline),
                        const SizedBox(height: AppSpacing.s2),
                        Text(
                          facility.description.isEmpty
                              ? 'Belum ada deskripsi.'
                              : facility.description,
                          style: AppTextStyles.bodySm,
                        ),
                        if (facility.contactRows.isNotEmpty) ...[
                          const SizedBox(height: AppSpacing.s5),
                          Text('KONTAK', style: AppTextStyles.overline),
                          const SizedBox(height: AppSpacing.s2),
                          Container(
                            decoration: BoxDecoration(
                              color: AppColors.canvasSubtle,
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(color: AppColors.hairline),
                            ),
                            child: Column(
                              children: [
                                for (
                                  var i = 0;
                                  i < facility.contactRows.length;
                                  i++
                                ) ...[
                                  if (i > 0)
                                    const Divider(
                                      height: 1,
                                      thickness: 1,
                                      color: AppColors.hairline,
                                    ),
                                  Padding(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: AppSpacing.s4,
                                      vertical: AppSpacing.s3,
                                    ),
                                    child: Row(
                                      children: [
                                        const Icon(
                                          AppIcons.phone,
                                          size: 16,
                                          color: AppColors.primary,
                                        ),
                                        const SizedBox(width: AppSpacing.s3),
                                        Expanded(
                                          child: Text(
                                            facility.contactRows[i][0],
                                            style: AppTextStyles.bodySm,
                                          ),
                                        ),
                                        const SizedBox(width: AppSpacing.s2),
                                        Flexible(
                                          child: Text(
                                            facility.contactRows[i][1],
                                            textAlign: TextAlign.right,
                                            style: AppTextStyles.titleSm,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ],
                        if (facility.resolvedGoogleMapsUri != null ||
                            facility.resolvedWebsiteUri != null) ...[
                          const SizedBox(height: AppSpacing.s5),
                          Text('TAUTAN & LOKASI', style: AppTextStyles.overline),
                          const SizedBox(height: AppSpacing.s2),
                          _ExternalLinksCard(
                            googleMapsUri: facility.resolvedGoogleMapsUri,
                            websiteUri: facility.resolvedWebsiteUri,
                            onTapUri: (uri) => _openExternalUri(context, uri),
                          ),
                        ],
                        if (facility.products.isNotEmpty) ...[
                          const SizedBox(height: AppSpacing.s5),
                          Text('PRODUK', style: AppTextStyles.overline),
                          const SizedBox(height: AppSpacing.s2),
                          ...facility.products.map(
                            (product) => _ProductTile(product: product),
                          ),
                        ],
                        if (facility.destinationName.isNotEmpty) ...[
                          const SizedBox(height: AppSpacing.s5),
                          Text(
                            'DESTINASI TERKAIT',
                            style: AppTextStyles.overline,
                          ),
                          const SizedBox(height: AppSpacing.s2),
                          Container(
                            padding: const EdgeInsets.all(AppSpacing.s3),
                            decoration: BoxDecoration(
                              color: AppColors.canvasSubtle,
                              borderRadius: BorderRadius.circular(AppRadius.lg),
                              border: Border.all(color: AppColors.hairline),
                            ),
                            child: Row(
                              children: [
                                const Icon(
                                  AppIcons.mountain,
                                  size: 20,
                                  color: AppColors.primary,
                                ),
                                const SizedBox(width: AppSpacing.s3),
                                Expanded(
                                  child: Text(
                                    facility.destinationName,
                                    style: AppTextStyles.titleSm,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.s5,
                AppSpacing.s4,
                AppSpacing.s5,
                AppSpacing.s5,
              ),
              decoration: const BoxDecoration(
                color: AppColors.canvas,
                border: Border(top: BorderSide(color: AppColors.hairline)),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: DnOutlineButton(
                      label: 'Simpan',
                      height: 48,
                      onPressed:
                          widget.onSave ??
                          () => showDnToast(
                            context,
                            '${facility.name} disimpan',
                            type: DnToastType.sukses,
                          ),
                    ),
                  ),
                  const SizedBox(width: AppSpacing.s3),
                  Expanded(
                    flex: 2,
                    child: DnPrimaryButton(
                      label: facility.contact.isEmpty
                          ? 'Hubungi'
                          : 'Hubungi via WhatsApp',
                      icon: AppIcons.messageSquare,
                      height: 48,
                      onPressed:
                          widget.onContact ??
                          () => showDnToast(
                            context,
                            'Membuka WhatsApp ${facility.name}',
                          ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ExternalLinksCard extends StatelessWidget {
  const _ExternalLinksCard({
    required this.googleMapsUri,
    required this.websiteUri,
    required this.onTapUri,
  });

  final Uri? googleMapsUri;
  final Uri? websiteUri;
  final Future<void> Function(Uri uri) onTapUri;

  @override
  Widget build(BuildContext context) {
    final actions = <({String label, IconData icon, Uri uri})>[
      if (googleMapsUri != null)
        (
          label: 'Buka di Google Maps',
          icon: AppIcons.mapPin,
          uri: googleMapsUri!,
        ),
      if (websiteUri != null)
        (
          label: 'Kunjungi Situs Web',
          icon: AppIcons.chrome,
          uri: websiteUri!,
        ),
    ];

    return Container(
      decoration: BoxDecoration(
        color: AppColors.canvasSubtle,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(color: AppColors.hairline),
      ),
      child: Column(
        children: [
          for (var i = 0; i < actions.length; i++) ...[
            if (i > 0)
              const Divider(
                height: 1,
                thickness: 1,
                color: AppColors.hairline,
              ),
            ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 48),
              child: InkWell(
                borderRadius: BorderRadius.vertical(
                  top: i == 0 ? const Radius.circular(AppRadius.lg) : Radius.zero,
                  bottom: i == actions.length - 1
                      ? const Radius.circular(AppRadius.lg)
                      : Radius.zero,
                ),
                onTap: () => onTapUri(actions[i].uri),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.s4,
                    vertical: AppSpacing.s3,
                  ),
                  child: Row(
                    children: [
                      Icon(
                        actions[i].icon,
                        size: 18,
                        color: AppColors.primary,
                      ),
                      const SizedBox(width: AppSpacing.s3),
                      Expanded(
                        child: Text(
                          actions[i].label,
                          style: AppTextStyles.titleSm.copyWith(
                            color: AppColors.primary,
                          ),
                        ),
                      ),
                      const Icon(
                        AppIcons.externalLink,
                        size: 16,
                        color: AppColors.body,
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _Banner extends StatelessWidget {
  const _Banner({required this.facility});

  final Facility facility;

  @override
  Widget build(BuildContext context) {
    final child = facility.bannerUrl.isEmpty
        ? DnMediaPlaceholder(
            icon: _FacilityDetailScreenState._iconFor(facility.category),
            height: 220,
          )
        : Image.network(
            facility.bannerUrl,
            height: 220,
            width: double.infinity,
            fit: BoxFit.cover,
            errorBuilder: (_, _, _) => DnMediaPlaceholder(
              icon: _FacilityDetailScreenState._iconFor(facility.category),
              height: 220,
            ),
          );

    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.s4,
        AppSpacing.s3,
        AppSpacing.s4,
        0,
      ),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(AppRadius.xl),
        child: child,
      ),
    );
  }
}

class _HeaderPrice extends StatelessWidget {
  const _HeaderPrice({required this.priceLabel});

  final String priceLabel;

  @override
  Widget build(BuildContext context) {
    final slash = priceLabel.indexOf('/');
    if (slash <= 0 || slash >= priceLabel.length - 1) {
      return Text(
        priceLabel,
        textAlign: TextAlign.right,
        style: AppTextStyles.titleSm.copyWith(color: AppColors.primary),
      );
    }

    final amount = priceLabel.substring(0, slash).trimRight();
    final unit = priceLabel.substring(slash).trim();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.end,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          amount,
          style: AppTextStyles.titleSm.copyWith(color: AppColors.primary),
        ),
        Text(
          unit,
          style: AppTextStyles.caption,
        ),
      ],
    );
  }
}

class _ProductTile extends StatelessWidget {
  const _ProductTile({required this.product});

  final FacilityProduct product;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.s2),
      padding: const EdgeInsets.all(AppSpacing.s3),
      decoration: BoxDecoration(
        color: AppColors.canvasSubtle,
        borderRadius: BorderRadius.circular(AppRadius.lg),
        border: Border.all(color: AppColors.hairline),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Flexible(
                      child: Text(product.name, style: AppTextStyles.titleSm),
                    ),
                    if (!product.isActive) ...[
                      const SizedBox(width: AppSpacing.s2),
                      Text('Nonaktif', style: AppTextStyles.overline),
                    ],
                  ],
                ),
                if (product.description.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(product.description, style: AppTextStyles.bodySm),
                ],
              ],
            ),
          ),
          const SizedBox(width: AppSpacing.s2),
          Text(
            product.priceLabel,
            style: AppTextStyles.titleSm.copyWith(color: AppColors.primary),
          ),
        ],
      ),
    );
  }
}

/// Grid info 2x2 sesuai blok Info di design.
class _InfoGrid extends StatelessWidget {
  const _InfoGrid({required this.rows});

  final List<MapEntry<String, String>> rows;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        const gap = AppSpacing.s3;
        final width = (constraints.maxWidth - gap) / 2;
        return Wrap(
          spacing: gap,
          runSpacing: gap,
          children: rows
              .map(
                (row) => SizedBox(
                  width: width,
                  child: Container(
                    padding: const EdgeInsets.all(AppSpacing.s3),
                    decoration: BoxDecoration(
                      color: AppColors.canvasSubtle,
                      borderRadius: BorderRadius.circular(AppRadius.md),
                      border: Border.all(color: AppColors.hairline),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(row.key, style: AppTextStyles.overline),
                        const SizedBox(height: 2),
                        Text(row.value, style: AppTextStyles.titleSm),
                      ],
                    ),
                  ),
                ),
              )
              .toList(),
        );
      },
    );
  }
}
