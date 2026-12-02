import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'package:dolenae_mobile/src/core/result/result.dart';
import 'package:dolenae_mobile/src/features/app_update/domain/entities/app_version_info.dart';
import 'package:dolenae_mobile/src/features/app_update/presentation/controllers/app_update_controller.dart';
import 'package:dolenae_mobile/src/features/app_update/presentation/widgets/app_update_dialog.dart';
import 'package:dolenae_mobile/src/shared/widgets/dn_toast.dart';

class _DynamicAppUpdateDialogRoute extends DialogRoute<void> {
  _DynamicAppUpdateDialogRoute({
    required super.context,
    required this.updateController,
    required super.builder,
  }) : _shownPromptRevision = updateController.promptRevision;

  final AppUpdateController updateController;
  bool _lastDismissible = true;
  bool _isDismissing = false;
  int _shownPromptRevision;

  bool get isDismissing => _isDismissing;
  int get shownPromptRevision => _shownPromptRevision;

  void markProgrammaticRemoval() {
    _isDismissing = true;
  }

  @override
  bool get barrierDismissible =>
      !(updateController.pendingPrompt?.isForced ?? false);

  @override
  bool didPop(void result) {
    _isDismissing = true;
    return super.didPop(result);
  }

  @override
  void install() {
    super.install();
    _lastDismissible = barrierDismissible;
    _shownPromptRevision = updateController.promptRevision;
    updateController.addListener(_handlePolicyChanged);
  }

  void _handlePolicyChanged() {
    if (_isDismissing || !isActive) return;
    if (updateController.pendingPrompt != null) {
      _shownPromptRevision = updateController.promptRevision;
    }
    final nextDismissible = barrierDismissible;
    if (nextDismissible != _lastDismissible) {
      _lastDismissible = nextDismissible;
      changedInternalState();
    }
  }

  @override
  void dispose() {
    updateController.removeListener(_handlePolicyChanged);
    super.dispose();
  }
}

class AppUpdateGate extends StatefulWidget {
  const AppUpdateGate({
    super.key,
    required this.navigatorKey,
    required this.child,
    this.resumeCheckCooldown = const Duration(minutes: 30),
  });

  final GlobalKey<NavigatorState> navigatorKey;
  final Widget child;
  final Duration resumeCheckCooldown;

  @override
  State<AppUpdateGate> createState() => _AppUpdateGateState();
}

class _AppUpdateGateState extends State<AppUpdateGate>
    with WidgetsBindingObserver {
  static const _maxNavigatorRetryFrames = 10;

  AppUpdateController? _controller;
  _DynamicAppUpdateDialogRoute? _activeDialogRoute;
  bool _promptFrameScheduled = false;
  int _navigatorRetryCount = 0;
  DateTime? _lastResumeCheckAt;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncController();
  }

  @override
  void didUpdateWidget(covariant AppUpdateGate oldWidget) {
    super.didUpdateWidget(oldWidget);
    _syncController();
  }

  void _syncController() {
    final nextController = context.read<AppUpdateController>();
    if (!identical(_controller, nextController)) {
      _controller?.removeListener(_handleUpdateChanged);
      _controller = nextController;
      _controller?.addListener(_handleUpdateChanged);
      _handleUpdateChanged();
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) return;
    final now = DateTime.now();
    final last = _lastResumeCheckAt;
    if (last != null && now.difference(last) < widget.resumeCheckCooldown) {
      return;
    }
    _lastResumeCheckAt = now;
    final controller = _controller;
    if (controller != null) {
      unawaited(controller.checkForUpdate(manual: false));
    }
  }

  void _handleUpdateChanged() {
    final prompt = _controller?.pendingPrompt;
    if (prompt == null) {
      _navigatorRetryCount = 0;
      final route = _activeDialogRoute;
      if (route != null && !route.isDismissing) {
        route.markProgrammaticRemoval();
        final navigator = widget.navigatorKey.currentState;
        if (route.isActive && navigator != null) {
          navigator.removeRoute(route);
        }
        _activeDialogRoute = null;
      }
      return;
    }
    _schedulePromptIfNeeded();
  }

  void _schedulePromptIfNeeded() {
    if (_controller?.pendingPrompt == null ||
        _activeDialogRoute != null ||
        _promptFrameScheduled) {
      return;
    }

    _promptFrameScheduled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _promptFrameScheduled = false;
      if (!mounted || _activeDialogRoute != null) return;
      final controller = _controller;
      if (controller == null || controller.pendingPrompt == null) return;

      final navigator = widget.navigatorKey.currentState;
      final navContext = widget.navigatorKey.currentContext;
      if (navigator == null || navContext == null) {
        if (_navigatorRetryCount < _maxNavigatorRetryFrames) {
          _navigatorRetryCount++;
          _schedulePromptIfNeeded();
        }
        return;
      }

      _navigatorRetryCount = 0;
      _presentDialog(navigator, navContext, controller);
    });
    WidgetsBinding.instance.ensureVisualUpdate();
  }

  void _presentDialog(
    NavigatorState navigator,
    BuildContext navContext,
    AppUpdateController controller,
  ) {
    if (_activeDialogRoute != null) return;
    final route = _DynamicAppUpdateDialogRoute(
      context: navContext,
      updateController: controller,
      builder: (dialogContext) => AppUpdateDialog(
        controller: controller,
        onDownload: (info) => unawaited(_handleDownload(dialogContext, info)),
        onRecheck: () => unawaited(_handleRecheck(dialogContext)),
        onLater: (info) => unawaited(_handleLater(dialogContext, info)),
      ),
    );

    _activeDialogRoute = route;
    navigator.push(route);
    unawaited(
      route.popped.whenComplete(() {
        controller.clearPendingPrompt(
          expectedRevision: route.shownPromptRevision,
        );
      }),
    );
    unawaited(
      route.completed.whenComplete(() {
        if (identical(_activeDialogRoute, route)) {
          _activeDialogRoute = null;
        }
        if (mounted &&
            identical(_controller, controller) &&
            controller.pendingPrompt != null) {
          _schedulePromptIfNeeded();
        }
      }),
    );
  }

  Future<void> _handleDownload(
    BuildContext dialogContext,
    AppUpdateInfo info,
  ) async {
    final controller = _controller;
    if (controller == null) return;
    final result = await controller.openDownload(info);
    if (result is Failure<void> && dialogContext.mounted) {
      showDnToast(
        dialogContext,
        result.failure.message,
        type: DnToastType.gagal,
      );
    }
  }

  Future<void> _handleRecheck(BuildContext dialogContext) async {
    final controller = _controller;
    if (controller == null) return;
    final result = await controller.checkForUpdate(manual: true);
    if (result is Failure<AppUpdateInfo> && dialogContext.mounted) {
      showDnToast(
        dialogContext,
        result.failure.message,
        type: DnToastType.gagal,
      );
    }
  }

  Future<void> _handleLater(
    BuildContext dialogContext,
    AppUpdateInfo info,
  ) async {
    await _controller?.dismissPrompt(buildNumber: info.latestBuild);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _controller?.removeListener(_handleUpdateChanged);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
