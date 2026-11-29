# Compound

Compound tracks workouts, runs, habits, food, weight and a journal, with home screen widgets. It
is one codebase that runs as:

| Target | How it's built | Needs |
|---|---|---|
| Android app | Capacitor, Gradle | Windows, macOS or Linux |
| iPhone app | Capacitor, Xcode | a Mac (Xcode only runs on macOS) |
| Website (dashboard) | static files, Firebase Hosting | any OS |
| iPhone/Android home-screen web app at `/app` | a copy of the app, served by the website | any OS |

Data is stored on the device first. If you sign in with Google, it syncs through Firestore
between all of them: phone, other phone, website.

---

## Contents

1. [Repository layout](#repository-layout)
2. [Setup: Windows](#setup-windows)
3. [Setup: macOS](#setup-macos)
4. [Android](#android)
5. [iPhone (iOS)](#iphone-ios)
6. [Website](#website)
7. [Cloud sync and your own Firebase project](#cloud-sync-and-your-own-firebase-project)
8. [Day-to-day: one-click update](#day-to-day-one-click-update)
9. [Working on the code](#working-on-the-code)
10. [Troubleshooting](#troubleshooting)

---

## Repository layout

```
www/                  the app itself (HTML/CSS/vanilla JS), shared by Android and iPhone
  js/data/            data layer: storage, repositories, sync, merge
  js/ui/screens/      one file per screen
  css/                style.css (base), v2.css (shared components), ios.css, logbook.css (Android look)
android/              Capacitor Android project, incl. native widgets (java/.../widgets)
ios-native/           Swift files for the iPhone project (widget bridge, widgets), see iPhone section
website/              the desktop dashboard (website/js/app.js) + Firebase Hosting config
website/app/          copy of www/ served at /app (generated, don't edit by hand)
landing/              separate landing page with a waitlist (own Hosting site, see landing/DEPLOY.md)
build-apk.ps1         Windows: build the Android APK
update-iphone.sh      macOS: build the iPhone app and install it on a connected iPhone
Update Compound.bat   Windows: build APK + deploy website + push to GitHub, in one double-click
publish-iphone-app.ps1  Windows: only refresh website/app and deploy (part of the .bat already)
AUTOTRACK_SETUP.md    Android permissions for screen-time and Health Connect auto-tracking
*.json (root)         importable example programs
```

---

## Setup: Windows

1. Install **Git**: https://git-scm.com/download/win (default options are fine).
2. Install **Node.js LTS**: https://nodejs.org
3. Install **Android Studio**: https://developer.android.com/studio
   - Open it once and finish the setup wizard (it downloads the Android SDK).
   - Settings > Languages & Frameworks > Android SDK > SDK Platforms: tick **Android 16 (API 36)**.
   - Android Studio comes with Java, the build script finds it on its own.
4. Clone and install:
   ```powershell
   git clone https://github.com/Luk139/compound.git
   cd compound
   npm install
   ```
5. Tell Git who you are (once per computer):
   ```powershell
   git config --global user.name "Your Name"
   git config --global user.email "you@example.com"
   ```
6. Optional, for deploying the website: `npm install -g firebase-tools`, then `firebase login`.

You can now build Android (below). The iPhone app needs a Mac.

## Setup: macOS

1. Install the **Xcode Command Line Tools** (includes Git): `xcode-select --install`
2. Install **Node.js LTS**: https://nodejs.org (or `brew install node`).
3. For the iPhone app: install **Xcode** from the App Store, open it once, accept the license,
   and add your Apple ID under Xcode > Settings > Accounts.
4. For the Android app: install **Android Studio** as described in the Windows section.
5. Clone and install:
   ```bash
   git clone https://github.com/Luk139/compound.git ~/Documents/compound-repo
   cd ~/Documents/compound-repo
   npm install
   ```
6. Tell Git who you are, as in the Windows section.

Linux works like macOS for everything except the iPhone app.

---

## Android

### Build

**Windows** (PowerShell, in the repo folder):
```powershell
.\build-apk.ps1
```
**macOS / Linux:**
```bash
npx cap sync android
cd android && ./gradlew assembleDebug
```
The APK ends up in `~/.compound-build/app/outputs/apk/debug/app-debug.apk`
(`%USERPROFILE%\.compound-build\...` on Windows). The build output lives outside the repo on
purpose, see `android/build.gradle`.

You can also open the `android/` folder in Android Studio and use Run or
Build > Build APK(s).

### Install on the phone

1. On the phone: Settings > About phone > tap **Build number** 7 times. This enables Developer options.
2. Settings > System > Developer options > turn on **USB debugging**.
3. Connect the phone by USB and allow debugging on the phone.
4. Install:
   ```bash
   adb install -r ~/.compound-build/app/outputs/apk/debug/app-debug.apk
   ```
   `adb` is in the Android SDK under `platform-tools`
   (Windows: `%LOCALAPPDATA%\Android\Sdk\platform-tools`, macOS: `~/Library/Android/sdk/platform-tools`).

Without a cable: copy the APK to the phone (USB file transfer, cloud drive, ...), open it in the
Files app and allow "Install unknown apps" when asked. `-r` / installing over the old version keeps
your data.

### Widgets and auto-tracking

Widgets work out of the box: long-press the home screen > Widgets > Compound.
Screen-time and Health Connect auto-tracking need extra permissions, see
[AUTOTRACK_SETUP.md](AUTOTRACK_SETUP.md).

---

## iPhone (iOS)

Building for iPhone needs a Mac with Xcode. Windows users can still do all the coding on Windows
and use the Mac only to build and install (that's what `update-iphone.sh` is for).

### Free vs. paid Apple ID

| | Free Apple ID | Apple Developer Program (99 €/$ per year) |
|---|---|---|
| Install from Xcode / `update-iphone.sh` | yes | yes |
| App keeps working for | 7 days, then reinstall | 1 year |
| TestFlight (install without a Mac) | no | yes |

Sideloading stores (SideStore, AltStore) also use a free Apple ID and the same 7-day limit. They
re-sign over Wi-Fi, but depend on Apple not blocking them; Xcode always works.

### First-time setup (once per Mac)

The Xcode project is created from the repo; it isn't checked in yet.

1. Create the iOS project:
   ```bash
   cd ~/Documents/compound-repo
   npx cap add ios
   npx cap sync ios
   open ios/App/App.xcodeproj
   ```
2. **Signing:** select the *App* target > Signing & Capabilities > tick *Automatically manage
   signing*, pick your Team (your Apple ID) and set a unique **Bundle Identifier**,
   e.g. `com.yourname.compound`.
3. **App Group** (the widgets read the app's data through it): on the *App* target click
   + Capability > **App Groups** and add `group.<your bundle id>`, e.g. `group.com.yourname.compound`.
4. **Widget bridge:** drag `ios-native/MainViewController.swift` and
   `ios-native/WidgetBridgePlugin.swift` into the *App* folder in Xcode (tick "Copy items if
   needed" and the App target). Then in `ios/App/App/SceneDelegate.swift` change
   `window?.rootViewController = CAPBridgeViewController()` to
   `window?.rootViewController = MainViewController()`.
   Without this the app runs, but widgets never get data.
5. **Widget extension:** File > New > Target > **Widget Extension**, name it `CompoundWidgets`
   (no Live Activity, no configuration intent). Replace the generated Swift file with
   `ios-native/CompoundWidgets/CompoundWidgets.swift`. Give this target the **same Team** and the
   **same App Group** as the app.
6. If your App Group isn't `group.com.lukasfey.compound`, search the two Swift files for that
   string and replace it with yours.
7. For Google sign-in / sync: add your `GoogleService-Info.plist` (see
   [Cloud sync](#cloud-sync-and-your-own-firebase-project)) to the App folder in Xcode.
8. Connect the iPhone, select it at the top of Xcode and press **Run** once. This registers the
   phone with your Apple ID.
9. On the iPhone, the first time only: Settings > General > VPN & Device Management > your Apple
   ID > **Trust**. Also turn on Settings > Privacy & Security > **Developer Mode** if iOS asks.

### Build and install updates

With the iPhone connected (cable, or paired over Wi-Fi in Xcode):
```bash
bash ~/Documents/compound-repo/update-iphone.sh
```
It pulls the latest code from GitHub, copies the app into the Xcode project, builds and installs
it on the phone. Your data stays. If no iPhone is connected, it leaves `Compound.ipa` on the
Desktop instead (for SideStore/AltStore).

If your Xcode project lives somewhere other than `ios/` in the repo, point the script at it:
`COMPOUND_IOS_DIR=/path/to/project bash update-iphone.sh` (the folder that contains `ios/App`).

---

## Website

The dashboard is plain static files in `website/` (no build step). Locally:
```bash
cd website
python3 serve.py 8790      # then open http://localhost:8790
```
`serve.py` adds the header Google sign-in needs; a plain static server works except for sign-in.
"Preview" on the sign-in screen shows sample data without an account.

Deploy (needs access to the Firebase project, `firebase login` first):
```bash
# refresh the /app copy of the phone app, then upload
robocopy www website\app /MIR      # Windows
rsync -a --delete www/ website/app/ # macOS / Linux
cd website && firebase deploy --only hosting
```
`Update Compound.bat` does both on Windows.

The `/app` copy can be installed on any phone from the browser (Share > Add to Home Screen on
iPhone, menu > Install app on Android). It's the same app, but without native widgets.

---

## Cloud sync and your own Firebase project

Sync is optional: without signing in, everything stays on the device.

The project is wired to the Firebase project `iron-log-5324e`. If you fork this, create your own:

1. https://console.firebase.google.com > Add project.
2. **Authentication** > Sign-in method > enable **Google**.
3. **Firestore Database** > create. Rules (each user can only read/write their own document):
   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{db}/documents {
       match /users/{uid}/{document=**} {
         allow read, write: if request.auth != null && request.auth.uid == uid;
       }
     }
   }
   ```
4. Register the apps and put the config files in place:
   - **Android:** add an Android app with package `com.ironlog.app` (or your own `applicationId`
     from `android/app/build.gradle`), add your SHA-1 (`cd android && ./gradlew signingReport`),
     download `google-services.json` to `android/app/`. It's in `.gitignore` on purpose.
   - **iPhone:** add an iOS app with your bundle ID, download `GoogleService-Info.plist` and add
     it in Xcode (step 7 above).
   - **Web:** add a Web app and paste its config into `website/js/firebase-init.js` and
     `www/js/webShim.js` (the `CONFIG` object).
5. `website/.firebaserc`: change the project ID to yours.

How sync works: the whole dataset is one Firestore document, `users/{uid}/backup/data`. Every
device keeps the version it last synced and does a three-way merge before writing
(`www/js/data/syncMerge.js`), so changes made on two devices at the same time are combined
instead of one overwriting the other. Food is one note per day; if two devices add lines to the
same day, both are kept and the numbers are added up.

Kept per device only, never synced: AI settings and API key, "Hide private habits", the
in-progress workout draft.

---

## Day-to-day: one-click update

**Windows:** double-click **`Update Compound.bat`**. It
1. builds the Android APK (`build-apk.ps1`),
2. refreshes `website/app` and deploys the website (skips with an error if you have no Firebase access),
3. commits and pushes everything to GitHub.

**Mac (iPhone):** after that, run `bash ~/Documents/compound-repo/update-iphone.sh` with the iPhone
connected.

Pure Mac workflow: commit/push from the Mac, build Android with `./gradlew assembleDebug`, deploy
the website with `rsync` + `firebase deploy` as above, and run `update-iphone.sh` for the iPhone.

---

## Working on the code

- **One app, two looks.** All screens are shared JS in `www/js/ui/screens/`. The iPhone look is
  switched on by the `ios` class on `<html>` (set in `www/js/webShim.js`; add `?ios=1` to the URL
  to see it in a desktop browser). Android uses the "logbook" look. Every change has to work in
  both, Android is not allowed to fall behind.
- **Try it in a browser:** `cd www && python3 -m http.server 8765`, open
  http://localhost:8765 (Android look) or http://localhost:8765/?ios=1 (iPhone look).
- **Website** has its own code in `website/js/app.js` and `website/wide.css`, with layouts for
  big screens and 14" laptops. Features should exist on the phone and the website.
- **Shared files** that must stay identical in both places:
  `www/js/data/syncMerge.js` = `website/js/syncMerge.js`, `www/js/data/macroAI.js` = `website/js/macroAI.js`.
- **Data changes:** add a migration in `www/js/data/storage.js` `load()`, and add any new
  top-level key to `restore()` in `www/js/data/backupRepository.js`, or sync will drop it.
- After changing `www/`, Android needs `npx cap sync android` (the build script does it) and
  iPhone needs `npx cap copy ios` (`update-iphone.sh` does it).

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `No Java found` (Windows) | Install Android Studio, or set `JAVA_HOME` to a JDK 21. |
| Gradle: SDK location not found | Open `android/` once in Android Studio, it creates `android/local.properties`. |
| Google sign-in fails on Android | `google-services.json` missing, or your SHA-1 isn't in Firebase. |
| iPhone: "Untrusted Developer" | Settings > General > VPN & Device Management > Trust. |
| iPhone: app stopped opening after a week | Free Apple ID: run `update-iphone.sh` again. |
| iPhone: install fails, device not registered | Run once from Xcode with the phone selected (setup step 8). |
| Widgets on iPhone stay empty | App Group missing on one of the two targets, or `MainViewController` not set (setup steps 3 to 5). |
| `Update Compound.bat` doesn't upload | Run the two `git config --global` commands from the setup section. |
| Website shows an old version | Check the build marker at the bottom of the sidebar, then hard-reload (Ctrl+F5 / Cmd+Shift+R). |
