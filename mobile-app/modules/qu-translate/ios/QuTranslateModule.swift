import ExpoModulesCore
import SwiftUI
import UIKit

#if canImport(Translation)
  import Translation
#endif

/// Rejection codes the JS side reads (src/notebook/translate/translator.ts).
enum TranslateCode {
  /// This iOS has no translation sessions (before iOS 18).
  static let unsupported = "ERR_TRANSLATE_UNSUPPORTED"
  /// The task was cancelled (the screen went away, or the student closed the download sheet).
  static let cancelled = "ERR_TRANSLATE_CANCELLED"
  /// The framework failed (languages not downloaded, no network for the download, ...).
  static let failed = "ERR_TRANSLATE_FAILED"
  /// The hidden view that runs the task never started (no window to put it in).
  static let host = "ERR_TRANSLATE_HOST"
}

struct TranslateFailure: Error {
  let code: String
  let message: String
}

/**
 QuTranslate (iOS): on-device translation with Apple's Translation framework.

 Apple gives a TranslationSession only to a SwiftUI view (`.translationTask`, iOS 18), so a 1x1,
 almost transparent hosting controller is added to the frontmost view controller and runs every
 request, one at a time (TranslationHost). The first time a language pair is used, the system shows
 its own sheet to download the languages; after that translation works offline.

 JS API (modules/qu-translate/index.ts):
 - isSupported(): Bool (sync): iOS 18 or newer.
 - status(source, target): "installed" | "supported" (needs the one-time download) | "unsupported".
 - translate(text, source, target): the translation, or a rejection with a TranslateCode.
 */
public class QuTranslateModule: Module {
  public func definition() -> ModuleDefinition {
    Name("QuTranslate")

    Function("isSupported") { () -> Bool in
      return QuTranslateModule.supported
    }

    AsyncFunction("status") { (source: String, target: String, promise: Promise) in
      #if canImport(Translation)
        if #available(iOS 18.0, *) {
          Task {
            let status = await LanguageAvailability().status(
              from: Locale.Language(identifier: source), to: Locale.Language(identifier: target))
            switch status {
            case .installed: promise.resolve("installed")
            case .supported: promise.resolve("supported")
            case .unsupported: promise.resolve("unsupported")
            @unknown default: promise.resolve("unsupported")
            }
          }
          return
        }
      #endif
      promise.resolve("unsupported")
    }

    AsyncFunction("translate") { (text: String, source: String, target: String, promise: Promise) in
      #if canImport(Translation)
        if #available(iOS 18.0, *) {
          Task { @MainActor in
            TranslationHost.shared.enqueue(text: text, source: source, target: target) { result in
              switch result {
              case .success(let out): promise.resolve(out)
              case .failure(let f): promise.reject(f.code, f.message)
              }
            }
          }
          return
        }
      #endif
      promise.reject(TranslateCode.unsupported, "Translation needs iOS 18 or newer")
    }
    .runOnQueue(.main)
  }

  static var supported: Bool {
    #if canImport(Translation)
      if #available(iOS 18.0, *) { return true }
    #endif
    return false
  }
}

#if canImport(Translation)
  /// Owns the hidden view and the queue of requests; everything runs on the main actor.
  @available(iOS 18.0, *)
  @MainActor
  final class TranslationHost: ObservableObject {
    static let shared = TranslationHost()

    /// The pair of the request being run; a new value (or invalidate()) starts the view's task.
    @Published var configuration: TranslationSession.Configuration?

    private struct Job {
      let text: String
      let source: Locale.Language
      let target: Locale.Language
      let done: (Result<String, TranslateFailure>) -> Void
    }

    private var jobs: [Job] = []
    /// True from start() until the view's task picks the job up (guards against stray task runs).
    private var awaitingRun = false
    private var watchdog: Task<Void, Never>?
    private weak var controller: UIViewController?

    /// If the view's task has not started by then, the request fails (ERR_TRANSLATE_HOST).
    private static let startTimeout: TimeInterval = 10

    func enqueue(
      text: String, source: String, target: String, done: @escaping (Result<String, TranslateFailure>) -> Void
    ) {
      jobs.append(
        Job(
          text: text, source: Locale.Language(identifier: source), target: Locale.Language(identifier: target),
          done: done))
      if jobs.count == 1 { start() }
    }

    /// Runs the first job: (re)attaches the view, then sets or invalidates the configuration.
    private func start() {
      guard let job = jobs.first else { return }
      let fresh = attach()
      awaitingRun = true
      if !fresh, let current = configuration, current.source == job.source, current.target == job.target {
        configuration?.invalidate()
      } else {
        configuration = TranslationSession.Configuration(source: job.source, target: job.target)
      }
      armWatchdog()
    }

    /// Called by the view's task with a session for the current configuration.
    func run(_ session: TranslationSession) async {
      guard awaitingRun, let job = jobs.first else { return }
      awaitingRun = false
      watchdog?.cancel()
      watchdog = nil
      do {
        // Asks for the one-time language download first when the pair is not installed yet.
        let response = try await session.translate(job.text)
        finish(.success(response.targetText))
      } catch is CancellationError {
        finish(.failure(TranslateFailure(code: TranslateCode.cancelled, message: "Translation was cancelled")))
      } catch {
        finish(.failure(TranslateFailure(code: TranslateCode.failed, message: String(describing: error))))
      }
    }

    private func finish(_ result: Result<String, TranslateFailure>) {
      guard !jobs.isEmpty else { return }
      let job = jobs.removeFirst()
      job.done(result)
      if !jobs.isEmpty { start() }
    }

    private func armWatchdog() {
      watchdog?.cancel()
      let wait = UInt64(TranslationHost.startTimeout * 1_000_000_000)
      watchdog = Task { @MainActor [weak self] in
        try? await Task.sleep(nanoseconds: wait)
        guard !Task.isCancelled, let self, self.awaitingRun else { return }
        self.awaitingRun = false
        self.finish(.failure(TranslateFailure(code: TranslateCode.host, message: "The translation view did not start")))
      }
    }

    /**
     Puts the hidden view into the frontmost view controller (the download sheet is presented from it).
     Returns true when the view was (re)attached: it then starts its task when it appears, with the
     configuration set right after.
     */
    @discardableResult
    private func attach() -> Bool {
      guard let top = Self.frontmost() else { return false }
      if let current = controller, current.parent === top, current.view.window != nil { return false }
      if let old = controller {
        old.willMove(toParent: nil)
        old.view.removeFromSuperview()
        old.removeFromParent()
      }
      let hosting = UIHostingController(rootView: TranslationHostView(host: self))
      hosting.view.frame = CGRect(x: 0, y: 0, width: 1, height: 1)
      hosting.view.backgroundColor = .clear
      hosting.view.isUserInteractionEnabled = false
      // Not isHidden: a hidden view might never start its task.
      hosting.view.alpha = 0.011
      hosting.view.accessibilityElementsHidden = true
      top.addChild(hosting)
      top.view.addSubview(hosting.view)
      hosting.didMove(toParent: top)
      controller = hosting
      return true
    }

    private static func frontmost() -> UIViewController? {
      let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
      let active = scenes.filter { $0.activationState == .foregroundActive }
      let windows = (active.isEmpty ? scenes : active).flatMap { $0.windows }
      let window = windows.first { $0.isKeyWindow } ?? windows.first
      var vc = window?.rootViewController
      while let presented = vc?.presentedViewController, !presented.isBeingDismissed {
        vc = presented
      }
      return vc
    }
  }

  /// The invisible view whose translation task runs the requests.
  @available(iOS 18.0, *)
  struct TranslationHostView: View {
    @ObservedObject var host: TranslationHost

    var body: some View {
      Color.clear
        .frame(width: 1, height: 1)
        .translationTask(host.configuration) { session in
          await host.run(session)
        }
    }
  }
#endif
