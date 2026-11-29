#!/usr/bin/env bash
# Double-click this file on macOS, or run ./start.command on Linux, to build and start BidBrief and
# open it in the browser. It needs Docker, running. Nothing else has to be installed.
cd "$(dirname "$0")" || exit 1

fail() {
  echo
  echo "$1"
  [ -z "$BIDBRIEF_NO_BROWSER" ] && [ -t 0 ] && read -r -p "Press Enter to close."
  exit 1
}

command -v docker >/dev/null 2>&1 || fail "Docker is not installed. Get it from https://docs.docker.com/get-docker/"
docker info >/dev/null 2>&1 || fail "Docker is not running. Start Docker, wait until it is ready, and run this again."

echo "Building and starting BidBrief. The first time takes a few minutes."
docker compose up -d --build --wait ||
  fail 'BidBrief did not start. "docker compose logs" shows why. If a port is taken, create a file called .env here with one line such as WEB_PORT=8090 and run this again.'

port=$(sed -n 's/^[[:space:]]*WEB_PORT[[:space:]]*=[[:space:]]*"\{0,1\}\([0-9]\{1,\}\).*/\1/p' .env 2>/dev/null | tail -n 1)
url="http://localhost:${port:-8080}"
echo
echo "BidBrief is running at $url"
echo "To stop it and keep the data: docker compose stop"
if [ -z "$BIDBRIEF_NO_BROWSER" ]; then
  if command -v open >/dev/null 2>&1; then open "$url"; elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$url" >/dev/null 2>&1; fi
fi
