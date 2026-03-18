#!/usr/bin/env bash
#
# Registers the pi-github native messaging host with Chrome/Chromium.
# Run this once after building the native host.
#
# Usage: ./install.sh [chrome-extension-id]
#

set -euo pipefail

HOST_NAME="com.mariozechner.pi_github"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
HOST_SCRIPT="$SCRIPT_DIR/../dist/native-host/host.js"

# Default extension ID — update after loading the extension in Chrome
EXTENSION_ID="${1:-"*"}"

# Detect OS and set manifest directory
case "$(uname -s)" in
  Linux*)
    MANIFEST_DIR="$HOME/.config/google-chrome/NativeMessagingHosts"
    MANIFEST_DIR_CHROMIUM="$HOME/.config/chromium/NativeMessagingHosts"
    ;;
  Darwin*)
    MANIFEST_DIR="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
    MANIFEST_DIR_CHROMIUM="$HOME/Library/Application Support/Chromium/NativeMessagingHosts"
    ;;
  *)
    echo "Unsupported OS: $(uname -s)"
    exit 1
    ;;
esac

# Create the native messaging host manifest
create_manifest() {
  local dir="$1"
  mkdir -p "$dir"

  cat > "$dir/$HOST_NAME.json" <<EOF
{
  "name": "$HOST_NAME",
  "description": "Pi coding agent bridge for GitHub Chrome extension",
  "path": "$(which node)",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://$EXTENSION_ID/"
  ],
  "args": ["$HOST_SCRIPT"]
}
EOF
  echo "Installed native messaging host manifest to: $dir/$HOST_NAME.json"
}

# Install for Chrome
create_manifest "$MANIFEST_DIR"

# Also install for Chromium if it exists
if [ -d "$(dirname "$MANIFEST_DIR_CHROMIUM")" ]; then
  create_manifest "$MANIFEST_DIR_CHROMIUM"
fi

echo ""
echo "Done! Make sure to:"
echo "  1. Build the native host: npm run build:host"
echo "  2. Load the extension in Chrome (chrome://extensions)"
echo "  3. Re-run this script with the extension ID if you used '*'"
