#!/bin/sh
# Double-click to open the Human body atlas. Close this window to stop it.
cd "$(dirname "$0")/web" || exit 1
PORT=8123
while nc -z 127.0.0.1 $PORT 2>/dev/null; do PORT=$((PORT + 1)); done
(sleep 1; open "http://localhost:$PORT/") &
echo "Human body atlas: http://localhost:$PORT/  (close this window to stop)"
exec python3 -m http.server $PORT --bind 127.0.0.1
