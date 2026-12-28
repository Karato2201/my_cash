package com.karato.mycash

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** So chi tieu: giao dien web (assets/web), du lieu that lay tu [ExpenseTracker]. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun WebExpenseScreen(context: Context, onExit: () -> Unit) {
    remember { ExpenseTracker.init(context) }
    val exit by rememberUpdatedState(onExit)
    var web by remember { mutableStateOf<WebView?>(null) }
    var fileCallback by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }
    var photoUri by rememberSaveable { mutableStateOf<String?>(null) }

    fun deliver(uri: Uri?) {
        fileCallback?.onReceiveValue(uri?.let { arrayOf(it) })
        fileCallback = null
    }

    val pickImage = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { deliver(it) }
    val takePhoto = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        deliver(if (ok) photoUri?.let(Uri::parse) else null)
    }

    // Nut Back: dong hop thoai / ve trang chu trong web, het cho moi thoat app.
    BackHandler {
        val view = web
        if (view == null) exit()
        else view.evaluateJavascript("window.nativeBack ? window.nativeBack() : Android.exit()", null)
    }

    AndroidView(
        modifier = Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().imePadding(),
        factory = { ctx ->
            WebView(ctx).apply {
                // Bat buoc MATCH_PARENT: mac dinh WebView co theo noi dung, 100dvh trong CSS thanh 0.
                layoutParams = android.view.ViewGroup.LayoutParams(
                    android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                    android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                )
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
                webViewClient = WebViewClient()
                webChromeClient = object : WebChromeClient() {
                    override fun onShowFileChooser(
                        view: WebView,
                        callback: ValueCallback<Array<Uri>>,
                        params: FileChooserParams,
                    ): Boolean {
                        fileCallback?.onReceiveValue(null)
                        fileCallback = callback
                        runCatching {
                            if (params.isCaptureEnabled) {
                                val dir = File(ctx.cacheDir, "receipts").apply { mkdirs() }
                                val uri = FileProvider.getUriForFile(
                                    ctx, "${ctx.packageName}.receipts", File(dir, "receipt.jpg"),
                                )
                                photoUri = uri.toString()
                                takePhoto.launch(uri)
                            } else {
                                pickImage.launch("image/*")
                            }
                        }.onFailure { deliver(null) }
                        return true
                    }
                }
                addJavascriptInterface(Bridge(ctx.applicationContext) { exit() }, "Android")
                loadUrl("file:///android_asset/web/index.html")
                web = this
            }
        },
    )

    // Co giao dich moi tu thong bao -> web tu ve lai.
    LaunchedEffect(web) {
        val view = web ?: return@LaunchedEffect
        snapshotFlow { ExpenseTracker.entries.toList() to ExpenseTracker.currentBalanceDigits.value }
            .collect { view.evaluateJavascript("window.nativeSync && window.nativeSync()", null) }
    }

    DisposableEffect(Unit) { onDispose { web?.destroy() } }
}

private class Bridge(private val context: Context, private val onExit: () -> Unit) {
    private val main = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun getData(): String {
        val list = JSONArray()
        ExpenseTracker.entries.toList().forEach { e ->
            list.put(
                JSONObject()
                    .put("id", e.id)
                    .put("bank", e.app)
                    .put("isIncome", e.isIncome)
                    .put("amount", e.amount)
                    .put("cat", e.cat.ifBlank { "Khác" })
                    .put("note", e.note)
                    .put("title", e.title)
                    .put("raw", e.raw)
                    .put("timestamp", e.timestamp),
            )
        }
        return JSONObject()
            .put("initialBalance", ExpenseTracker.currentBalanceDigits.value.toLongOrNull() ?: 0L)
            .put("goalTarget", ExpenseTracker.goalTarget.value)
            .put("entries", list)
            .toString()
    }

    @JavascriptInterface
    fun addEntry(json: String) {
        main.post {
            runCatching {
                val o = JSONObject(json)
                val amount = o.getLong("amount")
                val income = o.getBoolean("isIncome")
                val sign = if (income) "+ " else "- "
                ExpenseTracker.add(
                    context,
                    ExpenseEntry(
                        id = o.getString("id"),
                        app = o.optString("bank", "TIỀN MẶT"),
                        isIncome = income,
                        amount = amount,
                        rawAmount = "$sign${ExpenseTracker.formatNumber(amount)} VND",
                        timestamp = o.optLong("timestamp", System.currentTimeMillis()),
                        note = o.optString("note"),
                        cat = o.optString("cat"),
                        title = o.optString("title"),
                        raw = o.optString("raw"),
                    ),
                )
            }
        }
    }

    @JavascriptInterface
    fun removeEntry(id: String) {
        main.post { ExpenseTracker.remove(context, id) }
    }

    @JavascriptInterface
    fun updateCategory(id: String, cat: String) {
        main.post { ExpenseTracker.updateCategory(context, id, cat) }
    }

    @JavascriptInterface
    fun setInitialBalance(digits: String) {
        main.post { ExpenseTracker.saveCurrentBalance(context, digits.filter { it.isDigit() }) }
    }

    @JavascriptInterface
    fun setGoalTarget(target: Long) {
        main.post { ExpenseTracker.saveGoalTarget(context, target) }
    }

    @JavascriptInterface
    fun exit() {
        main.post { onExit() }
    }
}
