package com.karato.mycash

import android.app.Notification
import android.content.Context
import android.service.notification.StatusBarNotification
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject
import java.text.DecimalFormat
import java.text.DecimalFormatSymbols
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

data class ExpenseEntry(
    val id: String = UUID.randomUUID().toString(),
    val app: String,          // e.g. "MOMO", "VP BANK", "MB BANK", "TECHCOM BANK"
    val isIncome: Boolean,    // true for IN (+), false for OUT (-)
    val amount: Long,         // amount in VND
    val rawAmount: String,    // "+ 500.000 VND" or "- 500.000 VND"
    val timestamp: Long = System.currentTimeMillis(),
    val note: String = "",    // raw description or merchant
    val cat: String = "",     // nhóm ghi chú: Ăn uống / Du lịch / Xe cộ / Học tập / Khác / tự nhập
    val title: String = "",   // tieu de thong bao goc
    val raw: String = "",     // noi dung thong bao goc (tieu de + noi dung), khong cat bot
)

object ExpenseTracker {
    private const val PREFS = "expense_prefs"
    private const val KEY_ENTRIES = "entries_json"
    private const val KEY_CURRENT_BALANCE = "current_balance_digits"
    private const val KEY_GOAL_TARGET = "goal_target"
    private const val KEY_SEEN = "seen_txn_json"

    /** Cùng một giao dịch bị bắn lại dưới nhiều thông báo khác nhau (xác nhận + thành công + biến
     *  động số dư) trong vòng vài giây → chỉ ghi một lần. */
    private const val BURST_WINDOW_MS = 10_000L
    /** Cùng nội dung (app + số tiền + chiều + ghi chú) trong 60s → một giao dịch, kể cả khi ngân
     *  hàng cập nhật thông báo làm postTime đổi. */
    private const val DEDUP_WINDOW_MS = 60_000L
    private const val SEEN_TTL_MS = 24 * 60 * 60 * 1000L
    private const val MAX_SEEN = 500

    val entries = mutableStateListOf<ExpenseEntry>()

    /** Số dư người dùng nhập tay làm mốc ban đầu, dạng chữ số thô (vd "6200000"). Rỗng = chưa nhập. */
    val currentBalanceDigits = mutableStateOf("")

    /** Mục tiêu số dư khả dụng (VND), 0 = chưa đặt. */
    val goalTarget = mutableStateOf(0L)

    /**
     * Số tiền hiện tại = số dư ban đầu (nhập tay) + (tổng thu − tổng chi).
     * Tự động thay đổi mỗi khi có giao dịch mới vào/ra.
     */
    val currentBalance: Long
        get() = (currentBalanceDigits.value.toLongOrNull() ?: 0L) + balance
    private var initialized = false

    /** Fingerprint các giao dịch ĐÃ ghi, lưu bền vững trong prefs — sống sót qua process death,
     *  reload() và redelivery của OriginOS (thứ đã khiến 1 thông báo bị ghi 3-6 lần). */
    private val seenTxn = ConcurrentHashMap<String, Long>()
    private var seenLoaded = false
    private val recentContent = ConcurrentHashMap<String, Long>()

    val inEntries: List<ExpenseEntry> get() = entries.filter { it.isIncome }
    val outEntries: List<ExpenseEntry> get() = entries.filter { !it.isIncome }

    val totalIn: Long get() = inEntries.sumOf { it.amount }
    val totalOut: Long get() = outEntries.sumOf { it.amount }
    val balance: Long get() = totalIn - totalOut

    fun formatNumber(value: Long): String {
        val symbols = DecimalFormatSymbols(Locale.forLanguageTag("vi-VN")).apply {
            groupingSeparator = '.'
        }
        val formatter = DecimalFormat("#,###", symbols)
        return formatter.format(value)
    }

    @Synchronized
    fun init(context: Context) {
        if (initialized) return
        initialized = true
        loadFromPrefs(context)
        loadCurrentBalance(context)
        loadGoalTarget(context)
    }

    /** Lưu số dư hiện tại người dùng gõ tay (chỉ chứa chữ số). */
    fun saveCurrentBalance(context: Context, digits: String) {
        currentBalanceDigits.value = digits
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString(KEY_CURRENT_BALANCE, digits).apply()
        GoalWidgetProvider.updateAll(context)
    }

    /** Lưu mục tiêu số dư khả dụng để đồng bộ với Widget màn hình chính. */
    fun saveGoalTarget(context: Context, target: Long) {
        goalTarget.value = target.coerceAtLeast(0L)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putLong(KEY_GOAL_TARGET, goalTarget.value).apply()
        GoalWidgetProvider.updateAll(context)
    }

    private fun loadCurrentBalance(context: Context) {
        currentBalanceDigits.value = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_CURRENT_BALANCE, "").orEmpty()
    }

    private fun loadGoalTarget(context: Context) {
        goalTarget.value = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getLong(KEY_GOAL_TARGET, 0L)
    }

    private fun loadFromPrefs(context: Context) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val jsonStr = prefs.getString(KEY_ENTRIES, null) ?: return
        try {
            val jsonArray = JSONArray(jsonStr)
            entries.clear()
            for (i in 0 until jsonArray.length()) {
                val obj = jsonArray.getJSONObject(i)
                entries.add(
                    ExpenseEntry(
                        id = obj.optString("id", UUID.randomUUID().toString()),
                        app = obj.optString("app", "BANK"),
                        isIncome = obj.optBoolean("isIncome", false),
                        amount = obj.optLong("amount", 0L),
                        rawAmount = obj.optString("rawAmount", ""),
                        timestamp = obj.optLong("timestamp", System.currentTimeMillis()),
                        note = obj.optString("note", ""),
                        cat = obj.optString("cat", ""),
                        title = obj.optString("title", ""),
                        raw = obj.optString("raw", "")
                    )
                )
            }
        } catch (_: Exception) {}
    }

    private fun persist(context: Context) {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val jsonArray = JSONArray()
        for (e in entries) {
            val obj = JSONObject()
            obj.put("id", e.id)
            obj.put("app", e.app)
            obj.put("isIncome", e.isIncome)
            obj.put("amount", e.amount)
            obj.put("rawAmount", e.rawAmount)
            obj.put("timestamp", e.timestamp)
            obj.put("note", e.note)
            obj.put("cat", e.cat)
            obj.put("title", e.title)
            obj.put("raw", e.raw)
            jsonArray.put(obj)
        }
        prefs.edit().putString(KEY_ENTRIES, jsonArray.toString()).apply()
    }

    fun add(context: Context, entry: ExpenseEntry) {
        entries.add(0, entry)
        persist(context)
        GoalWidgetProvider.updateAll(context)
    }

    /** Gán/đổi nhóm ghi chú cho 1 giao dịch (bảng "Ghi chú giao dịch"). */
    fun updateCategory(context: Context, id: String, cat: String) {
        val index = entries.indexOfFirst { it.id == id }
        if (index >= 0) {
            entries[index] = entries[index].copy(cat = cat)
            persist(context)
        }
    }

    fun remove(context: Context, id: String) {
        entries.removeAll { it.id == id }
        persist(context)
        GoalWidgetProvider.updateAll(context)
    }

    fun clear(context: Context) {
        entries.clear()
        persist(context)
        GoalWidgetProvider.updateAll(context)
    }

    /**
     * Determines whether a posted notification is a financial transaction (credit/debit),
     * parses amount and bank name, and saves it into the expense log.
     */
    fun onNotificationPosted(context: Context, sbn: StatusBarNotification): ExpenseEntry? {
        init(context)
        val now = System.currentTimeMillis()
        val n = sbn.notification
        if ((n.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return null
        val extras = n.extras
        val title = extras.getCharSequence(NotificationCompat.EXTRA_TITLE)?.toString().orEmpty()
        val text = extras.getCharSequence(NotificationCompat.EXTRA_TEXT)?.toString().orEmpty()
        val big = extras.getCharSequence(NotificationCompat.EXTRA_BIG_TEXT)?.toString().orEmpty()
        val lines = extras.getCharSequenceArray(NotificationCompat.EXTRA_TEXT_LINES)
            ?.mapNotNull { it?.toString()?.trim() }?.filter { it.isNotBlank() }?.joinToString(" ").orEmpty()
        val sub = extras.getCharSequence(NotificationCompat.EXTRA_SUB_TEXT)?.toString().orEmpty()
        val info = extras.getCharSequence(NotificationCompat.EXTRA_INFO_TEXT)?.toString().orEmpty()
        val summary = extras.getCharSequence(NotificationCompat.EXTRA_SUMMARY_TEXT)?.toString().orEmpty()
        val ticker = n.tickerText?.toString().orEmpty()

        var fields = listOf(title, text, big, lines, sub, info, summary, ticker)
        // VPBank / Techcombank… hay dùng RemoteViews tùy chỉnh với extras chuẩn trống hẳn —
        // inflate layout bằng context của gói nguồn và đọc chữ từ TextView để không mất giao dịch.
        var rvText = ""
        val extrasJoined = fields.filter { it.isNotBlank() }.joinToString(" ")
        if (extrasJoined.isBlank() || !AMOUNT_HINT.containsMatchIn(extrasJoined)) {
            rvText = remoteViewsText(context, sbn.packageName, n)
            if (rvText.isNotBlank()) {
                fields = if (extrasJoined.isBlank()) listOf(rvText) else fields + rvText
            }
        }
        val hay = fields.filter { it.isNotBlank() }.joinToString(" ").trim()
        if (hay.isBlank()) return null

        // Chỉ đọc thông báo từ ngân hàng / ví điện tử. Gmail, Zalo, Shopee, Facebook… bị bỏ qua
        // hoàn toàn, kể cả khi trong nội dung có số tiền.
        if (!shouldReadNotification(sbn.packageName, hay)) return null

        val trustedSource = BANK_PKG_MAP.containsKey(sbn.packageName)
        val bankName = detectBank(sbn.packageName, hay)
        val isFinancial = bankName != null || trustedSource || hasFinancialKeywords(hay)
        if (!isFinancial) return null

        val appLabel = bankName ?: detectBankFallback(sbn.packageName)

        // Tiêu đề thông báo thường chỉ là loại giao dịch (vd MoMo: "Chuyển tiền") và có thể
        // ngược nghĩa với nội dung ("Nhận chuyển khoản từ..."), nên ưu tiên đọc NỘI DUNG trước.
        // BigTextStyle chứa toàn bộ nội dung (thường gồm cả dòng text rút gọn) → chỉ giữ bản đầy đủ.
        val mainText = when {
            big.isNotBlank() && text.isNotBlank() && big.contains(text.trim()) -> big.trim()
            big.isNotBlank() && text.isNotBlank() && text.contains(big.trim()) -> text.trim()
            else -> listOf(big.trim(), text.trim()).filter { it.isNotBlank() }.joinToString(" ")
        }
        val body = listOf(mainText, lines, sub.trim(), info.trim(), summary.trim())
            .filter { it.isNotBlank() }.distinct().joinToString(" ").trim()
        if (looksPromoOrOtp(hay)) {
            return null
        }
        val result = parseTransaction(body.ifBlank { hay }, hay)
        if (result == null) {
            return null
        }
        val (isIncome, amount) = result
        if (amount <= 0L) return null

        // Nội dung đầy đủ để hiển thị lại "Nội dung thông báo gốc": gồm cả chữ đọc từ RemoteViews.
        val fullBody = listOf(body, rvText.trim()).filter { it.isNotBlank() }.distinct()
            .joinToString("\n").ifBlank { title }
        val note = extractNote(title, fullBody)
        val raw = listOf(title, fullBody).filter { it.isNotBlank() }.distinct().joinToString("\n")
        val norm = normalizeNote(fullBody.take(200))
        val fp = "${sbn.key}|${sbn.postTime}|$amount|$isIncome|$norm"
        val contentKey = "${sbn.packageName}|$amount|$isIncome|$norm"
        val burstKey = "${sbn.packageName}|$amount|$isIncome"
        if (isDuplicate(context, fp, contentKey, burstKey, now)) {
            return null
        }

        val formatted = if (isIncome) "+ ${formatNumber(amount)} VND" else "- ${formatNumber(amount)} VND"
        val entry = ExpenseEntry(
            app = appLabel,
            isIncome = isIncome,
            amount = amount,
            rawAmount = formatted,
            timestamp = sbn.postTime.takeIf { it > 0 } ?: now,
            note = note,
            title = title,
            raw = raw
        )

        markRecorded(context, fp, contentKey, burstKey, now)
        add(context, entry)
        return entry
    }

    private val BANK_PKG_MAP = mapOf(
        "com.mservice.momotransfer" to "MOMO",
        "vn.com.techcombank.bb.app" to "TECHCOM BANK",
        "com.techcombank.mobile" to "TECHCOM BANK",
        "com.mbmobile" to "MB BANK",
        "com.vpb.mb" to "VP BANK",
        "com.vnpay.vpbankonline" to "VP BANK",
        "vn.com.vpbank.neo" to "VP BANK",
        "com.vpbank.neo" to "VP BANK",
        "com.VCB" to "VIETCOMBANK",
        "com.vietinbank.ipay" to "VIETINBANK",
        "com.vnpay.bidv" to "BIDV",
        "com.tpb.mb.gprsandroid" to "TPBANK",
        "mobile.acb.com.vn" to "ACB",
        "com.vnpay.sacombank" to "SACOMBANK",
        "vn.com.vng.zalopay" to "ZALOPAY",
        "com.airpay" to "SHOPEEPAY",
        "com.beeprince.soappay" to "SHOPEEPAY",
        "com.bplus.vtpay" to "VIETTEL MONEY",
        "vn.timo" to "TIMO",
        "io.lifestyle.timo" to "TIMO",
        "vn.vpbank.cake" to "CAKE",
        "xyz.be.cake" to "CAKE",
        "com.ocb.omni.app" to "OCB",
        "com.vnpay.hdbank" to "HDBANK",
        "com.vnpay.Agribank" to "AGRIBANK",
        "com.vib.vibapp" to "VIB",
        "com.vib.myvib2" to "VIB",
        "com.msb.mbank" to "MSB",
        "vn.com.seabank.mb1" to "SEABANK",
        "com.shb.mb" to "SHB",
        "com.lpb.lienviet24h" to "LPBANK",
        "com.eximbank.edigi" to "EXIMBANK",
        "com.namabank.openbanking" to "NAM A BANK",
        "com.google.android.apps.walletnfcrel" to "GOOGLE WALLET",
    )

    private fun detectBank(pkg: String, hay: String): String? {
        BANK_PKG_MAP[pkg]?.let { return it }
        val lower = hay.lowercase(Locale.ROOT)
        return when {
            "momo" in lower -> "MOMO"
            "vpbank" in lower || "vp bank" in lower -> "VP BANK"
            "mbbank" in lower || "mb bank" in lower -> "MB BANK"
            "techcombank" in lower || "techcom bank" in lower -> "TECHCOM BANK"
            "vietcombank" in lower || "vcb" in lower -> "VIETCOMBANK"
            "vietinbank" in lower -> "VIETINBANK"
            "bidv" in lower -> "BIDV"
            "tpbank" in lower || "tpb" in lower -> "TPBANK"
            "acb" in lower -> "ACB"
            "sacombank" in lower -> "SACOMBANK"
            "zalopay" in lower -> "ZALOPAY"
            "shopeepay" in lower || "shopee pay" in lower -> "SHOPEEPAY"
            "viettel money" in lower || "viettelpay" in lower -> "VIETTEL MONEY"
            "agribank" in lower -> "AGRIBANK"
            "cake" in lower -> "CAKE"
            "timo" in lower -> "TIMO"
            "vib" in lower -> "VIB"
            "ocb" in lower -> "OCB"
            else -> null
        }
    }

    private fun detectBankFallback(pkg: String): String {
        val simple = pkg.substringAfterLast(".").uppercase(Locale.ROOT)
        return simple.take(12)
    }

    /** App không bao giờ là giao dịch tài chính: mạng xã hội, email, mua sắm, giải trí… */
    private val NON_FINANCE_PKG_PREFIXES = listOf(
        "com.google.android.gm",                     // Gmail
        "com.google.android.apps.messaging",          // Tin nhắn Google
        "com.android.mms",                            // SMS
        "com.zing.zalo",                              // Zalo
        "com.facebook.", "com.instagram.android",
        "com.zhiliaoapp.musically",                   // TikTok
        "com.ss.android.ugc.trill",
        "com.shopee", "com.lazada", "com.tiki",
        "org.telegram.messenger", "com.viber.voip", "com.whatsapp",
        "jp.naver.line.android", "com.discord",
        "com.microsoft.office.outlook",
        "com.yahoo.mobile.client.android.mail",
        "com.twitter.android", "com.google.android.youtube",
        "com.spotify.music", "com.netflix.mediaclient",
    )

    /** ShopeePay thường bắn thông báo từ chính app Shopee (com.shopee.vn) — blacklist ở dưới sẽ
     *  chặn mất, nên nhận diện ví qua nội dung TRƯỚC khi áp blacklist. */
    private val WALLET_CONTENT_MARKERS = listOf("shopeepay", "shopee pay", "ví shopeepay", "vi shopeepay")

    /** Cụm từ rất đặc trưng của ngân hàng — dùng khi app lạ không nằm trong danh sách. */
    private val STRONG_BANK_PHRASES = listOf(
        "biến động số dư", "bien dong so du", "số dư khả dụng", "so du kha dung",
        "số dư:", "so du:", "sd:", "số tiền:", "so tien:",
        "tài khoản thanh toán", "tai khoan thanh toan", "tài khoản:", "tai khoan:", "tk ",
        "ghi có", "ghi nợ", "ghi co", "ghi no",
        "phát sinh giao dịch", "phat sinh giao dich",
        "giao dịch thành công", "giao dich thanh cong",
        "chuyển khoản thành công", "chuyen khoan thanh cong",
        "nhận chuyển khoản", "nhan chuyen khoan",
        "thanh toán thành công", "thanh toan thanh cong",
        "vừa nhận", "vua nhan", "vừa chuyển", "vua chuyen",
        "túi thần tài", "tui than tai", "ví điện tử", "vi dien tu",
        "mã giao dịch", "ma giao dich",
    )

    private val AMOUNT_HINT = Regex("""(?:[+-]?\s*\d{1,3}(?:[.,]\d{3})+|[+-]?\s*\d{1,9}\s*(?:vnd|vnđ|đ|đồng)|\d{4,})""")

    /**
     * Cổng lọc nguồn thông báo:
     *  1. App trong danh sách đen (Gmail, Zalo, Shopee…) → bỏ qua, TRỪ khi nội dung là ví ShopeePay.
     *  2. App ngân hàng / ví đã biết → cho qua (phần đọc số tiền sẽ tự loại nếu không có).
     *  3. App lạ → chỉ cho qua khi có cụm từ ngân hàng rất đặc trưng VÀ có số tiền.
     */
    private fun shouldReadNotification(pkg: String, hay: String): Boolean {
        if (BANK_PKG_MAP.containsKey(pkg)) return true
        val lower = hay.lowercase(Locale.ROOT)
        if (WALLET_CONTENT_MARKERS.any { it in lower } && AMOUNT_HINT.containsMatchIn(hay)) return true
        if (NON_FINANCE_PKG_PREFIXES.any { pkg.startsWith(it) }) return false
        return STRONG_BANK_PHRASES.any { it in lower } && AMOUNT_HINT.containsMatchIn(hay)
    }

    private fun hasFinancialKeywords(hay: String): Boolean {
        val lower = hay.lowercase(Locale.ROOT)
        val keywords = listOf(
            "biến động số dư", "bien dong so du", "số dư", "so du",
            "tài khoản", "tai khoan", "thay đổi số dư",
            "thanh toán", "thanh toan", "chuyển tiền", "chuyen tien",
            "nhận tiền", "nhan tien", "nạp tiền", "nap tien",
            "chuyển khoản", "chuyen khoan", "tiền vào", "tiền ra",
            "rút tiền", "rut tien", "gd:", "giao dịch", "giao dich",
            "ghi có", "ghi co", "ghi nợ", "ghi no"
        )
        return keywords.any { it in lower }
    }

    /** Token số tiền: có phân nhóm ("10.000", "1,234,567") hoặc trơn, tối đa 9 chữ số trơn và
     *  không nằm trong một dãy số dài hơn — số tài khoản (10+ chữ số) không bao giờ khớp. */
    private const val MONEY = """(?<![0-9])(?:[0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]{1,9})(?![0-9])"""
    private val SIGNED = Regex("""(?<![0-9])([+＋\-−–－])[\s ]*($MONEY)""")
    private val CURRENCY = Regex("""($MONEY)[\s ]*(?:vnd|vnđ|đồng|đ|dong)""", RegexOption.IGNORE_CASE)
    private val KEYWORD = Regex(
        """(?:số tiền|so tien|phát sinh|phat sinh|thay đổi|thay doi|biến động|bien dong)[:\s ]*($MONEY)""",
        RegexOption.IGNORE_CASE,
    )

    /** Khoảng trắng kể cả NBSP / narrow NBSP mà ngân hàng hay dùng giữa dấu, đơn vị và số. */
    private const val SP = """[\s  ]*"""
    private const val CUR_WORD = """(?:vnd|vnđ|₫|đồng|dong|đ)"""

    /** Số có dấu, cho phép đơn vị tiền đứng giữa dấu và số: "+ 10,000 đ", "+ VND 10,000", "-10.000đ". */
    private val SIGNED_V2 = Regex(
        """(?<![0-9])([+＋\-−–－])$SP(?:$CUR_WORD$SP)?($MONEY)""",
        RegexOption.IGNORE_CASE,
    )
    private val CURRENCY_PRE = Regex("""(?:vnd|vnđ|₫)$SP($MONEY)""", RegexOption.IGNORE_CASE)
    private val UNIT_AFTER = Regex("""^$SP$CUR_WORD""", RegexOption.IGNORE_CASE)
    private val OTP_WORD = Regex("""\botp\b""", RegexOption.IGNORE_CASE)

    /**
     * Số có dấu chỉ được coi là số tiền khi trông giống tiền: có nhóm nghìn ("10,000"), từ 4 chữ số,
     * hoặc có đơn vị tiền. Loại "Highlands - 2 ly" và giờ/ngày kiểu "- 12:47", "- 14/11".
     */
    private fun isPlausibleSigned(text: String, m: MatchResult): Boolean {
        val raw = m.groupValues[2]
        val after = text.substring(m.range.last + 1)
        val grouped = raw.contains('.') || raw.contains(',')
        val hasUnit = m.value.any { it.isLetter() } || UNIT_AFTER.containsMatchIn(after)
        if (!grouped && raw.length < 4 && !hasUnit) return false
        if (after.length > 1 && (after[0] == ':' || after[0] == '/') && after[1].isDigit()) return false
        return true
    }

    private val PROMO_WORDS = listOf(
        "ưu đãi", "uu dai", "khuyến mãi", "khuyen mai", "voucher", "mã giảm", "ma giam",
        "nhận ngay", "nhan ngay", "quà tặng", "qua tang", "đăng ký", "dang ky",
        "mời bạn", "moi ban", "mã xác thực", "ma xac thuc", "mã xác nhận", "ma xac nhan",
    )

    /** Thông báo nhắc nợ, đến hạn thanh toán, sao kê, yêu cầu trả tiền — không phải giao dịch đã phát sinh. */
    private val REMINDER_OR_BILL_WORDS = listOf(
        "nhắc nợ", "nhac no", "nhắc thanh toán", "nhac thanh toan",
        "nhắc hẹn", "nhac hen", "nhắc trả", "nhac tra", "nhắc nhở", "nhac nho",
        "đến hạn", "den han", "sắp đến hạn", "sap den han", "quá hạn", "qua han",
        "hạn thanh toán", "han thanh toan", "kỳ thanh toán", "ky thanh toan",
        "dư nợ", "du no", "sao kê", "sao ke", "bảng kê", "bang ke",
        "thanh toán tối thiểu", "thanh toan toi thieu",
        "vui lòng thanh toán", "vui long thanh toan",
        "chưa thanh toán", "chua thanh toan",
        "yêu cầu thanh toán", "yeu cau thanh toan",
        "yêu cầu chuyển tiền", "yeu cau chuyen tien",
        "nợ quá hạn", "no qua han",
    )

    /** Dấu hiệu giao dịch đã thực sự làm thay đổi số dư (không phải nhắc nợ). */
    private val BALANCE_CHANGE_CUES = listOf(
        "biến động số dư", "bien dong so du", "ghi có", "ghi co", "ghi nợ", "ghi no",
        "số dư cuối", "so du cuoi", "số dư khả dụng", "so du kha dung",
        "số dư:", "so du:", "sd:", "giao dịch thành công", "giao dich thanh cong",
        "thanh toán thành công", "thanh toan thanh cong",
    )

    /** Dấu hiệu chắc chắn đây là giao dịch thật — có thì KHÔNG coi là quảng cáo dù lẫn từ khoá. */
    private val TXN_CUES = listOf(
        "biến động số dư", "bien dong so du", "ghi có", "ghi co", "ghi nợ", "ghi no",
        "phát sinh giao dịch", "phat sinh giao dich", "giao dịch thành công", "giao dich thanh cong",
        "chuyển khoản thành công", "chuyen khoan thanh cong", "chuyển tiền thành công",
        "thanh toán thành công", "nhận chuyển khoản", "nhận tiền thành công", "nhận thành công",
    )

    /** Quảng cáo / OTP / thông báo nhắc nợ của ví & ngân hàng — không ghi sổ. */
    private fun looksPromoOrOtp(hay: String): Boolean {
        val lower = hay.lowercase(Locale.ROOT)
        if (REMINDER_OR_BILL_WORDS.any { it in lower }) {
            // Chỉ cho qua nếu thực sự là biến động số dư / thanh toán đã thành công.
            if (!BALANCE_CHANGE_CUES.any { it in lower }) return true
        }
        val promo = OTP_WORD.containsMatchIn(lower) || PROMO_WORDS.any { it in lower }
        if (!promo) return false
        if (TXN_CUES.any { it in lower }) return false
        if (SIGNED_V2.findAll(hay).any { isPlausibleSigned(hay, it) }) return false
        return true
    }

    private fun parseTransaction(primary: String, full: String = primary): Pair<Boolean, Long>? {
        for (source in listOf(primary, full)) {
            if (source.isBlank()) continue
            val (signIncome, amount) = extractAmount(source) ?: continue
            // Không xác định được chiều thu/chi → bỏ qua (và ghi log), không đoán là khoản chi.
            val isIncome = signIncome ?: detectIncome(primary) ?: detectIncome(full) ?: continue
            return Pair(isIncome, amount)
        }
        return null
    }

    /**
     * Ưu tiên đúng yêu cầu: lấy SỐ đứng ngay sau dấu "+" (thu) / "−" (chi), kể cả dấu fullwidth ＋.
     * Không có dấu → số kèm đơn vị tiền tệ → số sau từ khóa giao dịch. Số dư cuối kỳ, số tài khoản
     * và mã giao dịch không bao giờ được chọn làm số tiền.
     */
    private fun extractAmount(text: String): Pair<Boolean?, Long>? {
        // 1. Số có dấu — dấu cũng quyết định chiều tiền.
        for (m in SIGNED_V2.findAll(text)) {
            if (!isPlausibleSigned(text, m)) continue
            val v = cleanAmount(m.groupValues[2]) ?: continue
            val sign = m.groupValues[1]
            return Pair(sign == "+" || sign == "＋", v)
        }
        // 2. Số kèm đơn vị tiền tệ (bỏ qua dòng số dư cuối kỳ).
        for (m in CURRENCY.findAll(text) + CURRENCY_PRE.findAll(text)) {
            if (isBalanceContext(text, m.range.first)) continue
            val v = cleanAmount(m.groupValues[1]) ?: continue
            return Pair(null, v)
        }
        // 3. Số sau từ khóa giao dịch, không dấu không đơn vị ("Số tiền: 10000").
        for (m in KEYWORD.findAll(text)) {
            if (isBalanceContext(text, m.range.first)) continue
            val v = cleanAmount(m.groupValues[1]) ?: continue
            return Pair(null, v)
        }
        return null
    }

    private fun cleanAmount(raw: String): Long? {
        val v = raw.replace(".", "").replace(",", "").toLongOrNull() ?: return null
        return v.takeIf { it in 1..9_999_999_999L }
    }

    /** "Số dư: …" / "SD: …" là số dư cuối kỳ, không phải số tiền giao dịch — trừ khi chính dòng đó
     *  là "biến động/thay đổi số dư" (dòng giao dịch của ngân hàng). */
    private fun isBalanceContext(text: String, matchStart: Int): Boolean {
        val before = text.substring(maxOf(0, matchStart - 24), matchStart).lowercase(Locale.ROOT)
        val balance = "số dư" in before || "so du" in before || "sd:" in before
        if (!balance) return false
        return "biến động" !in before && "bien dong" !in before &&
            "thay đổi" !in before && "thay doi" !in before
    }

    /**
     * Trả về true = tiền vào, false = tiền ra, null = không xác định được.
     *
     * Thứ tự ưu tiên (quan trọng với ví điện tử như MoMo: "Nhận chuyển khoản từ ..."):
     *  1. Dấu +/− ngay trước số tiền  → chắc chắn nhất
     *  2. Cụm từ khoá thu rõ nghĩa    → "nhận chuyển khoản", "ghi có", "nạp tiền"...
     *  3. Từ "nhận" đứng riêng        → đứng TRƯỚC từ khoá chi, vì câu "Nhận chuyển khoản"
     *                                   cũng chứa "chuyển khoản" (vốn là từ khoá chi)
     *  4. Cụm từ khoá chi
     */
    private fun detectIncome(text: String): Boolean? {
        if (text.isBlank()) return null
        val lower = text.lowercase(Locale.ROOT)

        // 1. Dấu +/− đứng ngay trước số tiền (≤9 chữ số; không phải ngày "12-11" hay SĐT dài)
        if (Regex("""(?<![0-9])[+＋][\s ]*[0-9]{1,9}(?![0-9])""").containsMatchIn(text)) return true
        if (Regex("""(?<![0-9])[\-−–－][\s ]*[0-9]{1,9}(?![0-9])""").containsMatchIn(text)) return false

        // 2. Từ khoá thu rõ nghĩa
        val incomeStrong = listOf(
            "nhận chuyển khoản", "nhận được", "nhận tiền", "nhận thành công", "đã nhận",
            "được nhận", "được cộng", "nạp tiền", "tiền vào", "ghi có", "cộng tiền",
            "hoàn tiền", "thu nhập", "chuyển khoản đến", "chuyển tiền đến",
            "chuyển khoản từ", "chuyển tiền từ", "về túi thần tài", "lương", "thưởng",
            "credit", "cr:",
            "nhan duoc", "nhan tien", "nhan thanh cong", "da nhan", "nap tien",
            "ghi co", "cong tien", "hoan tien", "chuyen khoan den", "chuyen tien den",
        )
        if (incomeStrong.any { it in lower }) return true

        // 3. "Nhận" đứng riêng — kiểu "Nhận 500.000đ", "Nhận chuyển khoản từ..." (ví điện tử)
        if (Regex("""(^|[\s:,.(])nhận([\s:,.!]|$)""").containsMatchIn(lower)) return true

        // 4. Từ khoá chi
        val expenseStrong = listOf(
            "thanh toán", "thanh toan", "chuyển tiền", "chuyển khoản", "đã chuyển",
            "rút tiền", "tiền ra", "ghi nợ", "debit", "dr:", "trừ tiền", "trừ ",
            "mua hàng", "trả tiền", "phí giao dịch", "phí dịch vụ", "phí thường niên",
            "chuyen tien", "chuyen khoan", "da chuyen", "rut tien", "ghi no",
            "tra tien", "mua hang",
        )
        if (expenseStrong.any { it in lower }) return false

        return null
    }


    private val NOTE_MARKER = Regex(
        """(?:n[ộo]i\s*dung(?:\s*(?:ck|chuy[ểe]n\s*kho[ảa]n|gd))?|\bnd|l[ờo]i\s*nh[ắa]n|m[ôo]\s*t[ảa])\s*[:：-]\s*(.+)""",
        setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL),
    )
    private val NOTE_STOP = Regex(
        """\s*(?:\||;|\.\s|s[ốo]\s*d[ưu]\b|\bsd\s*:|m[ãa]\s*(?:gd|giao\s*d[ịi]ch)|\bmgd\b|\bref\b).*""",
        setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL),
    )
    private val BALANCE_LINE = Regex("""s[ốo]\s*d[ưu]|\bsd\s*:|available|kh[ảa]\s*d[ụu]ng""", RegexOption.IGNORE_CASE)

    /** Rut gon noi dung thong bao thanh ghi chu ngan; ban day du van luu o [ExpenseEntry.raw]. */
    private fun extractNote(title: String, body: String): String {
        val flat = body.replace(Regex("""[\r\n]+"""), " ").replace(Regex("""\s+"""), " ").trim()
        NOTE_MARKER.find(flat)?.let { m ->
            val v = m.groupValues[1].replace(NOTE_STOP, "").trim().trim('.', ',', ';', '-', ' ')
            if (v.length >= 2) return v.take(160)
        }
        val lines = body.split('\n', '\r').map { it.trim() }.filter { it.isNotBlank() }
        val useful = lines.filterNot { BALANCE_LINE.containsMatchIn(it) }
        val text = (if (useful.isNotEmpty()) useful.joinToString(" · ") else flat).ifBlank { title }
        return text.take(160)
    }

    // --- Chống trùng bền vững -------------------------------------------------------------

    private fun normalizeNote(note: String): String =
        note.lowercase(Locale.ROOT).replace(Regex("""\s+"""), " ").trim()

    private fun loadSeen(context: Context) {
        if (seenLoaded) return
        seenLoaded = true
        val json = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_SEEN, null) ?: return
        runCatching {
            val obj = JSONObject(json)
            val now = System.currentTimeMillis()
            obj.keys().forEach { k ->
                val t = obj.optLong(k, 0L)
                if (now - t < SEEN_TTL_MS) seenTxn[k] = t
            }
        }
    }

    private fun persistSeen(context: Context) {
        val now = System.currentTimeMillis()
        val fresh = seenTxn.entries
            .filter { now - it.value < SEEN_TTL_MS }
            .sortedByDescending { it.value }
            .take(MAX_SEEN)
        val obj = JSONObject()
        seenTxn.clear()
        fresh.forEach { seenTxn[it.key] = it.value; obj.put(it.key, it.value) }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putString(KEY_SEEN, obj.toString()).apply()
    }

    private fun isDuplicate(
        context: Context, fp: String, contentKey: String, burstKey: String, now: Long,
    ): Boolean {
        loadSeen(context)
        if (seenTxn.containsKey(fp)) return true
        recentContent[contentKey]?.let { if (now - it < DEDUP_WINDOW_MS) return true }
        recentContent[burstKey]?.let { if (now - it < BURST_WINDOW_MS) return true }
        return false
    }

    private fun markRecorded(
        context: Context, fp: String, contentKey: String, burstKey: String, now: Long,
    ) {
        seenTxn[fp] = now
        recentContent[contentKey] = now
        recentContent[burstKey] = now
        persistSeen(context)
    }

    // --- Đọc layout tùy chỉnh của ngân hàng -------------------------------------------------

    /** Inflate RemoteViews của thông báo và gom chữ từ các TextView (extras chuẩn trống hẳn). */
    private fun remoteViewsText(context: Context, pkg: String, n: Notification): String {
        val targetCtx = runCatching {
            context.createPackageContext(pkg, Context.CONTEXT_IGNORE_SECURITY)
        }.getOrDefault(context)
        val sb = StringBuilder()
        for (rv in listOfNotNull(n.bigContentView, n.contentView, n.headsUpContentView)) {
            runCatching { walkViews(rv.apply(targetCtx, FrameLayout(targetCtx)), sb) }
        }
        return sb.toString().trim()
    }

    private fun walkViews(v: View, sb: StringBuilder) {
        if (sb.length > 2000) return
        if (v is TextView) sb.append(v.text).append(' ')
        if (v is ViewGroup) for (i in 0 until v.childCount) walkViews(v.getChildAt(i), sb)
    }
}