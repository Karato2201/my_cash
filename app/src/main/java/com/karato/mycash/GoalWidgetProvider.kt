package com.karato.mycash

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.widget.RemoteViews

/** Widget man hinh chinh: hien thi so tien can kiem them de dat muc tieu. */
class GoalWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray,
    ) {
        ExpenseTracker.init(context.applicationContext)
        appWidgetIds.forEach { id ->
            appWidgetManager.updateAppWidget(id, buildViews(context))
        }
    }

    companion object {
        fun updateAll(context: Context) {
            val appCtx = context.applicationContext
            val manager = AppWidgetManager.getInstance(appCtx)
            val ids = manager.getAppWidgetIds(ComponentName(appCtx, GoalWidgetProvider::class.java))
            if (ids.isEmpty()) return
            val views = buildViews(appCtx)
            ids.forEach { manager.updateAppWidget(it, views) }
        }

        private fun buildViews(context: Context): RemoteViews {
            val views = RemoteViews(context.packageName, R.layout.widget_goal)
            val target = ExpenseTracker.goalTarget.value
            val current = ExpenseTracker.currentBalance

            if (target <= 0L) {
                views.setTextViewText(R.id.widget_status_pill, "Chưa đặt")
                views.setTextViewText(R.id.widget_remaining_label, "MỤC TIÊU SỐ DƯ")
                views.setTextViewText(R.id.widget_remaining_value, "Chưa đặt mục tiêu")
                views.setTextColor(R.id.widget_remaining_value, Color.parseColor("#142925"))
                views.setProgressBar(R.id.widget_progress_bar, 100, 0, false)
                views.setTextViewText(
                    R.id.widget_balance_info,
                    "Số dư hiện tại: ${ExpenseTracker.formatNumber(current)} đ",
                )
            } else {
                val pct = ((current.toDouble() / target.toDouble()) * 100.0)
                    .toInt()
                    .coerceIn(0, 100)
                val remaining = (target - current).coerceAtLeast(0L)
                views.setProgressBar(R.id.widget_progress_bar, 100, pct, false)

                if (remaining == 0L) {
                    views.setTextViewText(R.id.widget_status_pill, "100% · Đã đạt")
                    views.setTextViewText(R.id.widget_remaining_label, "TRẠNG THÁI")
                    views.setTextViewText(R.id.widget_remaining_value, "Đã đạt mục tiêu!")
                    views.setTextColor(R.id.widget_remaining_value, Color.parseColor("#1F6E4B"))
                } else {
                    views.setTextViewText(R.id.widget_status_pill, "$pct%")
                    views.setTextViewText(R.id.widget_remaining_label, "CẦN KIẾM THÊM")
                    views.setTextViewText(
                        R.id.widget_remaining_value,
                        "${ExpenseTracker.formatNumber(remaining)} đ",
                    )
                    views.setTextColor(R.id.widget_remaining_value, Color.parseColor("#142925"))
                }

                views.setTextViewText(
                    R.id.widget_balance_info,
                    "Số dư: ${ExpenseTracker.formatNumber(current)} đ · Mục tiêu: ${ExpenseTracker.formatNumber(target)} đ",
                )
            }

            val intent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pending = PendingIntent.getActivity(
                context,
                0,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.widget_root, pending)
            return views
        }
    }
}
