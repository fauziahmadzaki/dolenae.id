package id.dolenae.dolenae_mobile

import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(
            flutterEngine.dartExecutor.binaryMessenger,
            "id.dolenae.dolenae_mobile/app_build",
        ).setMethodCallHandler { call, result ->
            if (call.method == "getLogicalBuildNumber") {
                result.success(BuildConfig.LOGICAL_BUILD_NUMBER)
            } else {
                result.notImplemented()
            }
        }
    }
}
