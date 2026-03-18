#!/usr/bin/env bash
# Generate simple PNG icons from an SVG using ImageMagick (if available)
# or just create placeholder files.

set -euo pipefail

ICONS_DIR="$(cd "$(dirname "$0")/../public/icons" && pwd)"

# Create a simple SVG with the pi symbol
SVG='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="16" fill="#0d1117"/>
  <text x="64" y="92" font-family="serif" font-size="90" fill="#58a6ff" text-anchor="middle">π</text>
</svg>'

echo "$SVG" > "$ICONS_DIR/icon.svg"

if command -v convert &>/dev/null; then
  for size in 16 48 128; do
    convert -background none -resize "${size}x${size}" "$ICONS_DIR/icon.svg" "$ICONS_DIR/icon-${size}.png"
    echo "Generated icon-${size}.png"
  done
else
  echo "ImageMagick not found. SVG icon created at $ICONS_DIR/icon.svg"
  echo "To generate PNGs, install ImageMagick and re-run this script."
  echo "Or manually convert the SVG to 16x16, 48x48, and 128x128 PNGs."
fi
