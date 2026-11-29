#!/usr/bin/env sh
# Launch the Linux edition of Editroom from the repository root.
cd "$(dirname "$0")/electron-app"
./node_modules/.bin/electron --no-sandbox .
