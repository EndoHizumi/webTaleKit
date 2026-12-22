#!/usr/bin/env node
// src の .js（テストを除く）を、そのまま dist/src へ写す。
// tsc は tsconfig.json の include に並べた .ts しか出さないので、手書きの .js（src/core/index.js・
// src/editor/domParserAdapter.js など）はここで配る。ESM のまま写す（index.js と同じ扱い）。
'use strict'

const path = require('path')
const fs = require('fs')

const repoDir = path.resolve(__dirname, '..')
const srcDir = path.join(repoDir, 'src')
const distDir = path.join(repoDir, 'dist')

function findJsSources(dir) {
  const found = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      found.push(...findJsSources(entryPath))
    } else if (/\.js$/i.test(entry.name) && !/\.test\.js$/i.test(entry.name)) {
      found.push(entryPath)
    }
  }
  return found
}

for (const source of findJsSources(srcDir)) {
  const rel = path.relative(repoDir, source)
  const dest = path.join(distDir, rel)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.copyFileSync(source, dest)
  console.log(`copy ${rel.replace(/\\/g, '/')}`)
}
