import 'package:flutter/material.dart';

import 'package:dolenae_mobile/src/app/theme/app_colors.dart';
import 'package:dolenae_mobile/src/app/theme/app_radius.dart';
import 'package:dolenae_mobile/src/app/theme/app_spacing.dart';
import 'package:dolenae_mobile/src/app/theme/app_text_styles.dart';
import 'package:dolenae_mobile/src/features/app_update/domain/entities/app_version_info.dart';
import 'package:dolenae_mobile/src/features/app_update/presentation/controllers/app_update_controller.dart';
import 'package:dolenae_mobile/src/shared/icons/app_icons.dart';

class AppUpdateDialog extends StatelessWidget {
  const AppUpdateDialog({
    super.key,
    required this.controller,
    required this.onDownload,
    required this.onRecheck,
    this.onLater,
  });

  final AppUpdateController controller;
  final void Function(AppUpdateInfo info) onDownload;
  final VoidCallback onRecheck;
  final void Function(AppUpdateInfo info)? onLater;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final info = controller.pendingPrompt;
        if (info == null) {
          return const SizedBox.shrink();
        }

        final notes = info.releaseNotes?.trim();

        return PopScope(
          canPop: !info.isForced,
          child: AlertDialog(
            backgroundColor: AppColors.surface,
            surfaceTintColor: Colors.transparent,
            elevation: 8,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(AppRadius.xl),
            ),
            insetPadding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.s6,
              vertical: AppSpacing.s6,
            ),
            scrollable: true,
            contentPadding: const EdgeInsets.all(AppSpacing.s5),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: const BoxDecoration(
                    color: AppColors.canvasSubtle,
                    shape: BoxShape.circle,
                  ),
                  alignment: Alignment.center,
                  child: Icon(
                    AppIcons.sparkles,
                    size: 22,
                    color: AppColors.primary,
                  ),
                ),
                const SizedBox(height: AppSpacing.s4),
                Text(
                  info.isForced
                      ? 'Pembaruan wajib tersedia'
                      : 'Pembaruan aplikasi tersedia',
                  style: AppTextStyles.title,
                ),
                const SizedBox(height: AppSpacing.s2),
                Text(
                  'Versi terpasang ${info.installedVersion} (${info.installedBuild}) '
                  '→ versi terbaru ${info.latestVersion} (${info.latestBuild}).',
                  style: AppTextStyles.body.copyWith(color: AppColors.body),
                ),
                if (notes != null && notes.isNotEmpty) ...[
                  const SizedBox(height: AppSpacing.s3),
                  Container(
                    padding: const EdgeInsets.all(AppSpacing.s3),
                    decoration: BoxDecoration(
                      color: AppColors.canvasSubtle,
                      borderRadius: BorderRadius.circular(AppRadius.lg),
                    ),
                    child: Text(notes, style: AppTextStyles.caption),
                  ),
                ],
                const SizedBox(height: AppSpacing.s3),
                Text(
                  info.hasValidDownloadUrl
                      ? 'Pembaruan APK rilis dapat langsung dipasang tanpa menghapus aplikasi lama.'
                      : 'Tautan unduhan otomatis belum tersedia. Silakan pasang APK rilis terbaru secara manual tanpa menghapus aplikasi lama.',
                  style: AppTextStyles.caption.copyWith(color: AppColors.body),
                ),
                const SizedBox(height: AppSpacing.s5),
                if (info.hasValidDownloadUrl)
                  FilledButton(
                    onPressed: controller.isOpeningDownload
                        ? null
                        : () => onDownload(info),
                    style: FilledButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      foregroundColor: AppColors.onPrimary,
                      minimumSize: const Size(0, 48),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(AppRadius.pill),
                      ),
                    ),
                    child: Text(
                      controller.isOpeningDownload
                          ? 'Membuka...'
                          : 'Unduh Pembaruan',
                      style: AppTextStyles.label.copyWith(
                        color: AppColors.onPrimary,
                      ),
                    ),
                  ),
                if (info.isForced) ...[
                  if (info.hasValidDownloadUrl)
                    const SizedBox(height: AppSpacing.s2),
                  OutlinedButton(
                    onPressed: controller.isChecking ? null : onRecheck,
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.ink,
                      side: const BorderSide(color: AppColors.hairline),
                      minimumSize: const Size(0, 48),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(AppRadius.pill),
                      ),
                    ),
                    child: Text(
                      controller.isChecking ? 'Memeriksa...' : 'Cek ulang',
                      style: AppTextStyles.label,
                    ),
                  ),
                ] else ...[
                  if (info.hasValidDownloadUrl)
                    const SizedBox(height: AppSpacing.s2),
                  OutlinedButton(
                    onPressed: () => onLater?.call(info),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: AppColors.ink,
                      side: const BorderSide(color: AppColors.hairline),
                      minimumSize: const Size(0, 48),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(AppRadius.pill),
                      ),
                    ),
                    child: Text(
                      info.hasValidDownloadUrl ? 'Nanti' : 'Tutup',
                      style: AppTextStyles.label,
                    ),
                  ),
                ],
              ],
            ),
          ),
        );
      },
    );
  }
}
