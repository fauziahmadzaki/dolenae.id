import 'dart:io';

import 'package:dolenae_mobile/src/features/categories/domain/entities/category.dart'
    as categories;
import 'package:dolenae_mobile/src/features/categories/domain/repositories/category_repository.dart';
import 'package:dolenae_mobile/src/features/categories/presentation/controllers/categories_controller.dart';

import 'package:dolenae_mobile/src/core/error/app_failure.dart';
import 'package:dolenae_mobile/src/core/result/result.dart';
import 'package:dolenae_mobile/src/features/ai/data/repositories/ai_repository_impl.dart';
import 'package:dolenae_mobile/src/features/ai/presentation/controllers/ai_controller.dart';
import 'package:dolenae_mobile/src/features/app_update/domain/entities/app_version_info.dart';
import 'package:dolenae_mobile/src/features/app_update/domain/repositories/app_update_repository.dart';
import 'package:dolenae_mobile/src/features/app_update/presentation/controllers/app_update_controller.dart';
import 'package:dolenae_mobile/src/features/app_update/presentation/widgets/app_update_gate.dart';
import 'package:dolenae_mobile/src/features/auth/domain/entities/auth_session.dart';
import 'package:dolenae_mobile/src/features/auth/domain/repositories/auth_repository.dart';
import 'package:dolenae_mobile/src/features/auth/presentation/controllers/auth_controller.dart';
import 'package:dolenae_mobile/src/features/checklist/data/repositories/checklist_repository_impl.dart';
import 'package:dolenae_mobile/src/features/checklist/presentation/controllers/checklist_controller.dart';
import 'package:dolenae_mobile/src/features/destinations/data/data_sources/destination_seed_data_source.dart';
import 'package:dolenae_mobile/src/features/destinations/domain/entities/destination.dart';
import 'package:dolenae_mobile/src/features/destinations/domain/entities/destination_catalog.dart';
import 'package:dolenae_mobile/src/features/destinations/domain/repositories/destination_repository.dart';
import 'package:dolenae_mobile/src/features/destinations/presentation/controllers/destinations_controller.dart';
import 'package:dolenae_mobile/src/features/explore/data/repositories/explore_repository_impl.dart';
import 'package:dolenae_mobile/src/features/explore/presentation/controllers/explore_controller.dart';
import 'package:dolenae_mobile/src/features/facilities/data/data_sources/facility_seed_data_source.dart';
import 'package:dolenae_mobile/src/features/facilities/domain/entities/facility.dart';
import 'package:dolenae_mobile/src/features/facilities/domain/repositories/facility_repository.dart';
import 'package:dolenae_mobile/src/features/facilities/presentation/controllers/facilities_controller.dart';
import 'package:dolenae_mobile/src/features/notifications/data/repositories/notification_repository_impl.dart';
import 'package:dolenae_mobile/src/features/notifications/presentation/controllers/notifications_controller.dart';
import 'package:dolenae_mobile/src/features/notifications/presentation/screens/notifications_screen.dart';
import 'package:dolenae_mobile/src/features/plan/data/data_sources/plan_seed_data_source.dart';
import 'package:dolenae_mobile/src/features/plan/domain/entities/trip_plan.dart';
import 'package:dolenae_mobile/src/features/plan/domain/entities/user_location.dart';
import 'package:dolenae_mobile/src/features/plan/domain/repositories/location_repository.dart';
import 'package:dolenae_mobile/src/features/plan/domain/repositories/plan_repository.dart';
import 'package:dolenae_mobile/src/features/plan/presentation/controllers/plan_controller.dart';
import 'package:dolenae_mobile/src/features/checklist/presentation/screens/add_checklist_item_screen.dart';
import 'package:dolenae_mobile/src/features/plan/domain/entities/plan_draft.dart';
import 'package:dolenae_mobile/src/features/plan/presentation/screens/plan_checklist_screen.dart';
import 'package:dolenae_mobile/src/features/plan/presentation/screens/plan_detail_screen.dart';
import 'package:dolenae_mobile/src/features/plan/presentation/screens/plan_edit_screen.dart';
import 'package:dolenae_mobile/src/features/plan/presentation/screens/select_destination_screen.dart';
import 'package:dolenae_mobile/src/features/plan/presentation/screens/trip_plan_screen.dart';
import 'package:dolenae_mobile/src/features/routes/domain/entities/route_graph.dart';
import 'package:dolenae_mobile/src/features/routes/domain/repositories/route_repository.dart';
import 'package:dolenae_mobile/src/features/routes/presentation/controllers/routes_controller.dart';
import 'package:dolenae_mobile/src/features/saved/data/repositories/saved_repository_impl.dart';
import 'package:dolenae_mobile/src/features/saved/presentation/controllers/saved_controller.dart';
import 'package:dolenae_mobile/src/features/settings/data/repositories/settings_repository_impl.dart';
import 'package:dolenae_mobile/src/features/settings/presentation/controllers/settings_controller.dart';
import 'package:dolenae_mobile/src/features/weather/domain/entities/destination_weather.dart';
import 'package:dolenae_mobile/src/features/weather/domain/repositories/weather_repository.dart';
import 'package:dolenae_mobile/src/features/weather/presentation/controllers/weather_controller.dart';
import 'package:dolenae_mobile/src/app/theme/app_theme.dart';
import 'package:dolenae_mobile/src/shared/widgets/dn_input.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:provider/provider.dart';

/// Ukuran layar uji: 390 x 844 sesuai frame hi-fi.
const phoneSize = Size(390, 844);

bool _fontsReady = false;

/// Siapkan font untuk pengujian.
///
/// Dua hal yang perlu dilakukan:
///
/// 1. Matikan pengambilan font Google di jaringan.
/// 2. Ganti font kotak bawaan `flutter_test` dengan font proporsional nyata.
///    Tanpa langkah ini setiap glyph lebarnya sama dengan ukuran font, sehingga
///    teks tampak 2x lebih lebar dan memicu `RenderFlex overflow` palsu pada
///    baris yang sebenarnya muat di perangkat.
Future<void> useTestFonts() async {
  if (_fontsReady) return;
  _fontsReady = true;

  GoogleFonts.config.allowRuntimeFetching = false;
  TestWidgetsFlutterBinding.ensureInitialized();

  final bytes = _readAnyFontBytes();
  if (bytes == null) return;

  // `google_fonts` menamai keluarganya `Inter_400` sampai `Inter_700` (dan
  // `Poppins_400` sampai `Poppins_700`) lalu menambahkan nama itu ke
  // `fontFamilyFallback`. Mendaftarkan font proporsional dengan nama yang sama
  // membuat metrik teks di test mendekati produksi, sehingga `RenderFlex overflow`
  // tidak muncul hanya karena huruf kotak bawaan `flutter test`.
  for (final family in const [
    'Inter_100',
    'Inter_200',
    'Inter_300',
    'Inter_400',
    'Inter_500',
    'Inter_600',
    'Inter_700',
    'Inter_regular',
    'Inter',
    'Poppins_300',
    'Poppins_400',
    'Poppins_500',
    'Poppins_600',
    'Poppins_700',
    'Poppins_regular',
    'Poppins',
  ]) {
    final loader = FontLoader(family)..addFont(Future.value(bytes));
    await loader.load();
  }
}

/// Font proporsional pertama yang ditemukan: dahulukan aset font bundel repo
/// agar metrik teks widget test konsisten lintas Windows, Linux CI, dan macOS,
/// lalu fallback ke font sistem OS bila belum tersedia.
ByteData? _readAnyFontBytes() {
  const candidates = <String>[
    'assets/fonts/Inter-Regular.ttf',
    'assets/fonts/Poppins-Regular.ttf',
    'apps/mobile/assets/fonts/Inter-Regular.ttf',
    'apps/mobile/assets/fonts/Poppins-Regular.ttf',
    'C:/Windows/Fonts/arial.ttf',
    'C:/Windows/Fonts/segoeui.ttf',
    'C:/Windows/Fonts/calibri.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
    '/Library/Fonts/Arial.ttf',
    '/System/Library/Fonts/Helvetica.ttc',
  ];
  for (final path in candidates) {
    final file = File(path);
    if (!file.existsSync()) continue;
    try {
      return ByteData.sublistView(file.readAsBytesSync());
    } on Object {
      continue;
    }
  }
  return null;
}

/// Kumpulan controller per-domain untuk diinjeksi ke layar saat pengujian.
class TestStores {
  TestStores({
    AuthRepository? authRepository,
    String? rememberedEmail,
    CategoryRepository? categoryRepository,
    WeatherRepository? weatherRepository,
    AppUpdateRepository? appUpdateRepository,
    List<TripPlan>? plans,
    List<Destination>? destinations,
  }) : auth = AuthController(
         repository: authRepository ?? const _TestAuthRepository(),
         initialRememberedEmail: rememberedEmail,
       ),
       categoriesController = CategoriesController(
         categoryRepository ?? const _TestCategoryRepository(),
       )..load(),
       notifications = NotificationsController(NotificationRepositoryImpl()),
       saved = SavedController(SavedRepositoryImpl()),
       ai = AiController(repository: AiRepositoryImpl()),
       settings = SettingsController(SettingsRepositoryImpl()),
       search = ExploreController(ExploreRepositoryImpl()),
       destinations = DestinationsController(
         repository: _TestDestinationRepository(
           destinations ?? DestinationSeedData.items,
         ),
         initialItems: destinations ?? DestinationSeedData.items,
       ),
       facilities = FacilitiesController(
         const _TestFacilityRepository(FacilitySeedData.facilities),
         initialFacilities: FacilitySeedData.facilities,
       ),
       routes = RoutesController(const _TestRouteRepository()),
       plan = PlanController(
         _TestPlanRepository(plans),
         AiRepositoryImpl(),
         const _TestLocationRepository(),
       ),
       checklist = ChecklistController(ChecklistRepositoryImpl()),
       weather = WeatherController(
         weatherRepository ?? const _TestWeatherRepository(),
       ),
       appUpdate = AppUpdateController(
         appUpdateRepository ?? const _TestAppUpdateRepository(),
       )..initialize();

  final AuthController auth;
  final CategoriesController categoriesController;
  final NotificationsController notifications;
  final SavedController saved;
  final AiController ai;
  final SettingsController settings;
  final ExploreController search;
  final DestinationsController destinations;
  final FacilitiesController facilities;
  final RoutesController routes;
  final PlanController plan;
  final ChecklistController checklist;
  final WeatherController weather;
  final AppUpdateController appUpdate;
}

/// Buat controller baru untuk assert terhadap perubahan state di layar.
TestStores newStore() => TestStores();

class _TestLocationRepository implements LocationRepository {
  const _TestLocationRepository();

  @override
  Future<Result<UserLocation>> detectCurrent() async => const Success(
    UserLocation(
      latitude: -6.2,
      longitude: 106.8,
      province: 'DKI Jakarta',
      city: 'Jakarta',
    ),
  );
}

class _TestPlanRepository implements PlanRepository {
  _TestPlanRepository([List<TripPlan>? plans])
    : _plans = [...(plans ?? PlanSeedData.plans)];

  List<TripPlan> _plans;
  String? userId;

  @override
  void setUserId(String? userId) {
    this.userId = userId;
  }

  @override
  Future<Result<List<TripPlan>>> load() async => Success(_plans);

  @override
  Future<Result<TripPlan>> create(TripPlan plan) async {
    final created = plan.id.isEmpty
        ? plan.copyWith(id: 'plan-test-${_plans.length + 1}')
        : plan;
    _plans = [created, ..._plans];
    return Success(created);
  }

  @override
  Future<Result<TripPlan>> update(TripPlan plan) async {
    final index = _plans.indexWhere((item) => item.id == plan.id);
    if (index >= 0) {
      _plans[index] = plan;
    } else {
      _plans = [plan, ..._plans];
    }
    return Success(plan);
  }

  @override
  Future<Result<void>> delete(String id) async {
    _plans = _plans.where((plan) => plan.id != id).toList();
    return const Success(null);
  }
}

class _TestCategoryRepository implements CategoryRepository {
  const _TestCategoryRepository();
  @override
  List<categories.Category>? get cachedItems => null;
  @override
  bool get hasCache => false;
  @override
  Future<Result<List<categories.Category>>> load({
    bool refresh = false,
  }) async =>
      const Failure(NetworkFailure('Offline', code: 'CATEGORY_OFFLINE'));
}

/// Repository destinasi sederhana yang langsung mengembalikan data seed.
class _TestDestinationRepository implements DestinationRepository {
  const _TestDestinationRepository([this.items = DestinationSeedData.items]);

  final List<Destination> items;

  @override
  Stream<DestinationCatalog> watchCatalog() {
    return Stream.value(DestinationCatalog(items: items));
  }

  @override
  Future<Result<void>> refresh() async => const Success(null);
}

/// Repository fasilitas sederhana yang langsung mengembalikan data seed.
class _TestFacilityRepository implements FacilityRepository {
  const _TestFacilityRepository(this._items);
  final List<Facility> _items;

  @override
  Future<Result<List<Facility>>> list(String destinationId) async {
    if (destinationId == 'dest-bromo' || destinationId == 'bromo') {
      return Success(_items);
    }
    final matches = _items
        .where((s) => s.destinationId == destinationId)
        .toList();
    return Success(matches);
  }

  @override
  Future<Result<Facility>> getById(String id) async {
    for (final item in _items) {
      if (item.id == id) return Success(item);
    }
    return const Failure(
      NetworkFailure('Fasilitas tidak tersedia.', code: '404'),
    );
  }
}

class _TestRouteRepository implements RouteRepository {
  const _TestRouteRepository();
  @override
  Future<Result<RouteGraph>> graph(String id) async =>
      const Success(RouteGraph(nodes: [], segments: [], routes: []));
  @override
  Future<Result<RouteProfile>> profile(String id) async =>
      const Failure(NetworkFailure('Profil jalur tidak tersedia.'));
}

/// Bungkus [child] dengan tema aplikasi, controller per-domain, dan router minimal.
///
/// Router dipasang supaya `context.push` maupun `context.pop` di dalam layar
/// tidak melempar error saat diuji; semua tujuan lain diarahkan ke [_StubScreen].
Widget wrapScreen(Widget child, {TestStores? store}) {
  final stores = store ?? TestStores();
  final navigatorKey = GlobalKey<NavigatorState>();
  final router = GoRouter(
    navigatorKey: navigatorKey,
    initialLocation: '/',
    routes: [
      GoRoute(path: '/', builder: (_, _) => child),
      GoRoute(path: '/home', builder: (_, _) => const _StubScreen()),
      GoRoute(path: '/login', builder: (_, _) => const _StubScreen()),
      GoRoute(path: '/susun/:lain', builder: (_, _) => const _StubScreen()),
      GoRoute(
        path: '/auth/forgot-password',
        builder: (_, _) => const _StubScreen(),
      ),
      GoRoute(path: '/destination/:id', builder: (_, _) => const _StubScreen()),
      GoRoute(path: '/profile', builder: (_, _) => const _StubScreen()),
      GoRoute(path: '/settings', builder: (_, _) => const _StubScreen()),
      GoRoute(
        path: '/saved/destinations',
        builder: (_, _) => const _StubScreen(),
      ),
      GoRoute(
        path: '/auth/change-password',
        builder: (_, _) => const _StubScreen(),
      ),
      GoRoute(
        path: '/settings/privacy',
        builder: (_, _) => const _StubScreen(),
      ),
      GoRoute(
        path: '/settings/notifications',
        builder: (_, _) => const _StubScreen(),
      ),
      GoRoute(path: '/settings/theme', builder: (_, _) => const _StubScreen()),
      GoRoute(path: '/settings/faq', builder: (_, _) => const _StubScreen()),
      GoRoute(
        path: '/settings/feedback',
        builder: (_, _) => const _StubScreen(),
      ),
      GoRoute(path: '/plan', builder: (_, _) => const TripPlanScreen()),
      GoRoute(
        path: '/plan/select-destination',
        builder: (_, state) {
          final extra = state.extra;
          if (extra is SelectDestinationArgs) {
            return SelectDestinationScreen(
              initialSelectedIds: extra.initialSelectedIds,
              isEditMode: extra.isEditMode,
              allowEmpty: extra.allowEmpty,
            );
          }
          final draft = extra is PlanDraft ? extra : null;
          final selectedIds = extra is Set<String> ? extra : const <String>{};
          return SelectDestinationScreen(
            draft: draft,
            initialSelectedIds: selectedIds,
          );
        },
      ),
      GoRoute(path: '/checklist', builder: (_, _) => const _StubScreen()),
      GoRoute(
        path: '/notifications',
        builder: (_, _) => const NotificationsScreen(),
      ),
      GoRoute(
        path: '/plan/:id',
        builder: (_, state) =>
            PlanDetailScreen(planId: state.pathParameters['id'] ?? ''),
        routes: [
          GoRoute(
            path: 'edit',
            builder: (_, state) =>
                PlanEditScreen(planId: state.pathParameters['id'] ?? ''),
          ),
          GoRoute(
            path: 'checklist',
            builder: (_, state) =>
                PlanChecklistScreen(planId: state.pathParameters['id'] ?? ''),
            routes: [
              GoRoute(
                path: 'add',
                builder: (_, _) => const AddChecklistItemScreen(
                  initialName: '',
                  initialNote: '',
                ),
              ),
            ],
          ),
        ],
      ),
    ],
  );
  return MultiProvider(
    providers: [
      ChangeNotifierProvider.value(value: stores.auth),
      ChangeNotifierProvider.value(value: stores.categoriesController),
      ChangeNotifierProvider.value(value: stores.notifications),
      ChangeNotifierProvider.value(value: stores.saved),
      ChangeNotifierProvider.value(value: stores.ai),
      ChangeNotifierProvider.value(value: stores.settings),
      ChangeNotifierProvider.value(value: stores.search),
      ChangeNotifierProvider.value(value: stores.destinations),
      ChangeNotifierProvider.value(value: stores.facilities),
      ChangeNotifierProvider.value(value: stores.routes),
      ChangeNotifierProvider.value(value: stores.plan),
      ChangeNotifierProvider.value(value: stores.checklist),
      ChangeNotifierProvider.value(value: stores.weather),
      ChangeNotifierProvider.value(value: stores.appUpdate),
    ],
    child: AppUpdateGate(
      navigatorKey: navigatorKey,
      child: MaterialApp.router(
        debugShowCheckedModeBanner: false,
        theme: AppTheme.light(),
        routerConfig: router,
      ),
    ),
  );
}

/// Set ukuran layar 390 x 844 dan pulihkan setelah test selesai.
Future<void> usePhone(WidgetTester tester) async {
  await tester.binding.setSurfaceSize(phoneSize);
  addTearDown(() => tester.binding.setSurfaceSize(null));
}

/// Gulir daftar panjang sampai [finder] terlihat, lalu diamkan animasi.
///
/// Dipakai untuk baris yang berada di bawah lipatan layar 844 px.
Future<void> scrollTo(WidgetTester tester, Finder finder) async {
  final scrollable = find.byType(Scrollable);
  if (scrollable.evaluate().isEmpty) {
    // Layar tanpa area gulir, misalnya empty state di dalam Column.
    return;
  }
  await tester.scrollUntilVisible(
    finder,
    240,
    scrollable: scrollable.first,
    maxScrolls: 40,
  );
  await tester.pumpAndSettle();
}

/// Kolom isian milik [label] pada [DnInput].
///
/// Label dirender sebagai [Text] terpisah dari kolomnya, jadi `widgetWithText`
/// tidak bisa dipakai; yang dilakukan adalah mencari [DnInput] induk label itu
/// lalu `TextField` di dalamnya.
Finder inputFor(String label) => find.descendant(
  of: find.ancestor(of: find.text(label), matching: find.byType(DnInput)),
  matching: find.byType(TextField),
);

/// Repository auth palsu untuk widget test: tanpa jaringan dan tanpa storage.
class _TestAuthRepository implements AuthRepository {
  const _TestAuthRepository();

  static const _user = AuthUser(
    id: 'user-1',
    name: 'Dimas Pratama',
    email: 'dimas@dolenae.id',
    role: 'wisatawan',
  );

  static const _session = AuthSession(token: 'token-uji', user: _user);

  @override
  Future<Result<AuthSession>> restore() async =>
      const Failure(AuthFailure('Sesi tidak ditemukan.'));

  @override
  Future<Result<AuthSession>> verify() async =>
      const Failure(AuthFailure('Sesi tidak ditemukan.'));

  @override
  Future<Result<AuthSession>> updateProfile({
    required String name,
    String? phone,
    String? city,
    String? bio,
    String? avatarUrl,
    bool clearAvatar = false,
  }) async {
    final nextAvatar = clearAvatar ? null : (avatarUrl ?? _user.avatarUrl);
    return Success(
      AuthSession(
        token: _session.token,
        user: AuthUser(
          id: _user.id,
          name: name,
          email: _user.email,
          role: _user.role,
          avatarUrl: nextAvatar,
          phone: phone,
          city: city,
          bio: bio,
          emailVerifiedAt: _user.emailVerifiedAt,
        ),
      ),
    );
  }

  @override
  Future<Result<AuthSession>> login({
    required String email,
    required String password,
  }) async => const Success(_session);

  @override
  Future<Result<AuthSession>> register({
    required String name,
    required String email,
    required String password,
  }) async => const Success(_session);

  @override
  Future<Result<AuthSession>> googleSignIn() async => const Failure(
    AuthFailure('Google belum dikonfigurasi.', code: 'GOOGLE_FAILED'),
  );

  @override
  Future<Result<String>> forgotPassword({required String email}) async =>
      const Success('Tautan sudah dikirim.');

  @override
  Future<Result<String>> resendVerificationEmail({
    required String email,
  }) async => const Success('Tautan verifikasi sudah dikirim.');

  @override
  Future<Result<void>> logout() async => const Success(null);

  @override
  Future<String?> readRememberedEmail() async => null;

  @override
  Future<void> writeRememberedEmail(String? email) async {}
}

class _TestWeatherRepository implements WeatherRepository {
  const _TestWeatherRepository();

  @override
  Future<Result<DestinationWeather>> getDestinationWeather(
    String destinationId,
  ) async => Success(DestinationWeather.unavailable(destinationId));
}

class _TestAppUpdateRepository implements AppUpdateRepository {
  const _TestAppUpdateRepository();

  static const _installed = InstalledAppVersion(
    version: '0.1.1',
    buildNumber: 2,
  );

  @override
  Future<InstalledAppVersion> getInstalledVersion() async => _installed;

  @override
  Future<Result<AppUpdateInfo>> checkForUpdate(
    InstalledAppVersion installed,
  ) async => Success(
    AppUpdateInfo(
      platform: 'android',
      installedVersion: installed.version,
      installedBuild: installed.buildNumber,
      latestVersion: '0.1.1',
      latestBuild: 2,
      minSupportedBuild: 1,
      updateAvailable: false,
      forceUpdate: false,
    ),
  );

  @override
  Future<int?> getDismissedBuild() async => null;

  @override
  Future<void> setDismissedBuild(int buildNumber) async {}

  @override
  Future<Result<void>> openDownloadUrl(String url) async => const Success(null);
}

/// Placeholder untuk navigasi yang tidak sedang diuji.
class _StubScreen extends StatelessWidget {
  const _StubScreen();

  @override
  Widget build(BuildContext context) {
    return const Scaffold(body: Center(child: Text('Layar lain')));
  }
}
