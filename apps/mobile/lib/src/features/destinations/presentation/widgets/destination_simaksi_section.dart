import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import 'package:dolenae_mobile/src/app/theme/app_colors.dart';
import 'package:dolenae_mobile/src/app/theme/app_radius.dart';
import 'package:dolenae_mobile/src/app/theme/app_spacing.dart';
import 'package:dolenae_mobile/src/app/theme/app_text_styles.dart';
import 'package:dolenae_mobile/src/core/utils/formatters.dart';
import 'package:dolenae_mobile/src/features/destinations/domain/entities/destination_simaksi.dart';
import 'package:dolenae_mobile/src/shared/icons/app_icons.dart';
import 'package:dolenae_mobile/src/shared/widgets/dn_toast.dart';

/// Kartu informasi SIMAKSI / izin masuk resmi + tombol redirect aman.
class DestinationSimaksiSection extends StatelessWidget {
  const DestinationSimaksiSection({
    super.key,
    required this.simaksi,
    this.onOpenUrl,
  });

  final DestinationSimaksi? simaksi;
  final Future<bool> Function(String url)? onOpenUrl;

  Future<void> _handleOpenUrl(BuildContext context, String url) async {
    if (!DestinationSimaksi.isSafePublicHttpsUrl(url)) {
      showDnToast(
        context,
        'Tautan resmi tidak dapat dibuka. Periksa browser atau koneksi Anda.',
        type: DnToastType.gagal,
      );
      return;
    }

    var opened = false;
    try {
      opened = onOpenUrl != null
          ? await onOpenUrl!(url)
          : await launchUrl(
              Uri.parse(url),
              mode: LaunchMode.externalApplication,
            );
    } catch (_) {
      opened = false;
    }

    if (!opened && context.mounted) {
      showDnToast(
        context,
        'Tautan resmi tidak dapat dibuka. Periksa browser atau koneksi Anda.',
        type: DnToastType.gagal,
      );
    }
  }

  String? _formatVerifiedAt(String? raw) {
    if (raw == null || raw.trim().isEmpty) return null;
    final parsed = DateTime.tryParse(raw.trim());
    if (parsed == null) return null;
    final local = parsed.toUtc().add(const Duration(hours: 7));
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'Mei',
      'Jun',
      'Jul',
      'Agu',
      'Sep',
      'Okt',
      'Nov',
      'Des',
    ];
    return '${local.day} ${months[local.month - 1]} ${local.year}';
  }

  @override
  Widget build(BuildContext context) {
    final data = simaksi;
    if (data == null || !data.hasInfo) {
      return const SizedBox.shrink();
    }

    final host = data.safeHost;
    final verifiedLabel = _formatVerifiedAt(data.verifiedAt);

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.s4),
      child: Container(
        padding: const EdgeInsets.all(AppSpacing.s4),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(AppRadius.lg),
          border: Border.all(color: AppColors.hairline),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(
                  AppIcons.shield,
                  size: 20,
                  color: AppColors.primary,
                ),
                const SizedBox(width: AppSpacing.s2),
                Expanded(
                  child: Text(
                    'SIMAKSI & Izin Masuk',
                    style: AppTextStyles.titleSm,
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.s3,
                    vertical: AppSpacing.s1,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.canvasSubtle,
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                    border: Border.all(color: AppColors.hairline),
                  ),
                  child: Text(
                    data.required ? 'Wajib SIMAKSI' : 'Info Tiket & Izin',
                    style: AppTextStyles.caption.copyWith(
                      fontWeight: FontWeight.w600,
                      color: data.required ? AppColors.accent : AppColors.ink,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.s3),
            if (data.provider != null)
              _InfoRow(label: 'Pengelola', value: data.provider!),
            if (data.feeWeekday != null)
              _InfoRow(
                label: 'Tarif Hari Kerja',
                value: 'Rp ${formatThousands(data.feeWeekday!)}',
              ),
            if (data.feeWeekend != null)
              _InfoRow(
                label: 'Tarif Akhir Pekan',
                value: 'Rp ${formatThousands(data.feeWeekend!)}',
              ),
            if (data.quotaInfo != null)
              _InfoRow(label: 'Kuota', value: data.quotaInfo!),
            if (data.requirements.isNotEmpty) ...[
              const SizedBox(height: AppSpacing.s2),
              Text(
                'Syarat Wajib',
                style: AppTextStyles.label.copyWith(color: AppColors.ink),
              ),
              const SizedBox(height: AppSpacing.s1),
              for (final req in data.requirements)
                Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('• ', style: AppTextStyles.bodySm),
                      Expanded(child: Text(req, style: AppTextStyles.bodySm)),
                    ],
                  ),
                ),
            ],
            if (data.notes != null) ...[
              const SizedBox(height: AppSpacing.s2),
              Text(data.notes!, style: AppTextStyles.caption),
            ],
            if (verifiedLabel != null) ...[
              const SizedBox(height: AppSpacing.s2),
              Row(
                children: [
                  const Icon(
                    AppIcons.badgeCheck,
                    size: 16,
                    color: AppColors.success,
                  ),
                  const SizedBox(width: AppSpacing.s1),
                  Text(
                    'Diverifikasi $verifiedLabel',
                    style: AppTextStyles.caption,
                  ),
                ],
              ),
            ],
            if (data.hasSafeUrl && host != null) ...[
              const SizedBox(height: AppSpacing.s3),
              SizedBox(
                width: double.infinity,
                child: FilledButton.icon(
                  onPressed: () => _handleOpenUrl(context, data.url!),
                  style: FilledButton.styleFrom(
                    minimumSize: const Size.fromHeight(48),
                    backgroundColor: AppColors.primary,
                    foregroundColor: AppColors.onPrimary,
                    shape: const StadiumBorder(),
                  ),
                  icon: const Icon(AppIcons.externalLink, size: 18),
                  label: Text(
                    verifiedLabel != null
                        ? 'Daftar / Cek SIMAKSI Resmi'
                        : 'Buka Tautan SIMAKSI',
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.s2),
              Center(
                child: Text(
                  verifiedLabel != null
                      ? 'Tujuan resmi: $host'
                      : 'Tujuan eksternal (belum diverifikasi): $host',
                  style: AppTextStyles.caption,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.s1),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(flex: 4, child: Text(label, style: AppTextStyles.bodySm)),
          const SizedBox(width: AppSpacing.s2),
          Expanded(
            flex: 6,
            child: Text(
              value,
              textAlign: TextAlign.right,
              style: AppTextStyles.label.copyWith(color: AppColors.ink),
            ),
          ),
        ],
      ),
    );
  }
}
