# Iron Log — build instructions (macOS)

A workout tracker (Plans → Workouts → Exercises, set-by-set logging, calendar history)
packaged as an Android app with Capacitor. No third-party hosting involved — everything
compiles locally on your Mac.

## 1. One-time setup

1. Install **Node.js** (if you don't have it): https://nodejs.org (LTS version).
2. Install **Android Studio**: https://developer.android.com/studio
   - Open it once, go through the setup wizard (it downloads the Android SDK for you).
   - Keep the default SDK install location.
3. Open **Android Studio → Settings → Languages & Frameworks → Android SDK → SDK Tools**,
   make sure **Android SDK Build-Tools** and **Android SDK Platform 36** are checked, then Apply.

## 2. Unpack and install dependencies

```bash
cd ~/Downloads
unzip workout-tracker.zip
cd workout-tracker
npm install
npx cap sync android
```

## 3. Build the APK

**Easiest: use Android Studio**
1. In Android Studio: File → Open… → select the `workout-tracker/android` folder.
2. Let it finish "Gradle sync" (first time takes a few minutes, downloads build tools).
3. Menu: Build → Build App Bundle(s) / APK(s) → **Build APK(s)**.
4. When it finishes, click the "locate" link in the notification, or find it at:
   `workout-tracker/android/app/build/outputs/apk/debug/app-debug.apk`

**Or, from the terminal (faster once SDK is installed):**
```bash
cd workout-tracker/android
./gradlew assembleDebug
```
The APK will be at `android/app/build/outputs/apk/debug/app-debug.apk`.

## 4. Install it on your Pixel 9

**Option A — USB + adb (recommended):**
1. On the Pixel: Settings → About phone → tap "Build number" 7 times to enable Developer options.
2. Settings → System → Developer options → enable **USB debugging**.
3. Connect the phone to your Mac with a USB-C cable, allow the debugging prompt on the phone.
4. From the Mac terminal:
   ```bash
   cd workout-tracker/android
   adb install app/build/outputs/apk/debug/app-debug.apk
   ```
   (`adb` comes with Android Studio: `~/Library/Android/sdk/platform-tools/adb`, add that
   folder to your PATH, or run it with the full path.)

**Option B — copy the file over:**
1. Connect the Pixel via USB-C, choose "File transfer" on the phone's USB notification.
2. Drag `app-debug.apk` into the phone's storage (e.g. Downloads) in Finder.
3. On the phone, open the **Files** app, tap the APK, allow "Install unknown apps" for
   Files when prompted, then tap Install.

## Notes
- This is a debug build — perfectly fine for installing on your own phone, just not for
  the Play Store (that needs a signed release build, which is a bigger step you don't need here).
- All data is stored locally on the device (localStorage inside the app's WebView) —
  nothing is sent anywhere.
- To make future changes: edit files in `www/`, then re-run `npx cap sync android` and
  rebuild.
