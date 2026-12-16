import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:dolenae_mobile/src/shared/icons/app_icons.dart';

import 'package:dolenae_mobile/src/app/theme/app_colors.dart';
import 'package:dolenae_mobile/src/app/theme/app_spacing.dart';
import 'package:dolenae_mobile/src/app/theme/app_text_styles.dart';
import 'package:dolenae_mobile/src/shared/widgets/dn_buttons.dart';

/// Onboarding: hero pine, heading, indikator slide, CTA.
class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key});

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  static const _slides = [
    (
      'PERJALANAN ALAM',
      'Temukan gunungmu, siapkan perjalanannya',
      'Informasi destinasi, akses, penginapan, sampai checklist persiapan dalam satu tempat.',
    ),
    (
      'RENCANAKAN PERJALANAN',
      'Rencanakan perjalananmu dalam satu tempat',
      'Susun rencana perjalanan, pilih destinasi dan fasilitas, lalu pantau checklist persiapanmu.',
    ),
    (
      'PERSIAPAN MATANG',
      'Siapkan semua kebutuhan sebelum berangkat',
      'Checklist perlengkapan, estimasi biaya, sampai rekomendasi AI yang membantumu lebih siap.',
    ),
  ];

  int _index = 0;
  final _pageController = PageController();

  @override
  void dispose() {
    _pageController.dispose();
    super.dispose();
  }

  double _slidesHeight(BuildContext context, double maxWidth) {
    final textScaler = MediaQuery.textScalerOf(context);
    final baseStyle = DefaultTextStyle.of(context).style;
    var maxHeight = 0.0;

    for (final (label, title, body) in _slides) {
      final labelPainter = TextPainter(
        text: TextSpan(
          text: label,
          style: baseStyle.merge(
            AppTextStyles.overline.copyWith(letterSpacing: 0),
          ),
        ),
        textDirection: TextDirection.ltr,
        textScaler: textScaler,
      )..layout(maxWidth: maxWidth);
      final titlePainter = TextPainter(
        text: TextSpan(
          text: title,
          style: baseStyle.merge(AppTextStyles.displayLg),
        ),
        textDirection: TextDirection.ltr,
        textScaler: textScaler,
      )..layout(maxWidth: maxWidth);
      final bodyPainter = TextPainter(
        text: TextSpan(
          text: body,
          style: baseStyle.merge(AppTextStyles.bodyLg),
        ),
        textDirection: TextDirection.ltr,
        textScaler: textScaler,
      )..layout(maxWidth: maxWidth);

      final total =
          labelPainter.height +
          AppSpacing.s4 +
          titlePainter.height +
          AppSpacing.s4 +
          bodyPainter.height;
      maxHeight = math.max(maxHeight, total);
    }

    return maxHeight.ceilToDouble() + 2;
  }

  Future<void> _nextSlide() async {
    await _pageController.nextPage(
      duration: const Duration(milliseconds: 320),
      curve: Curves.easeOutCubic,
    );
  }

  @override
  Widget build(BuildContext context) {
    final isLast = _index == _slides.length - 1;

    return Scaffold(
      body: ListView(
        padding: EdgeInsets.zero,
        children: [
          Container(
            constraints: const BoxConstraints(minHeight: 420),
            width: double.infinity,
            color: AppColors.primary,
            child: SafeArea(
              bottom: false,
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Container(
                    width: 72,
                    height: 72,
                    decoration: const BoxDecoration(
                      color: AppColors.primaryHover,
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(
                      AppIcons.mountainSnow,
                      size: 36,
                      color: AppColors.onPrimary,
                    ),
                  ),
                  const SizedBox(height: 18),
                  Text(
                    'Dolenae.id',
                    style: AppTextStyles.title.copyWith(
                      color: AppColors.onPrimary,
                    ),
                  ),
                  const SizedBox(height: 18),
                  Text(
                    'Discover More, Prepare Better',
                    style: AppTextStyles.bodySm.copyWith(
                      color: AppColors.canvas,
                    ),
                  ),
                ],
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(
              AppSpacing.s6,
              AppSpacing.s8,
              AppSpacing.s6,
              AppSpacing.s4,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                LayoutBuilder(
                  builder: (context, constraints) {
                    return SizedBox(
                      height: _slidesHeight(context, constraints.maxWidth),
                      child: PageView.builder(
                        controller: _pageController,
                        itemCount: _slides.length,
                        onPageChanged: (index) {
                          setState(() => _index = index);
                        },
                        itemBuilder: (context, index) {
                          final (label, title, body) = _slides[index];
                          return _SlideContent(
                            label: label,
                            title: title,
                            body: body,
                          );
                        },
                      ),
                    );
                  },
                ),
                const SizedBox(height: AppSpacing.s6),
                Semantics(
                  label: 'Langkah ${_index + 1} dari ${_slides.length}',
                  child: Row(
                    spacing: 6,
                    children: [
                      for (var i = 0; i < _slides.length; i++)
                        _Dot(active: i == _index),
                    ],
                  ),
                ),
              ],
            ),
          ),
          SafeArea(
            top: false,
            minimum: const EdgeInsets.fromLTRB(
              AppSpacing.s6,
              AppSpacing.s2,
              AppSpacing.s6,
              AppSpacing.s8,
            ),
            child: Column(
              spacing: 10,
              children: [
                DnPrimaryButton(
                  label: isLast ? 'Mulai Jelajah' : 'Lanjut',
                  onPressed: isLast ? () => context.go('/login') : _nextSlide,
                ),
                DnGhostButton(
                  label: 'Lewati',
                  onPressed: () => context.go('/home'),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _SlideContent extends StatelessWidget {
  const _SlideContent({
    required this.label,
    required this.title,
    required this.body,
  });

  final String label;
  final String title;
  final String body;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: AppTextStyles.overline.copyWith(
            color: AppColors.primary,
            letterSpacing: 0,
          ),
        ),
        const SizedBox(height: AppSpacing.s4),
        Text(title, style: AppTextStyles.displayLg),
        const SizedBox(height: AppSpacing.s4),
        Text(body, style: AppTextStyles.bodyLg),
      ],
    );
  }
}

class _Dot extends StatelessWidget {
  const _Dot({required this.active});

  final bool active;

  @override
  Widget build(BuildContext context) {
    return AnimatedContainer(
      duration: const Duration(milliseconds: 220),
      curve: Curves.easeOutCubic,
      width: active ? 24 : 8,
      height: 4,
      decoration: BoxDecoration(
        color: active ? AppColors.primary : AppColors.hairline,
        borderRadius: BorderRadius.circular(99),
      ),
    );
  }
}
