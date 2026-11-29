#!/bin/bash
# Builds a fresh Compound.ipa for SideStore.
# 1. pulls the latest code from GitHub (into this repo folder)
# 2. copies the web app (www) into the Xcode project at ~/Documents/workout-tracker_3
# 3. builds and packs Compound.ipa on the Desktop
# Usage (Terminal):  bash ~/Documents/compound-repo/update-iphone.sh
# Everything runs inside main(), so bash has read the whole script before git pull can change it.
main() {
  set -e
  REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  APP=~/Documents/workout-tracker_3

  echo "== 1/3 Getting the latest version from GitHub"
  git -C "$REPO" pull --ff-only

  echo "== 2/3 Copying the app into the Xcode project"
  rsync -a --delete "$REPO/www/" "$APP/www/"
  cd "$APP"
  npx cap copy ios

  echo "== 3/3 Building (takes a few minutes)"
  cd ios/App
  xcodebuild -project App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' -derivedDataPath build -allowProvisioningUpdates -quiet
  rm -rf ~/Desktop/CompoundIPA && mkdir -p ~/Desktop/CompoundIPA/Payload
  cp -R build/Build/Products/Release-iphoneos/App.app ~/Desktop/CompoundIPA/Payload/
  cd ~/Desktop/CompoundIPA && zip -qr Compound.ipa Payload && rm -rf Payload
  echo ""
  echo "Done: Desktop/CompoundIPA/Compound.ipa"
  echo "Next: Finder > iPhone > Files > drag it onto SideStore, then SideStore > My Apps > + > Compound.ipa"
  open ~/Desktop/CompoundIPA
}
main "$@"
