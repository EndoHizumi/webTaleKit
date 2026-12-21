#!/usr/bin/env node
// npm publish前に dist/ の内容を検証するスクリプト。
// - 必須ファイルの存在確認
// - テストファイルが混入していないか確認
// - package.jsonのmainから辿れる相対importがすべて解決できるか確認
'use strict'

const path = require('path')
const fs = require('fs')

const distDir = path.resolve(__dirname, '..', 'dist')
let hasError = false

function fail(message) {
  hasError = true
  console.error(`::error::${message}`)
}

console.log('## dist/ の必須ファイルを確認')
const requiredFiles = [
  'package.json',
  'src/core/index.js',
  'src/core/domElementHandler.js',
  'src/core/nodeToDomConverter.js',
  'src/core/drawer.js',
  'src/core/scenarioManager.js',
  'parser/cli.js',
  'parser/checker.js',
]
for (const relPath of requiredFiles) {
  const filePath = path.join(distDir, relPath)
  if (!fs.existsSync(filePath)) {
    fail(`必須ファイルが見つかりません: dist/${relPath}`)
  }
}

console.log('## テストファイルが混入していないか確認')
function findTestFiles(dir) {
  const found = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      found.push(...findTestFiles(entryPath))
    } else if (/\.test\.[jt]s$/i.test(entry.name)) {
      found.push(entryPath)
    }
  }
  return found
}
const testFiles = fs.existsSync(distDir) ? findTestFiles(distDir) : []
if (testFiles.length > 0) {
  fail(`distにテストファイルが混入しています: ${testFiles.join(', ')}`)
}

console.log('## main のimportチェーンがすべて解決できるか確認')
const pkgPath = path.join(distDir, 'package.json')
if (fs.existsSync(pkgPath)) {
  const pkg = require(pkgPath)
  const mainFile = path.resolve(distDir, pkg.main)
  if (!fs.existsSync(mainFile)) {
    fail(`mainファイルが見つかりません: ${mainFile}`)
  } else {
    const src = fs.readFileSync(mainFile, 'utf8')
    const importLines = src.match(/^import .*/gm) || []
    for (const line of importLines) {
      const m = line.match(/from\s+['"](\..*?)['"]/)
      if (!m) continue
      const resolved = path.resolve(path.dirname(mainFile), m[1])
      const candidates = [resolved, `${resolved}.js`, path.join(resolved, 'index.js')]
      const found = candidates.some((candidate) => fs.existsSync(candidate))
      if (!found) {
        fail(`importが解決できません: "${m[1]}" (from ${path.relative(distDir, mainFile)})`)
      }
    }
  }
}

console.log('## src の .ts・.js がすべて dist に出ているか確認')
// tsconfig.json の include はファイルを 1 つずつ並べる形なので、足し忘れると黙って配布物から抜ける。
// index.js から辿れないファイル（使う側が直接読み込む padNav など）は上の確認では見つからない（#321）
// 手書きの .js（src/editor/domParserAdapter.js など）は scripts/copy-js-sources.js が写す。
function findSources(dir) {
  const found = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      found.push(...findSources(entryPath))
    } else if (/\.[jt]s$/i.test(entry.name) && !/\.(test|d)\.ts$/i.test(entry.name) && !/\.test\.js$/i.test(entry.name)) {
      found.push(entryPath)
    }
  }
  return found
}
const repoDir = path.resolve(__dirname, '..')
for (const source of findSources(path.join(repoDir, 'src'))) {
  const rel = path.relative(repoDir, source).replace(/\\/g, '/')
  const built = path.join(distDir, rel.replace(/\.ts$/i, '.js'))
  if (!fs.existsSync(built)) {
    const hint = /\.ts$/i.test(rel) ? 'tsconfig.json の include に足してください' : 'scripts/copy-js-sources.js が写しているか確かめてください'
    fail(`dist に出ていません: ${rel}（${hint}）`)
  }
}

if (hasError) {
  console.error('dist/ の検証に失敗しました。')
  process.exit(1)
}
console.log('dist/ の検証に成功しました。')
