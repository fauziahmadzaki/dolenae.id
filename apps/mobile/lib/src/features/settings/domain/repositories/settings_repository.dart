import 'package:dolenae_mobile/src/core/result/result.dart';
import 'package:dolenae_mobile/src/features/settings/domain/entities/app_settings.dart';
import 'package:dolenae_mobile/src/features/settings/domain/entities/faq_item.dart';
import 'package:dolenae_mobile/src/features/settings/domain/entities/feedback.dart';

/// App settings and static help content.
abstract interface class SettingsRepository {
  AppSettings get settings;

  List<FaqItem> get faqs;

  Future<Result<void>> submitFeedback(
    FeedbackDraft draft, {
    required String name,
    String? email,
  });

  void setTheme(ThemePreference theme);

  void setLanguage(LanguagePreference language);

  void setDataSaver(bool enabled);

  void setNotificationPreferences(NotificationPreferences preferences);

  void setPrivacyPreferences(PrivacySettings preferences);
}
