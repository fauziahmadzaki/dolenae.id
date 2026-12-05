import java.util.Properties
import org.gradle.api.GradleException

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

android {
    namespace = "id.dolenae.dolenae_mobile"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildFeatures {
        buildConfig = true
    }

    val googleMapsApiKey =
        (project.findProperty("googleMapsApiKey")?.toString()
            ?: System.getenv("GOOGLE_MAPS_API_KEY")
            ?: "")
    if (
        googleMapsApiKey.isNotEmpty() &&
        !Regex("[A-Za-z0-9_-]+").matches(googleMapsApiKey)
    ) {
        throw GradleException("Invalid GOOGLE_MAPS_API_KEY format.")
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "id.dolenae.dolenae_mobile"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        buildConfigField("int", "LOGICAL_BUILD_NUMBER", "${flutter.versionCode}")
        manifestPlaceholders["googleMapsApiKey"] = googleMapsApiKey
    }

    val keystorePropertiesFile = rootProject.file("key.properties")
    val requireReleaseSigning =
        (project.findProperty("requireReleaseSigning")?.toString()?.toBooleanStrictOrNull()) == true
    val allowCleartext =
        (project.findProperty("allowCleartext")?.toString()?.toBooleanStrictOrNull()) == true

    val releaseSigningConfig = if (keystorePropertiesFile.exists()) {
        if (!keystorePropertiesFile.isFile) {
            throw GradleException(
                "android/key.properties exists but is not a regular file.",
            )
        }
        val props = Properties()
        keystorePropertiesFile.reader(Charsets.UTF_8).use { props.load(it) }
        val storeFilePath = props.getProperty("storeFile") ?: ""
        val storePasswordValue = props.getProperty("storePassword") ?: ""
        val keyAliasValue = props.getProperty("keyAlias") ?: ""
        val keyPasswordValue = props.getProperty("keyPassword") ?: ""

        if (
            storeFilePath.isBlank() ||
            storePasswordValue.isBlank() ||
            keyAliasValue.isBlank() ||
            keyPasswordValue.isBlank()
        ) {
            throw GradleException(
                "android/key.properties must define non-empty storeFile, storePassword, keyAlias, and keyPassword.",
            )
        }

        val keystoreFile = rootProject.file(storeFilePath)
        if (!keystoreFile.isFile) {
            throw GradleException(
                "Release keystore file not found at: ${keystoreFile.path}",
            )
        }

        signingConfigs.create("release") {
            storeFile = keystoreFile
            storePassword = storePasswordValue
            keyAlias = keyAliasValue
            keyPassword = keyPasswordValue
        }
    } else {
        if (requireReleaseSigning) {
            throw GradleException(
                "requireReleaseSigning=true was specified, but android/key.properties was not found.",
            )
        }
        null
    }

    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
        }
        getByName("profile") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
        }
        getByName("release") {
            signingConfig = releaseSigningConfig ?: signingConfigs.getByName("debug")
            manifestPlaceholders["usesCleartextTraffic"] = if (allowCleartext) "true" else "false"
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}
