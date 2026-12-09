#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'

const REPO_ROOT = path.resolve(import.meta.dirname, '../..')
const DEFAULT_BASELINE_PATH = path.join(import.meta.dirname, 'baseline/pnpm-origin-outputs.json')
const PNPM_OUTPUT_CONFIG = path.join(
  REPO_ROOT,
  '.limina/tsconfig/checkers/tsgo/outputs/projects/pnpm/tsconfig.output.json',
)

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.limina',
  '__fixtures__',
  'fixtures',
  'test',
])

const KNOWN_SOURCE_DIVERGENCES = [
  {
    file: 'pnpm/lib/shouldPersistLockfile.d.ts',
    sourceFile: 'pnpm/src/shouldPersistLockfile.ts',
    reason:
      'Parameter type relaxed to Partial<Pick<WantedPackageManager, "version" | "fromDevEngines">> for tsgo 7.0.0-dev compatibility.',
  },
  {
    file: 'pnpm/lib/shouldPersistLockfile.js.map',
    sourceFile: 'pnpm/src/shouldPersistLockfile.ts',
    reason:
      'Source map offset shift caused by Partial<Pick<...>> type annotation in pnpm/src/shouldPersistLockfile.ts.',
  },
]

function toPosix (p) {
  return p.split(path.sep).join('/')
}

function hashFile (filePath) {
  const buf = fs.readFileSync(filePath)
  return {
    bytes: buf.byteLength,
    sha256: createHash('sha256').update(buf).digest('hex'),
  }
}

function findLibDirs (root) {
  const results = []
  function walk (dir, depth) {
    if (depth > 4) return
    let entries
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || SKIP_DIRS.has(entry.name)) continue
      const full = path.join(dir, entry.name)
      if (entry.name === 'lib' && fs.existsSync(path.join(dir, 'tsconfig.json'))) {
        results.push(toPosix(path.relative(root, full)))
      } else {
        walk(full, depth + 1)
      }
    }
  }
  walk(root, 0)
  return results.sort()
}

function listFilesRecursive (dir, base = dir) {
  const files = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...listFilesRecursive(full, base))
    } else if (entry.isFile()) {
      files.push(toPosix(path.relative(base, full)))
    }
  }
  return files.sort()
}

function collectPnpmBuildClosure () {
  if (!fs.existsSync(PNPM_OUTPUT_CONFIG)) {
    throw new Error(
      `Missing generated Limina output config: ${PNPM_OUTPUT_CONFIG}. Run "pnpm check" or "pnpm build" first.`,
    )
  }
  const visited = new Set()
  const libDirs = new Set()

  function visit (cfgAbs) {
    const resolved = path.resolve(cfgAbs)
    if (visited.has(resolved) || !fs.existsSync(resolved)) return
    visited.add(resolved)
    const json = JSON.parse(fs.readFileSync(resolved, 'utf8'))
    const sourceCfg = json.liminaOptions?.sourceConfig
    if (sourceCfg) {
      const pkgDir = path.dirname(path.resolve(path.dirname(resolved), sourceCfg))
      libDirs.add(toPosix(path.relative(REPO_ROOT, path.join(pkgDir, 'lib'))))
    }
    for (const ref of json.references ?? []) {
      visit(path.resolve(path.dirname(resolved), ref.path))
    }
  }

  visit(PNPM_OUTPUT_CONFIG)
  return libDirs
}

function gitRev (dir) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

function gitDescribe (dir) {
  try {
    return execFileSync('git', ['describe', '--tags', '--always'], { cwd: dir, encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

function main () {
  const { values } = parseArgs({
    options: {
      origin: { type: 'string' },
      output: { type: 'string', default: DEFAULT_BASELINE_PATH },
      help: { type: 'boolean', short: 'h', default: false },
    },
  })

  if (values.help || !values.origin) {
    process.stdout.write(
      'Usage: node benchmarks/limina/collect-origin-baseline.mjs --origin <pnpm-origin-dir> [--output <path>]\n',
    )
    process.exit(values.help ? 0 : 1)
  }

  const originRoot = path.resolve(values.origin)
  const outputPath = path.resolve(values.output)
  const pnpmClosure = collectPnpmBuildClosure()
  const originLibDirs = findLibDirs(originRoot)

  if (originLibDirs.length === 0) {
    throw new Error(`No compiled lib/ directories found under ${originRoot}`)
  }

  const packages = {}
  const originFileMap = new Map()
  let totalFiles = 0
  let totalBytes = 0
  let pnpmFiles = 0
  let pnpmBytes = 0

  for (const libRel of originLibDirs) {
    const pkgDir = libRel.slice(0, -'/lib'.length)
    const scope = pnpmClosure.has(libRel) ? 'pnpm' : 'standalone'
    const absLib = path.join(originRoot, libRel)
    const relFiles = listFilesRecursive(absLib)
    const files = {}

    for (const relFile of relFiles) {
      const fullPath = path.join(absLib, relFile)
      const info = hashFile(fullPath)
      files[relFile] = info
      const repoRel = `${libRel}/${relFile}`
      originFileMap.set(repoRel, info)
      totalFiles++
      totalBytes += info.bytes
      if (scope === 'pnpm') {
        pnpmFiles++
        pnpmBytes += info.bytes
      }
    }

    packages[pkgDir] = {
      scope,
      libDir: libRel,
      fileCount: relFiles.length,
      files,
    }
  }

  const allowedSourceDivergences = {}
  for (const entry of KNOWN_SOURCE_DIVERGENCES) {
    const originInfo = originFileMap.get(entry.file)
    if (!originInfo) continue
    const localAbs = path.join(REPO_ROOT, entry.file)
    if (!fs.existsSync(localAbs)) continue
    const localInfo = hashFile(localAbs)
    if (localInfo.sha256 === originInfo.sha256) continue
    allowedSourceDivergences[entry.file] = {
      sourceFile: entry.sourceFile,
      reason: entry.reason,
      originBytes: originInfo.bytes,
      originSha256: originInfo.sha256,
      expectedBytes: localInfo.bytes,
      expectedSha256: localInfo.sha256,
    }
  }

  const tsgoPkg = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'node_modules/@typescript/native-preview/package.json'), 'utf8'),
  )

  const baseline = {
    schemaVersion: 1,
    description:
      'Cryptographic compiler output baseline collected from upstream pnpm-origin/pnpm lib/ outputs for verifying Limina build fidelity.',
    source: {
      originCommit: gitRev(originRoot),
      originRef: gitDescribe(originRoot),
      tsgoVersion: tsgoPkg.version,
      buildTarget: 'pnpm/tsconfig.json',
    },
    summary: {
      totalPackages: originLibDirs.length,
      totalFiles,
      totalBytes,
      pnpmScopePackages: [...Object.values(packages)].filter((p) => p.scope === 'pnpm').length,
      pnpmScopeFiles: pnpmFiles,
      pnpmScopeBytes: pnpmBytes,
      standalonePackages: [...Object.values(packages)].filter((p) => p.scope === 'standalone').length,
    },
    allowedSourceDivergences,
    packages,
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true })
  fs.writeFileSync(outputPath, `${JSON.stringify(baseline, null, 2)}\n`, 'utf8')

  process.stdout.write(
    `Collected baseline -> ${toPosix(path.relative(REPO_ROOT, outputPath))}\n` +
    `  origin: ${baseline.source.originRef} (${baseline.source.originCommit})\n` +
    `  tsgo:   ${baseline.source.tsgoVersion}\n` +
    `  pnpm scope: ${baseline.summary.pnpmScopePackages} packages, ${baseline.summary.pnpmScopeFiles} files\n` +
    `  total:      ${baseline.summary.totalPackages} packages, ${baseline.summary.totalFiles} files\n` +
    `  allowed source divergences: ${Object.keys(allowedSourceDivergences).length}\n`,
  )
}

main()
