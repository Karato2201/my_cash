package com.karato.mycash

import android.content.Intent
import android.graphics.Color as AColor
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.NotificationManagerCompat

class MainActivity : ComponentActivity() {
    private val listenerEnabled = mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val light = SystemBarStyle.light(AColor.TRANSPARENT, AColor.TRANSPARENT)
        enableEdgeToEdge(statusBarStyle = light, navigationBarStyle = light)
        ExpenseTracker.init(applicationContext)
        listenerEnabled.value = isListenerEnabled()
        setContent {
            MaterialTheme(
                colorScheme = lightColorScheme(
                    primary = Color(0xFF142925),
                    onPrimary = Color(0xFFC6EB9A),
                    background = Color(0xFFF7F7F5),
                ),
            ) {
                var skipped by rememberSaveable { mutableStateOf(false) }
                if (listenerEnabled.value || skipped) {
                    WebExpenseScreen(applicationContext, onExit = { finish() })
                } else {
                    PermissionGate(
                        onGrant = {
                            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                        },
                        onSkip = { skipped = true },
                    )
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        listenerEnabled.value = isListenerEnabled()
    }

    private fun isListenerEnabled(): Boolean =
        NotificationManagerCompat.getEnabledListenerPackages(this).contains(packageName)
}

@Composable
private fun PermissionGate(onGrant: () -> Unit, onSkip: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFFF7F7F5))
            .statusBarsPadding()
            .padding(28.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("My Cash", fontSize = 32.sp, fontWeight = FontWeight.Bold, color = Color(0xFF142925))
        Spacer(Modifier.height(12.dp))
        Text(
            "Cho phép My Cash đọc thông báo để tự ghi lại biến động số dư từ ngân hàng và ví điện tử. " +
                "Dữ liệu chỉ nằm trên máy của bạn.",
            textAlign = TextAlign.Center,
            fontSize = 16.sp,
            color = Color(0xFF3B4A46),
        )
        Spacer(Modifier.height(24.dp))
        Button(
            onClick = onGrant,
            modifier = Modifier.fillMaxWidth().height(52.dp),
            colors = ButtonDefaults.buttonColors(
                containerColor = Color(0xFF142925),
                contentColor = Color(0xFFC6EB9A),
            ),
        ) { Text("Cấp quyền đọc thông báo", fontWeight = FontWeight.SemiBold) }
        Spacer(Modifier.height(12.dp))
        Text(
            "Nếu Android báo \"Cài đặt bị hạn chế\": vào Cài đặt → Ứng dụng → My Cash → ⋮ → " +
                "Cho phép cài đặt bị hạn chế, rồi quay lại cấp quyền.",
            textAlign = TextAlign.Center,
            fontSize = 13.sp,
            color = Color(0xFF6B7C77),
        )
        Spacer(Modifier.height(8.dp))
        TextButton(onClick = onSkip) { Text("Để sau, tôi nhập tay", color = Color(0xFF142925)) }
    }
}
