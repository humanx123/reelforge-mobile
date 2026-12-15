#!/usr/bin/env bash
# ReelForge: tu propio servidor de IA en el teléfono, con Termux.
#   curl -fsSL https://humanx123.github.io/reelforge-mobile/termux.sh | bash
# Instala Node y FreeLLMAPI (ya empaquetado, ~4 MB) en ~/.reelforge y el comando «reelforge».
# Con «-s -- --botones» además deja que la app ReelForge abra este servidor con sus botones (ajuste
# allow-external-apps de Termux; Android pide permiso aparte para cada app).
# Código: https://github.com/humanx123/reelforge-mobile/tree/main/termux
SHA256=8b8137dd4d8267af233c406057571cda810aac760c3c96ad1338a8fe685075c8
SITE="${REELFORGE_SITE:-https://humanx123.github.io/reelforge-mobile}"

say() { printf '\033[1;35m▸\033[0m %s\n' "$1"; }
die() { printf '\033[1;31m✖ %s\033[0m\n' "$1" >&2; exit 1; }
node_ok() { command -v node >/dev/null 2>&1 && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' 2>/dev/null; }
apt_get() { DEBIAN_FRONTEND=noninteractive apt-get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold "$@" </dev/null; }

main() {
  set -eu
  local base="$HOME/.reelforge" termux='' bindir wizard=1 was='' buttons='' a
  for a in "$@"; do case "$a" in --sin-asistente) wizard='' ;; --botones) buttons=1 ;; esac; done
  case "${PREFIX:-}" in *com.termux*) termux=1 ;; esac

  if [ -n "$termux" ]; then
    bindir="$PREFIX/bin"
    if [ -n "$buttons" ]; then
      local props="$HOME/.termux/termux.properties"
      mkdir -p "$HOME/.termux"
      touch "$props"
      if ! grep -Eq '^[[:space:]]*allow-external-apps[[:space:]]*=[[:space:]]*true' "$props"; then
        sed -i -E '/^[[:space:]]*allow-external-apps[[:space:]]*=/d' "$props"
        printf '\nallow-external-apps = true\n' >> "$props"
        say "Los botones de ReelForge ya pueden abrir este servidor."
      fi
    fi
    if ! node_ok; then
      say "Instalando Node (puede tardar unos minutos)…"
      apt_get update || die "Termux no pudo leer sus repositorios. Si lo instalaste de Google Play, usa el de F-Droid. Si no, ejecuta «termux-change-repo» y repite."
      # A fresh Termux must be upgraded first: new Node with old libraries does not start.
      apt_get full-upgrade || die "No se pudieron actualizar los paquetes de Termux."
      apt_get install nodejs-lts curl tar coreutils || apt_get install nodejs curl tar coreutils || die "No se pudo instalar Node."
      # Some mirrors still carry an older Node LTS: the current Node also works.
      node_ok || { say "Ese Node es antiguo; instalo el actual…"; apt_get install nodejs || true; }
    fi
  else
    bindir="$HOME/.local/bin"
  fi
  node_ok || die "Hace falta Node 22.13 o más nuevo."

  TMP_RF="$(mktemp -d)"
  trap 'rm -rf "$TMP_RF"' EXIT
  say "Descargando el servidor…"
  curl -fsSL --retry 3 "$SITE/termux/servidor.tgz" -o "$TMP_RF/s.tgz" </dev/null || die "No se pudo descargar. Revisa tu conexión."
  echo "$SHA256  $TMP_RF/s.tgz" | sha256sum -c - >/dev/null 2>&1 || die "La descarga no coincide con su huella. Vuelve a intentarlo en unos minutos."
  mkdir -p "$TMP_RF/app" "$bindir" "$base"
  chmod 700 "$base"
  tar -xzf "$TMP_RF/s.tgz" -C "$TMP_RF/app"

  if [ -f "$base/app/reelforge.mjs" ] && [ -f "$base/servidor.pid" ]; then
    was=1
    node "$base/app/reelforge.mjs" detener </dev/null || true
  fi
  rm -rf "$base/app"
  mv "$TMP_RF/app" "$base/app"
  printf '#!%s\nexec node "%s/app/reelforge.mjs" "$@"\n' "$(command -v sh)" "$base" > "$bindir/reelforge"
  chmod 755 "$bindir/reelforge"
  say "Instalado. Comando: reelforge"

  if [ -z "$wizard" ]; then
    [ -z "$was" ] || "$bindir/reelforge" iniciar </dev/null
  elif (: </dev/tty) 2>/dev/null; then
    "$bindir/reelforge" asistente </dev/tty
  else
    "$bindir/reelforge" iniciar </dev/null
    say "Agrega tus claves con: reelforge claves"
  fi
}
main "$@"
