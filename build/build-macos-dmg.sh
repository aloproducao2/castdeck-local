#!/usr/bin/env bash
# Builds the optional universal macOS .app + .dmg from the raw macOS binaries.
# Runs on macOS (local Mac or GitHub Actions macos-latest). The raw binaries remain
# the primary/legacy downloads and keep their own updater; this script only adds a DMG.
set -euo pipefail

VERSION="${1:?usage: build-macos-dmg.sh <version> [arm64-binary] [x64-binary]}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ARM="${2:-}"
X64="${3:-}"
if [ -z "$ARM" ]; then
  for f in "$ROOT/dist/CastDeck-$VERSION-macos-arm64" "$ROOT/dist/CastDeck-macos-arm64"; do
    [ -f "$f" ] && ARM="$f" && break
  done
fi
if [ -z "$X64" ]; then
  for f in "$ROOT/dist/CastDeck-$VERSION-macos-x64" "$ROOT/dist/CastDeck-macos-x64"; do
    [ -f "$f" ] && X64="$f" && break
  done
fi
[ -f "$ARM" ] || { echo "missing macOS arm64 binary"; exit 1; }
[ -f "$X64" ] || { echo "missing macOS x64 binary"; exit 1; }

command -v hdiutil >/dev/null || { echo "hdiutil not found: run this on macOS"; exit 1; }
command -v codesign >/dev/null || { echo "codesign not found: run this on macOS"; exit 1; }
command -v sips >/dev/null || { echo "sips not found: run this on macOS"; exit 1; }
command -v iconutil >/dev/null || { echo "iconutil not found: run this on macOS"; exit 1; }

OUT="$ROOT/dist/mac"
WORK="$OUT/build"
APP="$WORK/CastDeck.app"
DMG="$OUT/CastDeck-$VERSION-macos-universal.dmg"
rm -rf "$WORK" "$DMG"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

echo "[mac-dmg] copying binaries..."
cp "$ARM" "$APP/Contents/MacOS/CastDeck-arm64"
cp "$X64" "$APP/Contents/MacOS/CastDeck-x64"
chmod +x "$APP/Contents/MacOS/CastDeck-arm64" "$APP/Contents/MacOS/CastDeck-x64"

cat > "$APP/Contents/MacOS/CastDeck" <<'LAUNCHER'
#!/bin/bash
DIR="$(cd "$(dirname "$0")" && pwd)"
if [ "$(uname -m)" = "arm64" ]; then
  exec "$DIR/CastDeck-arm64" "$@"
else
  exec "$DIR/CastDeck-x64" "$@"
fi
LAUNCHER
chmod +x "$APP/Contents/MacOS/CastDeck"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>pt_BR</string>
  <key>CFBundleDisplayName</key><string>CastDeck Local</string>
  <key>CFBundleExecutable</key><string>CastDeck</string>
  <key>CFBundleIconFile</key><string>icon.icns</string>
  <key>CFBundleIdentifier</key><string>live.flue.castdeck</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>CastDeck</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.video</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSHumanReadableCopyright</key><string>Copyright © 2026 Miguel Kallemback / flue.live — AGPL-3.0-or-later</string>
</dict>
</plist>
PLIST

echo "[mac-dmg] generating icon..."
SRC="$ROOT/build/assets/icon-256.png"
[ -f "$SRC" ] || SRC="$ROOT/public/icon.png"
ICONSET="$WORK/icon.iconset"
rm -rf "$ICONSET"
mkdir -p "$ICONSET"
for spec in "16 icon_16x16.png" "32 icon_16x16@2x.png" "32 icon_32x32.png" "64 icon_32x32@2x.png" "128 icon_128x128.png" "256 icon_128x128@2x.png" "256 icon_256x256.png" "512 icon_256x256@2x.png" "512 icon_512x512.png" "1024 icon_512x512@2x.png"; do
  size="${spec%% *}"; name="${spec#* }"
  sips -z "$size" "$size" "$SRC" --out "$ICONSET/$name" >/dev/null
done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/icon.icns"

echo "[mac-dmg] signing app (ad-hoc)..."
xattr -cr "$APP" 2>/dev/null || true
codesign --force --deep --sign - "$APP"

# Staging folder for the DMG: app + Applications shortcut for drag-to-install.
STAGE="$OUT/stage"
rm -rf "$STAGE"
mkdir -p "$STAGE"
cp -R "$APP" "$STAGE/CastDeck.app"
ln -s /Applications "$STAGE/Applications"
xattr -cr "$STAGE/CastDeck.app" 2>/dev/null || true

echo "[mac-dmg] creating DMG..."
hdiutil create -volname "CastDeck Local" -srcfolder "$STAGE" -ov -format UDZO "$DMG" >/dev/null
hdiutil verify "$DMG" >/dev/null

# Checksum asset used by the GitHub-based DMG updater.
( cd "$OUT" && shasum -a 256 "$(basename "$DMG")" | awk '{print $1"  CastDeck-'"$VERSION"'-macos-universal.dmg"}' > SHA256SUMS.txt )

echo "[mac-dmg] OK: $DMG"
ls -lh "$DMG" "$OUT/SHA256SUMS.txt"
cat "$OUT/SHA256SUMS.txt"
