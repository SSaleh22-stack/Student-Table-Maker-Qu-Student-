package net.qustudent.widgets

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The app's side of the widgets (modules/qu-widgets/index.ts). */
class QuWidgetsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("QuWidgets")

    Function("setSnapshot") { json: String ->
      val context = appContext.reactContext ?: return@Function
      WidgetStore.saveSnapshot(context, json)
      Ticker.refresh(context)
      // The before-lecture alert follows the setting and the timetable in the snapshot.
      net.qustudent.widgets.car.LectureAlerts.reschedule(context)
    }

    Function("takePendingToggles") {
      val context = appContext.reactContext ?: return@Function "[]"
      WidgetStore.takePending(context)
    }

    // The app saves notebook page pictures for Android Auto only when the car will show them.
    Function("carNotebooksWanted") {
      val context = appContext.reactContext ?: return@Function false
      net.qustudent.widgets.car.CarNotebooksFlag.wanted(context)
    }

    // How wide those pictures should be: wider when an opened page fills the car's screen.
    Function("carPageWidth") {
      val context = appContext.reactContext ?: return@Function 0
      net.qustudent.widgets.car.CarNotebooksFlag.pageWidth(context)
    }
  }
}
