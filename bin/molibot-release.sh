#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
OUTPUT_DIR="${1:-$ROOT_DIR/dist/molibot-release}"
MARKER_FILE=".molibot-release"

if [[ -e "$OUTPUT_DIR" && ! -f "$OUTPUT_DIR/$MARKER_FILE" ]]; then
  if [[ -d "$OUTPUT_DIR" ]] && [[ -z "$(find "$OUTPUT_DIR" -mindepth 1 -maxdepth 1 -print -quit)" ]]; then
    :
  else
    echo "Refusing to overwrite non-release directory: $OUTPUT_DIR" >&2
    echo "Choose an empty directory or an existing Molibot release directory containing $MARKER_FILE." >&2
    exit 1
  fi
fi

ensure_root_dependency() {
  local package_name="$1"
  local package_spec="$2"
  local has_dependency
  has_dependency="$(node -e "const p=require('./package.json'); const deps={...(p.dependencies||{}), ...(p.optionalDependencies||{})}; process.stdout.write(deps[process.argv[1]] ? '1' : '0')" "$package_name")"
  if [[ "$has_dependency" == "1" ]]; then
    return 0
  fi
  echo "Adding missing root production dependency: $package_spec"
  pnpm add --lockfile-only --save-prod "$package_spec"
}

(
  cd "$ROOT_DIR"
  ensure_root_dependency "qrcode-terminal" "qrcode-terminal@^0.12.0"
  ensure_root_dependency "mpg123-decoder" "mpg123-decoder@^1.0.3"
)

if [[ "${MOLIBOT_RELEASE_SKIP_BUILD:-0}" != "1" ]]; then
  (
    cd "$ROOT_DIR"
    pnpm install --frozen-lockfile
    pnpm run build
  )
fi

rm -rf "$OUTPUT_DIR"
mkdir -p "$OUTPUT_DIR/bin"
printf "molibot release bundle\n" > "$OUTPUT_DIR/$MARKER_FILE"

cp -R "$ROOT_DIR/build" "$OUTPUT_DIR/build"
cp "$ROOT_DIR/package.json" "$OUTPUT_DIR/package.json"
cp "$ROOT_DIR/pnpm-lock.yaml" "$OUTPUT_DIR/pnpm-lock.yaml"
cp "$ROOT_DIR/pnpm-workspace.yaml" "$OUTPUT_DIR/pnpm-workspace.yaml"
cp "$ROOT_DIR/.env.example" "$OUTPUT_DIR/.env.example"

mkdir -p "$OUTPUT_DIR/scripts/runtime"
cp "$ROOT_DIR/scripts/start-server.mjs" "$OUTPUT_DIR/scripts/start-server.mjs"
# Copy every runtime module (excluding tests). Never enumerate files by hand here:
# start-server.mjs imports these at startup, so a missing one is a hard boot failure.
for runtime_module in "$ROOT_DIR"/scripts/runtime/*.mjs; do
  [[ -e "$runtime_module" ]] || continue
  case "$runtime_module" in
    *.test.mjs) continue ;;
  esac
  cp "$runtime_module" "$OUTPUT_DIR/scripts/runtime/$(basename "$runtime_module")"
done

for script_name in molibot.js molibot-release.sh molibot-manage.js molibot-plugin-validate.js molibot-service.sh molibot-update.sh molibot-control.js molibot-control-service.sh; do
  if [[ -f "$ROOT_DIR/bin/$script_name" ]]; then
    cp "$ROOT_DIR/bin/$script_name" "$OUTPUT_DIR/bin/$script_name"
  fi
done

mkdir -p "$OUTPUT_DIR/package"
# Keep this list in sync with BUILTIN_PACKAGES in src/lib/server/plugins/contract/builtinBootstrap.ts.
# scripts/runtime/release-bundle.test.mjs fails when the two lists drift apart.
for plugin_package in external-subagent trace-viewer cloudflare-html github-issues twitter-likes; do
  if [[ -d "$ROOT_DIR/package/$plugin_package" ]]; then
    cp -R "$ROOT_DIR/package/$plugin_package" "$OUTPUT_DIR/package/$plugin_package"
  fi
done

if [[ -d "$ROOT_DIR/assets/test-images" ]]; then
  mkdir -p "$OUTPUT_DIR/assets"
  cp -R "$ROOT_DIR/assets/test-images" "$OUTPUT_DIR/assets/test-images"
fi

if [[ -d "$ROOT_DIR/src/lib/server/agent/prompts" ]]; then
  mkdir -p "$OUTPUT_DIR/src/lib/server/agent"
  cp -R "$ROOT_DIR/src/lib/server/agent/prompts" "$OUTPUT_DIR/src/lib/server/agent/prompts"
fi

if [[ -d "$ROOT_DIR/src/lib/server/agent/tools/subagent-agents" ]]; then
  mkdir -p "$OUTPUT_DIR/build/server/chunks"
  cp -R "$ROOT_DIR/src/lib/server/agent/tools/subagent-agents" "$OUTPUT_DIR/build/server/chunks/subagent-agents"
fi

(
  cd "$OUTPUT_DIR"
  pnpm install --prod --no-optional --frozen-lockfile
)

# Strip source maps from entire production release bundle to prevent source disclosure and reduce size
find "$OUTPUT_DIR" -name "*.map" -type f -delete

cat > "$OUTPUT_DIR/README.release.md" <<'EOF'
# Molibot Release Bundle

This directory is a production runtime artifact. Start it with:

```bash
NODE_ENV=production pnpm start
```

For background process management:

```bash
MOLIBOT_APP_DIR="$(pwd)" ./bin/molibot-service.sh start
```

Keep `.env` and `DATA_DIR` outside this directory so releases can be replaced safely.
EOF

echo "Molibot release bundle created: $OUTPUT_DIR"
