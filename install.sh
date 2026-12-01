#!/bin/bash
set -euo pipefail

install_workshop() (
  [[ "$(uname -s)" == Darwin ]] || { echo "Irudd Workshop requires macOS." >&2; return 1; }
  xcode-select -p >/dev/null 2>&1 || { echo "Run xcode-select --install, then run the installer again." >&2; return 1; }
  local root="${IRUDD_INSTALL_ROOT:-$HOME/Library/Application Support/Irudd Workshop Installer}"
  local applications="${IRUDD_APPLICATIONS_DIR:-$HOME/Applications}" bin="${IRUDD_BIN_DIR:-$HOME/.local/bin}"
  local origin="${IRUDD_REPOSITORY:-https://github.com/alundgren/irudd-game-tools.git}" branch="${IRUDD_BRANCH:-main}"
  local source="$root/source" link="$applications/Irudd Workshop.app" build vp version commit stage="" placing="" aside=""
  for path in "$root" "$applications" "$bin"; do
    [[ "$path" == /* && "$path" != / ]] || { echo "Install paths must be absolute directories." >&2; return 1; }
  done
  mkdir -p "$root/builds" "$applications" "$bin"
  mkdir "$root/.install-lock" || { echo "Another install owns $root/.install-lock. If interrupted, remove the empty lock directory and retry." >&2; return 1; }
  trap 'rmdir "$root/.install-lock"; for path in "$stage" "$placing" "$aside"; do if [[ -n "$path" ]]; then rm -rf "$path"; fi; done' EXIT
  if [[ -L "$link" ]]; then
    [[ "$(readlink "$link")" == "$root/builds/"*"/Irudd Workshop.app" ]] || { echo "Another application owns $link." >&2; return 1; }
  elif [[ -e "$link" ]]; then
    [[ "$(plutil -extract CFBundleIdentifier raw -o - "$link/Contents/Info.plist" 2>/dev/null)" == com.irudd.workshop ]] || { echo "Another application owns $link." >&2; return 1; }
    if ps -axww -o command= | IRUDD_APP_EXE="$link/Contents/MacOS/Irudd Workshop" awk 'index($0, ENVIRON["IRUDD_APP_EXE"]) == 1 { found = 1 } END { exit !found }'; then echo "Quit Irudd Workshop, then run the installer again." >&2; return 1; fi
  fi
  local command="$bin/irudd" target="$link/Contents/Resources/irudd"
  if [[ -e "$command" || -L "$command" ]]; then
    [[ -L "$command" && ( "$(readlink "$command")" == "$target" || "$(readlink "$command")" == "$link/Contents/MacOS/irudd" ) ]] || { echo "Another command owns $command." >&2; return 1; }
  fi
  export GIT_TERMINAL_PROMPT=0 CI=true
  if [[ ! -d "$source/.git" ]]; then git clone --depth 1 --branch "$branch" -- "$origin" "$source"; fi
  [[ "$(git -C "$source" remote get-url origin)" == "$origin" && -z "$(git -C "$source" status --porcelain)" ]] || { echo "Check local edits and the Git remote in $source." >&2; return 1; }
  git -C "$source" fetch --depth 1 origin "$branch"
  commit="$(git -C "$source" rev-parse FETCH_HEAD)"
  git -C "$source" checkout --quiet --detach "$commit"
  build="$root/builds/$commit"
  if [[ ! -d "$build/Irudd Workshop.app" ]]; then
    stage="$(mktemp -d "$root/builds/.preparing.XXXXXX")"
    vp="${IRUDD_VP:-$(command -v vp || true)}"
    if [[ -z "$vp" || ! -x "$vp" ]]; then
      version="$(awk '/^  vite-plus: / {print $2; exit}' "$source/pnpm-workspace.yaml")"
      [[ -n "$version" ]] || { echo "Missing Vite+ version in pnpm-workspace.yaml." >&2; return 1; }
      curl -fsSL --connect-timeout 15 --max-time 120 https://vite.plus/install.sh -o "$stage/vite-install.sh"
      VP_HOME="$HOME/.vite-plus" VP_VERSION="$version" VP_NODE_MANAGER=no bash "$stage/vite-install.sh"
      vp="$HOME/.vite-plus/bin/vp"
    fi
    cd "$source"
    export PATH="$(dirname "$vp"):$PATH"
    "$vp" install --frozen-lockfile
    "$vp" -C apps/desktop exec install-electron
    "$vp" node --import ./packages/document/test/support/register.ts apps/desktop/scripts/package.ts --out "$stage/package"
    mv "$stage/package" "$build"
  fi
  placing="$applications/.irudd-workshop-$$.app"
  cp -Rc "$build/Irudd Workshop.app" "$placing" 2>/dev/null || { rm -rf "$placing"; cp -R "$build/Irudd Workshop.app" "$placing"; }
  if [[ -e "$link" || -L "$link" ]]; then
    aside="$applications/.irudd-workshop-$$.old"
    mv "$link" "$aside"
  fi
  mv "$placing" "$link"
  placing=""
  local temp_command="$bin/.irudd-$$"
  ln -s "$target" "$temp_command"
  mv -fh "$temp_command" "$command"
  if [[ "${IRUDD_NO_AGENTS:-0}" != 1 ]]; then
    "$command" agents connect || echo "Some agents could not be connected. Run irudd agents connect to retry." >&2
  fi
  echo "Installed $link. The command line tool is $command."
  if [[ "${IRUDD_NO_LAUNCH:-0}" != 1 ]]; then open "$link"; fi
)

install_workshop
