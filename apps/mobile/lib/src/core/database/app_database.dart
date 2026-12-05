import 'package:drift/drift.dart';
import 'package:dolenae_mobile/src/core/database/connection_native.dart'
    if (dart.library.js_interop) 'package:dolenae_mobile/src/core/database/connection_web.dart';

part 'app_database.g.dart';

class CachedDestinations extends Table {
  TextColumn get id => text()();
  TextColumn get slug => text()();
  TextColumn get name => text()();
  TextColumn get tagline => text().nullable()();
  TextColumn get description => text().nullable()();
  TextColumn get difficulty => text()();
  TextColumn get bestSeason => text().withDefault(const Constant('[]'))();
  TextColumn get tags => text().withDefault(const Constant('[]'))();
  TextColumn get terrain => text().withDefault(const Constant('[]'))();
  TextColumn get activities => text().withDefault(const Constant('[]'))();
  TextColumn get province => text().nullable()();
  TextColumn get regency => text().nullable()();
  TextColumn get district => text().nullable()();
  RealColumn get latitude => real().nullable()();
  RealColumn get longitude => real().nullable()();
  TextColumn get accessPoint => text().nullable()();
  TextColumn get accessDescription => text().nullable()();
  TextColumn get accessTransport => text().withDefault(const Constant('[]'))();
  TextColumn get accessDuration => text().nullable()();
  RealColumn get accessDistanceKm => real().nullable()();
  IntColumn get elevationMeters => integer().nullable()();
  TextColumn get images => text().withDefault(const Constant('[]'))();
  BoolColumn get guideRequired => boolean().nullable()();

  BoolColumn get verified => boolean().withDefault(const Constant(false))();
  TextColumn get categoryIds => text().withDefault(const Constant('[]'))();
  TextColumn get facilities => text().withDefault(const Constant('{}'))();
  TextColumn get simaksi => text().nullable()();
  IntColumn get sortOrder => integer()();

  IntColumn get lastFetched => integer()();

  IntColumn get serverUpdatedAt => integer().nullable()();

  @override
  Set<Column> get primaryKey => {id};
}

@DriftDatabase(tables: [CachedDestinations])
class AppDatabase extends _$AppDatabase {
  AppDatabase() : super(openConnection());

  AppDatabase.forTesting(super.e);

  @override
  int get schemaVersion => 5;

  @override
  MigrationStrategy get migration => MigrationStrategy(
    onUpgrade: (migrator, from, to) async {
      if (from < 3) {
        // Recreates table at current schema, marking columns added after v2 as newColumns.
        await migrator.alterTable(
          TableMigration(
            cachedDestinations,
            newColumns: [
              cachedDestinations.facilities,
              cachedDestinations.simaksi,
            ],
          ),
        );
      } else {
        if (from < 4) {
          await migrator.addColumn(
            cachedDestinations,
            cachedDestinations.facilities,
          );
        }
        if (from < 5) {
          await migrator.addColumn(
            cachedDestinations,
            cachedDestinations.simaksi,
          );
        }
      }
      if (from < 2) {
        // Cache lama mengubah guide unknown menjadi false; jangan klaim fakta.
        await customStatement(
          'UPDATE cached_destinations SET guide_required = NULL WHERE guide_required = 0',
        );
      }
    },
  );
}
