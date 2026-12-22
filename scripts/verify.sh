#!/usr/bin/env sh
set -eu
npm ci
npm ci --prefix qa
npm run build
npm test
