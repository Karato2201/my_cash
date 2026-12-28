# My Cash

Sổ chi tiêu cá nhân cho Android. App đọc thông báo biến động số dư của ngân hàng / ví điện tử và tự ghi vào sổ. Dữ liệu chỉ nằm trên máy, app không có quyền Internet.

## Build

APK được build bằng GitHub Actions (`.github/workflows/build-apk.yml`). Cần 4 secret trong *Settings → Secrets and variables → Actions*:

| Secret | Nội dung |
| --- | --- |
| `KEYSTORE_BASE64` | file keystore mã hóa base64 |
| `STORE_PASSWORD` | mật khẩu keystore |
| `KEY_ALIAS` | alias khóa |
| `KEY_PASSWORD` | mật khẩu khóa |

Chạy workflow rồi tải artifact `my-cash-apk` (file `MyCash.apk`).

Build local: `./gradlew :app:assembleRelease` (cần JDK 17 và Android SDK, tạo `keystore.properties` nếu muốn ký).

## Font

Giao diện dùng font Grab Community nếu có file `app/src/main/assets/web/fonts/GrabCommunity-Regular.ttf`, `GrabCommunity-Medium.ttf`, `GrabCommunity-Bold.ttf`. Đây là font độc quyền nên không đi kèm repo; nếu thiếu, app dùng Plus Jakarta Sans (OFL).
