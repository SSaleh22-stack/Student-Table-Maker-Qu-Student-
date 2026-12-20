package net.qustudent.translate

import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.TranslateRemoteModel
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.Translator
import com.google.mlkit.nl.translate.TranslatorOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * QuTranslate (Android): on-device translation with Google ML Kit (com.google.mlkit:translate).
 *
 * The first time a language pair is used, ML Kit downloads its models (about 30 MB per language, over
 * any network); after that translation works offline. One Translator per pair is kept until the module
 * goes away.
 *
 * JS API (modules/qu-translate/index.ts):
 * - isSupported(): true.
 * - status(source, target): "installed" | "supported" (the models still need the download) | "unsupported".
 * - translate(text, source, target): the translation; rejects ERR_TRANSLATE_UNSUPPORTED (a language ML
 *   Kit does not have), ERR_TRANSLATE_DOWNLOAD (the models could not be downloaded) or ERR_TRANSLATE_FAILED.
 */
class QuTranslateModule : Module() {
  private val translators = mutableMapOf<String, Translator>()

  override fun definition() = ModuleDefinition {
    Name("QuTranslate")

    Function("isSupported") { true }

    AsyncFunction("status") { source: String, target: String, promise: Promise ->
      val s = TranslateLanguage.fromLanguageTag(source)
      val t = TranslateLanguage.fromLanguageTag(target)
      if (s == null || t == null) {
        promise.resolve("unsupported")
        return@AsyncFunction
      }
      RemoteModelManager.getInstance()
        .getDownloadedModels(TranslateRemoteModel::class.java)
        .addOnSuccessListener { models ->
          val have = models.map { it.language }.toSet()
          // English may not be listed as a downloaded model (ML Kit pivots through it): only the other
          // language decides whether the one-time download is still ahead.
          val need = listOf(s, t).filter { it != TranslateLanguage.ENGLISH }
          promise.resolve(if (have.containsAll(need)) "installed" else "supported")
        }
        .addOnFailureListener { promise.resolve("supported") }
    }

    AsyncFunction("translate") { text: String, source: String, target: String, promise: Promise ->
      val s = TranslateLanguage.fromLanguageTag(source)
      val t = TranslateLanguage.fromLanguageTag(target)
      if (s == null || t == null) {
        promise.reject("ERR_TRANSLATE_UNSUPPORTED", "No model for $source to $target", null)
        return@AsyncFunction
      }
      val translator = translatorFor(s, t)
      translator.downloadModelIfNeeded(DownloadConditions.Builder().build())
        .addOnSuccessListener {
          translator.translate(text)
            .addOnSuccessListener { out -> promise.resolve(out) }
            .addOnFailureListener { e -> promise.reject("ERR_TRANSLATE_FAILED", e.message ?: "Translation failed", e) }
        }
        .addOnFailureListener { e -> promise.reject("ERR_TRANSLATE_DOWNLOAD", e.message ?: "The languages could not be downloaded", e) }
    }

    OnDestroy {
      synchronized(translators) {
        translators.values.forEach { runCatching { it.close() } }
        translators.clear()
      }
    }
  }

  private fun translatorFor(source: String, target: String): Translator = synchronized(translators) {
    translators.getOrPut("$source>$target") {
      Translation.getClient(TranslatorOptions.Builder().setSourceLanguage(source).setTargetLanguage(target).build())
    }
  }
}
