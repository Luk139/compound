#!/bin/bash
# Builds Compound and installs it straight onto the iPhone (no SideStore needed).
# 1. pulls the latest code from GitHub (into this repo folder)
# 2. copies the web app (www) into the Xcode project (ios/ in this repo, or COMPOUND_IOS_DIR)
# 3. builds it, signed with your Apple ID in Xcode (widgets included)
# 4. installs it on the iPhone if it's connected by cable (or paired over Wi-Fi in Xcode);
#    otherwise packs Compound.ipa on the Desktop as before
# Free Apple ID: the app runs 7 days, then just run this again.
# Usage (Terminal):  bash ~/Documents/compound-repo/update-iphone.sh
#   ... testflight   builds a new version and uploads it to TestFlight instead of installing
# Everything runs inside main(), so bash has read the whole script before git pull can change it.
main() {
  set -e
  REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  # Where the Xcode project (the ios/ folder) lives: COMPOUND_IOS_DIR if set, else ios/ inside
  # this repo, else the older separate folder ~/Documents/workout-tracker_3
  if [ -n "$COMPOUND_IOS_DIR" ]; then APP="$COMPOUND_IOS_DIR"
  elif [ -d "$REPO/ios/App" ]; then APP="$REPO"
  else APP=~/Documents/workout-tracker_3; fi
  if [ ! -d "$APP/ios/App" ]; then
    echo "No Xcode project found. Create it once first, see README.md > iPhone (iOS)."; exit 1
  fi

  echo "== 1/4 Getting the latest version from GitHub"
  git -C "$REPO" pull --ff-only

  echo "== 2/4 Copying the app into the Xcode project"
  if [ "$APP" != "$REPO" ]; then rsync -a --delete "$REPO/www/" "$APP/www/"; fi
  cd "$APP"
  npx cap copy ios
  # app icon (light, dark and tinted) from ios-native/ into the Xcode project
  if [ -d "$REPO/ios-native/AppIcon.appiconset" ]; then
    rm -rf "$APP/ios/App/App/Assets.xcassets/AppIcon.appiconset"
    cp -R "$REPO/ios-native/AppIcon.appiconset" "$APP/ios/App/App/Assets.xcassets/AppIcon.appiconset"
  fi

  # Health purpose strings: Apple rejects the upload without them (the app links HealthKit)
  PLIST="$APP/ios/App/App/Info.plist"
  setplist() {
    /usr/libexec/PlistBuddy -c "Set :$1 \"$2\"" "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :$1 string \"$2\"" "$PLIST"
  }
  setplist NSHealthShareUsageDescription "Compound reads your workouts and runs from Apple Health so you do not have to log them by hand."
  setplist NSHealthUpdateUsageDescription "Compound saves the workouts and runs you log to Apple Health."
  /usr/libexec/PlistBuddy -c "Set :ITSAppUsesNonExemptEncryption false" "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :ITSAppUsesNonExemptEncryption bool false" "$PLIST"

  if [ "$1" = "testflight" ]; then
    # build number = date and time, so it always goes up and never needs typing
    BUILDNR="$(date +%Y%m%d%H%M)"
    echo "== 3/4 Building version for TestFlight (build $BUILDNR, takes a few minutes)"
    cd ios/App
    rm -rf build/Compound.xcarchive build/export
    xcodebuild archive -project App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' -archivePath build/Compound.xcarchive -derivedDataPath build -allowProvisioningUpdates CURRENT_PROJECT_VERSION="$BUILDNR" -quiet
    echo "== 4/4 Uploading to App Store Connect"
    cat > build/ExportOptions.plist <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>upload</string>
  <key>signingStyle</key><string>automatic</string>
  <key>uploadSymbols</key><false/>
</dict></plist>
PLIST
    xcodebuild -exportArchive -archivePath build/Compound.xcarchive -exportOptionsPlist build/ExportOptions.plist -exportPath build/export -allowProvisioningUpdates
    echo ""
    echo "Done: build $BUILDNR is uploaded. Apple emails you when it's processed (5 to 30 min),"
    echo "then it shows up in the TestFlight app on the iPhone."
    exit 0
  fi

  echo "== 3/4 Building (takes a few minutes)"
  cd ios/App
  xcodebuild -project App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' -derivedDataPath build -allowProvisioningUpdates -quiet
  APPBUNDLE="$PWD/build/Build/Products/Release-iphoneos/App.app"

  echo "== 4/4 Installing on the iPhone"
  DEVJSON="$(mktemp)"
  xcrun devicectl list devices --json-output "$DEVJSON" >/dev/null 2>&1 || true
  DEVICE="$(python3 -c '
import json, sys
try:
    d = json.load(open(sys.argv[1]))
except Exception:
    sys.exit(0)
for dev in d.get("result", {}).get("devices", []):
    hw = dev.get("hardwareProperties", {})
    if hw.get("platform") == "iOS" and dev.get("connectionProperties", {}).get("tunnelState") != "unavailable":
        print(dev.get("identifier", "")); break
' "$DEVJSON" 2>/dev/null)"
  rm -f "$DEVJSON"
  if [ -n "$DEVICE" ] && xcrun devicectl device install app --device "$DEVICE" "$APPBUNDLE"; then
    echo ""
    echo "Done: Compound is installed on the iPhone (widgets included). Valid for 7 days."
    echo "First time only: iPhone > Settings > General > VPN & Device Management > your Apple ID > Trust."
  else
    echo "No iPhone found (plug it in with the cable, unlock it, tap Trust), so packing an .ipa instead."
    rm -rf ~/Desktop/CompoundIPA && mkdir -p ~/Desktop/CompoundIPA/Payload
    cp -R "$APPBUNDLE" ~/Desktop/CompoundIPA/Payload/
    cd ~/Desktop/CompoundIPA && zip -qr Compound.ipa Payload && rm -rf Payload
    echo "Done: Desktop/CompoundIPA/Compound.ipa. Plug the iPhone in and run this script again to install it."
    open ~/Desktop/CompoundIPA
  fi
}
main "$@"
