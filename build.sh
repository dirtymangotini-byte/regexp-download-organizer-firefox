#!/usr/bin/env bash
# Build the loadable folder and the two archives (xpi and zip).
set -euo pipefail
cd "$(dirname "$0")"

VERSION="$(node -p "require('./manifest.json').version")"
NAME="regexp-download-organizer-$VERSION"
DIST="dist"
STAGE="$DIST/$NAME"

rm -rf "$DIST"
mkdir -p "$STAGE"

cp -R manifest.json background.js lib icons options content "$STAGE/"

# The manifest must sit at the archive root, so zip from inside the stage.
(
  cd "$STAGE"
  rm -f "../../$DIST/$NAME.xpi" "../../$DIST/$NAME.zip"
  zip -qr -X "../../$DIST/$NAME.xpi" manifest.json background.js lib icons options content
  zip -qr -X "../../$DIST/$NAME.zip" manifest.json background.js lib icons options content
)

echo "Unpacked add-on: $STAGE  (load $STAGE/manifest.json in about:debugging)"
echo "Archives:        $DIST/$NAME.xpi  and  $DIST/$NAME.zip"
