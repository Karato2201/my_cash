package com.karato.mycash

import android.content.ComponentName
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/** Doc thong bao ngan hang / vi dien tu va ghi vao so chi tieu. */
class BankNotificationListener : NotificationListenerService() {

    override fun onListenerConnected() {
        // Bat lai cac thong bao vua den trong luc service bi he thong dung.
        runCatching {
            val since = System.currentTimeMillis() - 30 * 60 * 1000L
            activeNotifications?.filter { it.postTime >= since }?.forEach { handle(it) }
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        handle(sbn)
    }

    override fun onListenerDisconnected() {
        runCatching { requestRebind(ComponentName(this, BankNotificationListener::class.java)) }
    }

    private fun handle(sbn: StatusBarNotification) {
        if (sbn.packageName == packageName) return
        runCatching { ExpenseTracker.onNotificationPosted(applicationContext, sbn) }
    }
}
