package net.qustudent.textshare

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Environment
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException

/** The gallery album exported images go to (Pictures/QU Student). */
private const val ALBUM = "QU Student"

/**
 * Hands the app's export files to the rest of the phone, where expo-sharing falls short:
 * - `shareFilesAsync`: several files in one share sheet (expo-sharing shares one file at a time).
 * - `openFileAsync`: opens a file in the app that views its type (ACTION_VIEW). The share sheet
 *   (ACTION_SEND) offers no calendar for an .ics: Samsung Calendar only imports one through
 *   ACTION_VIEW, and Google Calendar takes no files at all.
 * - `saveImageAsync`: copies an image into the gallery. The share sheet has no "save to gallery".
 *
 * The files must be inside the app's cache or files folder: their content:// URIs come from
 * expo-sharing's FileProvider ("<package>.SharingFileProvider"), whose paths cover both. Sharing
 * and opening resolve once the other app's window is up (Android does not report what was picked);
 * the caller deletes the files later, as it does for expo-sharing.
 */
class TextShareModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TextShare")

    AsyncFunction("shareFilesAsync") { paths: List<String>, mimeType: String?, title: String?, promise: Promise ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      if (paths.isEmpty()) throw CodedException("ERR_TEXT_SHARE_NO_FILE", "There is no file to share", null)
      val uris = ArrayList<Uri>()
      for (p in paths) uris.add(contentUri(context, existingFile(p)))

      val send = Intent(Intent.ACTION_SEND_MULTIPLE).apply {
        type = mimeType ?: "*/*"
        putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
        // The ClipData carries the read grant to whichever app is picked.
        val clip = ClipData.newRawUri(null, uris[0])
        for (i in 1 until uris.size) clip.addItem(ClipData.Item(uris[i]))
        clipData = clip
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      val chooser = Intent.createChooser(send, title).apply {
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      appContext.throwingActivity.startActivity(chooser)
      promise.resolve(true)
    }

    // No chooser: one app that views the type opens straight away, several get Android's own "Open
    // with" list (with "Always"), and none throws, which a chooser would hide behind an empty sheet.
    // startActivity is not limited by package visibility, so no <queries> entry is needed.
    AsyncFunction("openFileAsync") { path: String, mimeType: String? ->
      val activity = appContext.throwingActivity
      val uri = contentUri(activity, existingFile(path))
      val view = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, mimeType ?: activity.contentResolver.getType(uri))
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      try {
        activity.startActivity(view)
      } catch (e: ActivityNotFoundException) {
        throw CodedException("ERR_TEXT_SHARE_NO_APP", "No app on this phone opens this file", e)
      }
      true
    }

    // MediaStore takes the app's own new images without any permission on Android 10 and later
    // (minSdk is 32). Resolves with the image's content:// URI.
    AsyncFunction("saveImageAsync") { path: String, displayName: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val file = existingFile(path)
      val resolver = context.contentResolver
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, displayName)
        put(MediaStore.MediaColumns.MIME_TYPE, MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "image/png")
        put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/$ALBUM")
        // Hidden from the gallery until it is written in full.
        put(MediaStore.MediaColumns.IS_PENDING, 1)
      }
      val item = resolver.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values)
        ?: throw CodedException("ERR_TEXT_SHARE_SAVE", "The gallery did not take the image", null)
      try {
        val out = resolver.openOutputStream(item) ?: throw IOException("The gallery gave no place to write the image")
        out.use { o -> file.inputStream().use { it.copyTo(o) } }
        resolver.update(item, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
      } catch (e: Exception) {
        // No half-written picture left in the gallery.
        resolver.delete(item, null, null)
        throw CodedException("ERR_TEXT_SHARE_SAVE", "Could not save the image to the gallery", e)
      }
      item.toString()
    }
  }

  /** A file from JS ("file:///…", percent-encoded as expo-file-system writes it, or a plain path) that exists. */
  private fun existingFile(p: String): File {
    val path = if (p.startsWith("file://")) Uri.parse(p).path else p
    val file = File(path ?: "")
    if (!file.isFile) throw CodedException("ERR_TEXT_SHARE_NO_FILE", "A file to share does not exist", null)
    return file
  }

  private fun contentUri(context: Context, file: File): Uri =
    FileProvider.getUriForFile(context, context.applicationInfo.packageName + ".SharingFileProvider", file)
}
