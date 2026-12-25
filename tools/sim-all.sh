#!/bin/sh
# Runs each matchup in its own process, six at a time.
cd "$(dirname "$0")/.." || exit 1
printf '%s\n' ${PAIRS:-0,0 1,1 3,3 5,5 7,7 7,6 5,4 3,2 2,1 4,4 6,5 1,0} | xargs -P 6 -I{} node tools/simulate.ts {} "${1:-3}" | grep -v '^ms'
