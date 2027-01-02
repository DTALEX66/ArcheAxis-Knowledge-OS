// Executable provider-contract check for the SUP-044 mobile asset authority.
//
// Scope: SUP-044 authority acceptance, shared-brand/visual hash verification,
// fail-closed startup on missing/bad/unknown material, loopback serving rules
// and a portable single-file smoke test on isolated fixtures. This is NOT
// browser/visual, real offline single-file or real-device acceptance.
//
// Usage:
//   node mobile/check-authority.mjs [--out <result.json>] [--fixtures <dir>] [--keep-fixtures]
import assert from 'node:assert/strict'
import {spawn, spawnSync} from 'node:child_process'
import {createServer as createNetServer} from 'node:net'
import {request} from 'node:http'
import {createHash} from 'node:crypto'
import {copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync} from 'node:fs'
import {dirname, join, resolve, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {qaRoot} from './check-env.mjs'
import {checkBrandPaths,checkWordmarkPaths} from './check-navigation-brand.mjs'
import {AssetContractError, EXPECTED, INSTALL_ICONS, REQUIRED_VISUALS, DISTRIBUTED_VISUALS, VISUAL_SLOTS, buildRoutes, verifyAuthority, verifyManifest} from './authority.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const argv = process.argv.slice(2)
const argValue = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined }
const outFile = argValue('--out')
const fixturesArg = argValue('--fixtures')
const keepFixtures = argv.includes('--keep-fixtures')
const fixturesDir = fixturesArg ? resolve(process.cwd(), fixturesArg) : join(qaRoot, 'mobile-authority-' + process.pid)
const ephemeralFixtures = !fixturesArg && !keepFixtures

// Tiny valid WebP images used ONLY as isolated contract fixtures. They are not
// product mobile visuals and are never written into the repository assets.
const FIXTURE_WEBP = Object.freeze({
  lake: 'UklGRh4AAABXRUJQVlA4TBEAAAAvD8ADAAdQrmIUr/+BiOh/AAA=',
  sea: 'UklGRh4AAABXRUJQVlA4TBEAAAAvD8ADAAdQrmIUr/+BiOh/AAA=',
  night: 'UklGRh4AAABXRUJQVlA4TBEAAAAvD8ADAAdQiTIUpf+BiOh/AAA=',
  arch: 'UklGRh4AAABXRUJQVlA4TBEAAAAvD8ADAAdQy9LWrf+BiOh/AAA=',
  leaf: 'UklGRh4AAABXRUJQVlA4TBEAAAAvD8ADAAdQwRpVq/+BiOh/AAA=',
  city: 'UklGRh4AAABXRUJQVlA4TBEAAAAvD8ADAAdQt+IVtP+BiOh/AAA=',
  wave: 'UklGRh4AAABXRUJQVlA4TBEAAAAvD8ADAAdQy/LUt/+BiOh/AAA=',
})

const sha = data => createHash('sha256').update(data).digest('hex')
const cases = []
const note = (name, extra = '') => { cases.push({name, result: 'PASS', ...(extra ? {detail: extra} : {})}); console.log('PASS ' + name + (extra ? ' — ' + extra : '')) }

function expectContractError(fn, code, pattern) {
  let error
  try { fn() } catch (caught) { error = caught }
  assert.ok(error, `expected ${code}, but nothing was thrown`)
  assert.ok(error instanceof AssetContractError, `expected AssetContractError ${code}, got ${error?.name}: ${error?.message}`)
  assert.equal(error.code, code, `expected ${code}, got ${error.code}: ${error.message}`)
  if (pattern) assert.match(error.message, pattern)
  return error
}

function runServerFailure(serverFile, designRoot, expectedCode, pattern, args = []) {
  const result = spawnSync(process.execPath, [serverFile, ...args], {
    cwd: root, env: {...process.env, AAOS_DESIGN_ROOT: designRoot, PORT: '0'},
    encoding: 'utf8', timeout: 20000, windowsHide: true,
  })
  assert.ok(!result.error, `server spawn error: ${result.error?.message || result.error}`)
  assert.equal(result.signal, null)
  assert.equal(result.status, 1, `expected fail-closed exit 1, got ${result.status}; stdout=${result.stdout}`)
  assert.match(result.stderr || '', new RegExp('MOBILE ASSETS UNVERIFIED \\[' + expectedCode + '\\]'))
  if (pattern) assert.match(result.stderr, pattern)
  assert.doesNotMatch(result.stdout || '', /http:\/\/127\.0\.0\.1/)
  return result
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const probe = createNetServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const {port} = probe.address()
      probe.close(() => resolvePort(port))
    })
  })
}

function get(port, path, {method = 'GET', host} = {}) {
  return new Promise((resolveResult, reject) => {
    const req = request({host: '127.0.0.1', port, path, method, headers: host ? {Host: host} : {}}, res => {
      const chunks = []
      res.on('data', chunk => chunks.push(chunk))
      res.on('end', () => resolveResult({status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks)}))
    })
    req.on('error', reject)
    req.end()
  })
}

async function withFixtureServer(fixture, fn) {
  const port = await freePort()
  const child = spawn(process.execPath, [join(fixture.mobile, 'server.mjs')], {
    cwd: root, env: {...process.env, AAOS_DESIGN_ROOT: fixture.dir, PORT: String(port)},
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  })
  let stdout = '', stderr = ''
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8')
  child.stdout.on('data', chunk => { stdout += chunk })
  child.stderr.on('data', chunk => { stderr += chunk })
  const exited = new Promise(done => child.once('exit', (code, signal) => done({code, signal})))
  try {
    const started = Date.now()
    while (!stdout.includes('http://127.0.0.1:' + port + '/')) {
      if (child.exitCode !== null) throw new Error(`fixture server exited early: ${JSON.stringify(await exited)} stderr=${stderr}`)
      if (Date.now() - started > 15000) throw new Error('fixture server did not report its loopback URL: ' + stderr)
      await new Promise(done => setTimeout(done, 25))
    }
    if (stderr) throw new Error('fixture server wrote to stderr on startup: ' + stderr)
    return await fn(port)
  } finally {
    if (child.exitCode === null) {
      child.kill()
      await Promise.race([exited, new Promise(done => setTimeout(done, 5000))])
    }
  }
}

function copyFixtureFile(fixtureDir, rel) {
  const source = join(root, rel)
  const target = join(fixtureDir, rel)
  mkdirSync(dirname(target), {recursive: true})
  copyFileSync(source, target)
}

function makeFixture(name) {
  const dir = join(fixturesDir, name)
  for (const rel of [EXPECTED.registry, EXPECTED.sourceIndex, EXPECTED.activeExecution, EXPECTED.uiContract, EXPECTED.brand, EXPECTED.brandRender.path, EXPECTED.visualInput]) {
    copyFixtureFile(dir, rel)
  }
  const mobile = join(dir, 'mobile')
  mkdirSync(join(mobile, 'assets'), {recursive: true})
  mkdirSync(join(mobile, 'node_modules', 'pdfjs-dist', 'legacy', 'build'), {recursive: true})
  // Same server/contract code and unchanged mobile application source; only the
  // PDF.js payloads are tiny stubs so this contract check needs no npm install.
  for (const file of ['server.mjs', 'authority.mjs', 'portable.mjs', 'index.html', 'app.css', 'app.webmanifest', 'app.js', 'exchange.js', 'sw.js', 'NOTICE.txt']) {
    copyFileSync(join(root, 'mobile', file), join(mobile, file))
  }
  for(const icon of INSTALL_ICONS)copyFixtureFile(dir,'mobile/'+icon.file)
  writeFileSync(join(mobile, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.mjs'), '// contract fixture stub, not PDF.js\nexport const fixture = true\n')
  writeFileSync(join(mobile, 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.mjs'), '// contract fixture stub, not the PDF.js worker\n')
  writeFileSync(join(mobile, 'node_modules', 'pdfjs-dist', 'LICENSE'), 'contract fixture stub license, not PDF.js\n')

  const brand = readFileSync(join(root, EXPECTED.brand))
  const visuals = []
  for (const key of REQUIRED_VISUALS) {
    const data = Buffer.from(FIXTURE_WEBP[key], 'base64')
    const rel = EXPECTED.visualPrefix + key + '.webp'
    const target = join(dir, rel)
    mkdirSync(dirname(target), {recursive: true})
    writeFileSync(target, data)
    visuals.push({key, url: VISUAL_SLOTS[key].url, path: rel, bytes: data.length, sha256: sha(data), media_type: EXPECTED.visualMediaType})
  }
  writeJson(join(dir, EXPECTED.manifest), {
    schema: EXPECTED.manifestSchema,
    contract: EXPECTED.contract,
    owner: 'DOT/MUSE (contract fixture only, not product visuals)',
    authority: {registry: EXPECTED.registry, decision: EXPECTED.decision, supersession: EXPECTED.supersession, version: EXPECTED.version},
    brand: {url: EXPECTED.brandUrl, path: EXPECTED.brand, bytes: brand.length, sha256: sha(brand), media_type: EXPECTED.brandMediaType, render: EXPECTED.brandRender},
    visuals,
  })
  return {dir, mobile, visuals}
}

function writeJson(file, value) {
  mkdirSync(dirname(file), {recursive: true})
  writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
}

function readFixtureJson(fixtureDir, rel) {
  return JSON.parse(readFileSync(join(fixtureDir, rel), 'utf8'))
}

function writeFixtureJson(fixtureDir, rel, value) {
  writeJson(join(fixtureDir, rel), value)
}

// Static guard for active artwork, retired automatic wallpaper exclusion,
// and the exact retained historical cache/route set.
function checkUnchangedAppMapping() {
  const css = readFileSync(join(root, 'mobile', 'app.css'), 'utf8')
  const js = readFileSync(join(root, 'mobile', 'app.js'), 'utf8')
  const sw = readFileSync(join(root, 'mobile', 'sw.js'), 'utf8')
  // The owner retired the old automatic wallpaper. Keep the original seven
  // assets in the manifest, route table and cache gate below, while denying
  // any active default/fallback reference to the three historical images.
  const runtimeJs=js.slice(js.indexOf('// END GENERATED DESKTOP APPEARANCE'))
  assert.ok(runtimeJs.startsWith('// END GENERATED DESKTOP APPEARANCE'))
  assert.match(css,/html\[data-mobile-wallpaper-ready=false\] #appearance-wall\{background:var\(--bg\)\}/,'mobile neutral loading fallback required')
  assert.doesNotMatch(css,/url\(\/(?:lake|sea|night)\.webp\)/,'retired automatic mobile wallpaper CSS must not return')
  assert.doesNotMatch(runtimeJs,/(?:lake|sea|night)\.webp|usesApprovedSideglass/,'retired automatic mobile wallpaper runtime must not return')
  assert.match(runtimeJs,/const src=f\.kind==='image'&&f\.image\?f\.image:undefined/,'explicit local image remains the only media source')
  const artBlock = js.match(/const art=i=>\(\{([^}]+)\}\[i\.kind\]\)/)
  assert.ok(artBlock, 'app.js art(kind) mapping not found; recheck VISUAL_SLOTS before changing the contract')
  const pairs = [...artBlock[1].matchAll(/(\w+):'(\w+)'/g)]
  assert.deepEqual(pairs.map(match => match[1]), ['pdf', 'srt', 'note', 'link'])
  assert.deepEqual(pairs.map(match => match[2]).sort(), ['arch', 'city', 'leaf', 'wave'])
  assert.ok(js.includes("asset(art(i)+'.webp')"), 'app.js row/card image lookup changed')
  const referenced = new Set([...css.matchAll(/url\(\/([a-z0-9-]+\.webp)\)/g)].map(match => '/' + match[1]))
  for (const name of pairs.map(match => match[2])) referenced.add('/' + name + '.webp')
  referenced.add('/brand-icon.png')
  const mark=js.match(/<svg class="aaos-brand-mark"[^>]*>([\s\S]*?)<\/svg>/)
  assert.ok(mark,'mobile navigation must use the original vector symbol')
  checkBrandPaths([...mark[1].matchAll(/<path d="([^"]+)"\/>/g)].map(m=>m[1]))
  const title=js.match(/<svg class="brand-title"[^>]*>([\s\S]*?)<\/svg>/)
  assert.ok(title,'mobile navigation must include both original language outlines')
  checkWordmarkPaths([...title[1].matchAll(/<path d="([^"]+)"\/>/g)].map(m=>m[1]))
  assert.doesNotMatch(js,/asset\(['"]brand-glass\.png['"]\)/,'no glass lockup in the navigation bar')
  assert.deepEqual([...referenced].sort(), ['/arch.webp', '/brand-icon.png', '/city.webp', '/leaf.webp', '/wave.webp'].sort(),
    'mobile active business art must stay on four declared visual slots and the install icon')
  assert.match(sw, /const version='aaos-mobile-v1'/, 'sw.js must keep the placeholder version replaced by the route build digest')
  const cacheBlock = sw.match(/const cacheFiles=(\[[^\]]+\])/)
  assert.ok(cacheBlock, 'sw.js cacheFiles not found')
  const cacheFiles = JSON.parse(cacheBlock[1].replaceAll("'", '"'))
  const expectedCache = ['/', '/app.css', '/app.js', '/exchange.js', '/app.webmanifest', '/brand-icon.png', ...INSTALL_ICONS.map(icon=>icon.url), '/brand-glass.png', ...DISTRIBUTED_VISUALS.map(key => VISUAL_SLOTS[key].url), '/pdf.mjs', '/pdf.worker.mjs', '/NOTICE.txt']
  assert.deepEqual([...cacheFiles].sort(), [...expectedCache].sort(), 'sw.js cache list must equal the fixed served app asset set')
}

async function main() {
  console.log('scope: SUP-044 mobile authority/asset contract only; no browser, visual or device acceptance')
  console.log('node ' + process.version + ' · design root ' + resolve(root))

  // 1. Current repository: SUP-044 authority must be accepted now.
  const authority = verifyAuthority(root)
  assert.equal(authority.decision, EXPECTED.decision)
  assert.equal(authority.supersession, EXPECTED.supersession)
  assert.equal(authority.version, EXPECTED.version)
  assert.equal(authority.brand.sha256, EXPECTED.brandSha256)
  assert.equal(authority.visual_input.sha256, EXPECTED.visualInputSha256)
  note('current SUP-044 authority accepted (decision/supersession/visual_input+brand hashes)', authority.decision + ' · ' + authority.version)

  checkUnchangedAppMapping()
  note('neutral mobile default and unchanged active business art verified; all seven historical visual cache slots retained')

  // 2. Current manifest: brand must verify; missing DOT/MUSE visuals fail closed.
  const manifest = verifyManifest(root, authority)
  assert.equal(manifest.brand.sha256, EXPECTED.brandSha256)
  const missing = manifest.missing
  let currentState
  let realServerPending = null
  if (missing.length) {
    currentState = 'PENDING_DOT_MUSE'
    const error = expectContractError(() => buildRoutes({designRoot: root, mobileDir: join(root, 'mobile')}), 'MOBILE_VISUALS_PENDING', /DOT\/MUSE/)
    for (const key of missing) assert.ok(error.message.includes(key), `pending error must list ${key}`)
    realServerPending = runServerFailure(join(root, 'mobile', 'server.mjs'), root, 'MOBILE_VISUALS_PENDING', /DOT\/MUSE/)
    const portable = runServerFailure(join(root, 'mobile', 'server.mjs'), root, 'MOBILE_VISUALS_PENDING', /DOT\/MUSE/, ['--portable'])
    assert.equal(portable.stdout.trim(), '', 'portable stdout must stay empty when fail-closed')
    // The DOT/MUSE helper must report the same pending truth and never rewrite the manifest.
    const helperBefore = readFileSync(join(root, EXPECTED.manifest))
    const helperPending = spawnSync(process.execPath, [join(root, 'mobile', 'build-assets-manifest.mjs'), '--check'], {cwd: root, encoding: 'utf8', timeout: 20000, windowsHide: true})
    assert.ok(!helperPending.error, 'helper spawn error: ' + (helperPending.error?.message || helperPending.error))
    assert.equal(helperPending.status, 1)
    assert.match(helperPending.stdout || '', /SUMMARY .*"state":"PENDING_DOT_MUSE"/)
    assert.match(helperPending.stdout || '', /"missing":\["mobile\/assets\/lake\.webp"/)
    assert.deepEqual(readFileSync(join(root, EXPECTED.manifest)), helperBefore, 'helper --check must not modify the manifest')
    note(`current manifest brand verified; ${missing.length}/${REQUIRED_VISUALS.length} DOT/MUSE mobile visuals pending (${missing.join(', ')})`,
      'server.mjs and --portable exit 1: MOBILE_VISUALS_PENDING; DOT helper --check also PENDING; not a visual pass')
  } else {
    currentState = 'DOT_MUSE_VISUALS_PRESENT'
    const built = buildRoutes({designRoot: root, mobileDir: join(root, 'mobile')})
    assert.ok(built.routes.has('/brand-icon.png'))
    assert.ok(built.routes.has('/brand-glass.png'))
    for (const key of DISTRIBUTED_VISUALS) assert.ok(built.routes.has(VISUAL_SLOTS[key].url), `route missing for ${key}`)
    for (const key of REQUIRED_VISUALS.filter(k=>!DISTRIBUTED_VISUALS.includes(k))) assert.ok(!built.routes.has(VISUAL_SLOTS[key].url), `retired visual must not be distributed: ${key}`)
    note('current manifest supplies all seven hash-verified DOT/MUSE visuals')
    for (const file of ['pdf.mjs', 'pdf.worker.mjs']) {
      const actual = built.routes.get('/' + file)[1]
      assert.deepEqual(actual, readFileSync(join(root, 'mobile', 'node_modules', 'pdfjs-dist', 'legacy', 'build', file)))
      assert.notDeepEqual(actual, readFileSync(join(root, 'mobile', 'node_modules', 'pdfjs-dist', 'build', file)), 'must use the upstream compatibility pair')
    }
    note('fixed PDF routes serve the locked upstream compatibility pair; current bytes verified')
  }

  // 3. Positive isolated fixture: same server code serves only verified routes.
  const complete = makeFixture('complete')
  assert.equal(existsSync(join(complete.dir, '.project-local', 'archives')), false, 'fixture must not contain any r6 archive')
  const fixtureAuthority = verifyAuthority(complete.dir)
  assert.equal(fixtureAuthority.supersession, 'SUP-044')
  const fixtureManifest = verifyManifest(complete.dir, fixtureAuthority)
  assert.deepEqual(fixtureManifest.missing, [])
  const built = buildRoutes({designRoot: complete.dir, mobileDir: complete.mobile})
  assert.match(built.build, /^aaos-mobile-[0-9a-f]{16}$/)
  assert.deepEqual([...built.routes.keys()].sort(), ['/', '/NOTICE.txt', '/app.css', '/app.js', '/app.webmanifest', '/arch.webp', '/brand-glass.png', '/brand-icon-192.png', '/brand-icon-512.png', '/brand-icon.png', '/city.webp', '/exchange.js', '/leaf.webp', '/pdf.mjs', '/pdf.worker.mjs', '/sw.js', '/wave.webp'])
  note('complete fixture accepted; route table contains only brand + 4 distributed visuals + fixed mobile files', 'routes=' + built.routes.size + ' build=' + built.build)

  await withFixtureServer(complete, async port => {
    const home = await get(port, '/')
    assert.equal(home.status, 200, 'GET / should succeed for a complete verified manifest')
    assert.equal(home.headers['content-type'], 'text/html; charset=utf-8')
    assert.equal(home.headers['x-content-type-options'], 'nosniff')
    assert.equal(home.headers['cache-control'], 'no-cache')
    assert.equal(home.headers['referrer-policy'], 'no-referrer')
    assert.match(home.headers['content-security-policy'], /default-src 'self'/)
    assert.match(home.headers['content-security-policy'], /img-src 'self' blob: data:/)
    assert.match(home.headers['content-security-policy'], /object-src 'none'/)
    assert.match(home.headers['content-security-policy'], /frame-ancestors 'none'/)
    assert.match(home.headers['content-security-policy'], /worker-src 'self'/)
    assert.deepEqual(home.body, readFileSync(join(complete.mobile, 'index.html')))

    const glass = await get(port, '/brand-glass.png')
    assert.equal(glass.status, 200)
    assert.equal(glass.headers['content-type'], 'image/png')
    assert.equal(sha(glass.body), EXPECTED.brandRender.sha256)
    assert.deepEqual([glass.body.readUInt32BE(16), glass.body.readUInt32BE(20), glass.body[25]], [1772, 557, 6])
    const brand = await get(port, '/brand-icon.png')
    assert.equal(brand.status, 200)
    assert.equal(brand.headers['content-type'], 'image/png')
    assert.equal(sha(brand.body), EXPECTED.brandSha256, 'served brand must be the authority-pinned icon.png bytes')
    const webmanifest=JSON.parse((await get(port,'/app.webmanifest')).body)
    for(const icon of INSTALL_ICONS){
      const image=await get(port,icon.url)
      assert.equal(image.status,200)
      assert.equal(image.headers['content-type'],'image/png')
      assert.equal(sha(image.body),icon.sha256)
      assert.deepEqual([image.body.readUInt32BE(16),image.body.readUInt32BE(20)],[icon.size,icon.size])
      assert.ok(webmanifest.icons.some(i=>i.src===icon.url&&i.sizes===icon.size+'x'+icon.size))
      assert.equal((await get(port,icon.url+'?unknown=1')).status,404)
    }

    for (const visual of complete.visuals) {
      const response = await get(port, visual.url)
      if(!DISTRIBUTED_VISUALS.includes(visual.key)){assert.equal(response.status,404,'retired visual must not be served');continue}
      assert.equal(response.status, 200, 'visual route should serve ' + visual.url)
      assert.equal(response.headers['content-type'], 'image/webp')
      assert.equal(response.body.length, visual.bytes)
      assert.equal(sha(response.body), visual.sha256, 'served bytes must match the manifest hash for ' + visual.key)
    }
    for (const path of ['/app.css', '/app.js', '/exchange.js', '/app.webmanifest', '/pdf.mjs', '/pdf.worker.mjs', '/NOTICE.txt']) {
      assert.equal((await get(port, path)).status, 200, 'fixed app asset should serve: ' + path)
    }
    const notice = await get(port, '/NOTICE.txt')
    assert.equal(notice.headers['content-type'], 'text/plain; charset=utf-8')
    assert.deepEqual(notice.body, readFileSync(join(complete.mobile, 'NOTICE.txt')))
    const sw = await get(port, '/sw.js')
    assert.equal(sw.status, 200)
    assert.equal(sw.headers['content-type'], 'text/javascript')
    assert.match(sw.body.toString(), /aaos-mobile-[0-9a-f]{16}/, 'service worker version must carry the route build digest')
    assert.ok(!sw.body.toString().includes("aaos-mobile-v1'"), 'placeholder service worker version must be replaced')

    // Strict serving: unknown, traversal-shaped, query string, bad Host and non-GET are rejected.
    assert.equal((await get(port, '/secret.txt')).status, 404)
    assert.equal((await get(port, '/../docs/current/AAOS-UI-AUTHORITY.json')).status, 404)
    assert.equal((await get(port, '/sea.webp?cache=1')).status, 404)
    assert.equal((await get(port, '/', {host: 'evil.example'})).status, 404)
    assert.equal((await get(port, '/', {method: 'POST'})).status, 404)
    assert.equal((await get(port, '/', {host: 'localhost:' + port})).status, 200, 'localhost Host on the fixed loopback port remains allowed')
  })
  note('fixture server serves verified brand + 4 distributed visuals + app files with CSP/Host/GET/unknown-route rejection')

  // Portable single-file smoke on the isolated fixture (not check-portable acceptance).
  const portable = spawnSync(process.execPath, [join(complete.mobile, 'server.mjs'), '--portable'], {
    cwd: root, env: {...process.env, AAOS_DESIGN_ROOT: complete.dir}, encoding: 'utf8', timeout: 30000, windowsHide: true,
  })
  assert.ok(!portable.error, 'portable spawn error: ' + (portable.error?.message || portable.error))
  assert.equal(portable.status, 0, 'portable should exit 0 for a complete verified manifest: ' + portable.stderr)
  const portableFile = portable.stdout.trim()
  assert.ok(portableFile && existsSync(portableFile), 'portable output file missing: ' + JSON.stringify(portable.stdout))
  assert.ok(portableFile.startsWith(join(complete.dir, '.project-local', 'task-runtime', 'mobile', 'portable') + sep), 'portable output must stay inside the fixture run dir')
  const portableHtml = readFileSync(portableFile, 'utf8')
  assert.ok(portableHtml.includes('globalThis.AAOS_BUNDLE='), 'portable must inline the verified bundle')
  assert.ok(portableHtml.includes('data:text/plain; charset=utf-8;base64,' + readFileSync(join(complete.mobile,'NOTICE.txt')).toString('base64')), 'portable must inline the exact same notice')
  const embedded=JSON.parse(portableHtml.match(/globalThis\.AAOS_BUNDLE=(\{[^\n]+\});/)[1])
  for (const key of DISTRIBUTED_VISUALS) assert.equal(embedded[key+'.webp'],'data:image/webp;base64,'+FIXTURE_WEBP[key])
  for (const key of REQUIRED_VISUALS.filter(k=>!DISTRIBUTED_VISUALS.includes(k))) assert.ok(!Object.hasOwn(embedded,key+'.webp'),'portable must not embed historical '+key)
  assert.ok(portableHtml.includes('data:image/png;base64,' + readFileSync(join(root, EXPECTED.brand)).toString('base64')), 'portable must inline the verified brand')
  for(const icon of INSTALL_ICONS)assert.ok(!Object.hasOwn(embedded,icon.file),'portable must not embed unused launcher size')
  assert.ok(portableHtml.includes('data:image/png;base64,' + readFileSync(join(root, EXPECTED.brandRender.path)).toString('base64')))
  note('portable --portable smoke on fixture inlines verified brand + visuals (fixture bytes only; not real offline acceptance)')

  // 4. Negative: old SUP-042/r6 authority is rejected (archive copy substituted as registry).
  const oldR6 = makeFixture('old-r6-authority')
  const realRegistry = readFixtureJson(root, EXPECTED.registry)
  const oldAuthorityPath = realRegistry.previous_authority?.path
  assert.ok(oldAuthorityPath && existsSync(join(root, oldAuthorityPath)), 'the retired SUP-042 authority archive must remain recoverable')
  const archived = readFileSync(join(root, oldAuthorityPath))
  writeFileSync(join(oldR6.dir, EXPECTED.registry), archived)
  expectContractError(() => verifyAuthority(oldR6.dir), 'AUTHORITY_NOT_SUP_044', /SUP-042|tide-liquid-r6/)
  runServerFailure(join(oldR6.mobile, 'server.mjs'), oldR6.dir, 'AUTHORITY_NOT_SUP_044', /SUP-042|tide-liquid-r6/)
  note('old SUP-042/r6 authority rejected at verifyAuthority and server startup')

  // 5. Negative: unknown/other authority is rejected.
  const unknown = makeFixture('unknown-authority')
  const registry = readFixtureJson(unknown.dir, EXPECTED.registry)
  writeFixtureJson(unknown.dir, EXPECTED.registry, {...registry, decision: 'OWNER-UNKNOWN-20261226', supersession: 'SUP-045', version: '20261226-unknown'})
  expectContractError(() => verifyAuthority(unknown.dir), 'AUTHORITY_NOT_SUP_044')
  runServerFailure(join(unknown.mobile, 'server.mjs'), unknown.dir, 'AUTHORITY_NOT_SUP_044')
  note('unknown/future authority rejected at verifyAuthority and server startup')

  // 6. Negative: routing no longer selects SUP-044 (active execution or UI contract drift).
  const routing = makeFixture('routing-drift')
  const control = readFixtureJson(routing.dir, EXPECTED.activeExecution)
  const overlay = control.owner_scope_current.latest_execution_overlay.split('.').at(-1)
  control.execution_control[overlay].supersession = 'SUP-042'
  writeFixtureJson(routing.dir, EXPECTED.activeExecution, control)
  expectContractError(() => verifyAuthority(routing.dir), 'AUTHORITY_ROUTING_MISMATCH', /SUP-042/)
  runServerFailure(join(routing.mobile, 'server.mjs'), routing.dir, 'AUTHORITY_ROUTING_MISMATCH', /SUP-042/)
  note('active execution no longer selecting SUP-044 is rejected')

  // 7. Negative: shared visual-input / brand file tampering is rejected by hash.
  const badInput = makeFixture('bad-visual-input')
  const inputPath = join(badInput.dir, EXPECTED.visualInput)
  const inputBytes = readFileSync(inputPath)
  inputBytes[inputBytes.length - 1] ^= 0x01
  writeFileSync(inputPath, inputBytes)
  expectContractError(() => verifyAuthority(badInput.dir), 'VISUAL_INPUT_MISMATCH')
  runServerFailure(join(badInput.mobile, 'server.mjs'), badInput.dir, 'VISUAL_INPUT_MISMATCH', /Approved visual input/)

  const badBrand = makeFixture('bad-brand')
  const badGlass = makeFixture('changed-brand-glass')
  writeFileSync(join(badGlass.dir, EXPECTED.brandRender.path), 'not a verified brand')
  expectContractError(() => verifyManifest(badGlass.dir, verifyAuthority(badGlass.dir)), 'MANIFEST_BRAND_MISMATCH')
  const brandPath = join(badBrand.dir, EXPECTED.brand)
  const brandBytes = readFileSync(brandPath)
  brandBytes[brandBytes.length - 1] ^= 0x01
  writeFileSync(brandPath, brandBytes)
  expectContractError(() => verifyAuthority(badBrand.dir), 'BRAND_MISMATCH', /brand mark/)
  runServerFailure(join(badBrand.mobile, 'server.mjs'), badBrand.dir, 'BRAND_MISMATCH', /brand mark/)

  const badManifestBrand = makeFixture('bad-manifest-brand')
  const manifestBrand = readFixtureJson(badManifestBrand.dir, EXPECTED.manifest)
  manifestBrand.brand.sha256 = '0'.repeat(64)
  writeFixtureJson(badManifestBrand.dir, EXPECTED.manifest, manifestBrand)
  expectContractError(() => verifyManifest(badManifestBrand.dir, verifyAuthority(badManifestBrand.dir)), 'MANIFEST_BRAND_MISMATCH')
  runServerFailure(join(badManifestBrand.mobile, 'server.mjs'), badManifestBrand.dir, 'MANIFEST_BRAND_MISMATCH')
  note('tampered visual input / brand file / manifest brand hash rejected')

  // 8. Negative: missing visual asset (declared but absent) and bad visual hash.
  const missingAsset = makeFixture('missing-asset')
  const missingManifest = readFixtureJson(missingAsset.dir, EXPECTED.manifest)
  const victim = missingManifest.visuals.find(visual => visual.key === 'wave')
  unlinkSync(join(missingAsset.dir, victim.path))
  expectContractError(() => buildRoutes({designRoot: missingAsset.dir, mobileDir: missingAsset.mobile}), 'MANIFEST_VISUAL_MISSING', /wave/)
  runServerFailure(join(missingAsset.mobile, 'server.mjs'), missingAsset.dir, 'MANIFEST_VISUAL_MISSING', /wave/)
  note('missing required visual asset file rejected at buildRoutes and server startup')

  const badHash = makeFixture('bad-visual-hash')
  const badHashPath = join(badHash.dir, EXPECTED.visualPrefix + 'sea.webp')
  const badBytes = readFileSync(badHashPath)
  badBytes[badBytes.length - 1] ^= 0x01
  writeFileSync(badHashPath, badBytes)
  expectContractError(() => buildRoutes({designRoot: badHash.dir, mobileDir: badHash.mobile}), 'MANIFEST_VISUAL_HASH_MISMATCH', /sea\.webp/)
  runServerFailure(join(badHash.mobile, 'server.mjs'), badHash.dir, 'MANIFEST_VISUAL_HASH_MISMATCH', /sea\.webp/)
  note('visual whose bytes no longer match the manifest SHA-256 is rejected')

  const badSize = makeFixture('bad-visual-size')
  const seaPath = join(badSize.dir, EXPECTED.visualPrefix + 'sea.webp')
  writeFileSync(seaPath, Buffer.concat([readFileSync(seaPath), Buffer.from('x')]))
  expectContractError(() => buildRoutes({designRoot: badSize.dir, mobileDir: badSize.mobile}), 'MANIFEST_VISUAL_SIZE_MISMATCH', /sea\.webp/)
  note('visual whose byte count no longer matches the manifest is rejected')

  const badFormat = makeFixture('bad-visual-format')
  const formatPath = join(badFormat.dir, EXPECTED.visualPrefix + 'leaf.webp')
  const formatBytes = Buffer.from('this is not a WebP image')
  writeFileSync(formatPath, formatBytes)
  const formatManifest = readFixtureJson(badFormat.dir, EXPECTED.manifest)
  Object.assign(formatManifest.visuals.find(visual => visual.key === 'leaf'), {bytes: formatBytes.length, sha256: sha(formatBytes)})
  writeFixtureJson(badFormat.dir, EXPECTED.manifest, formatManifest)
  expectContractError(() => buildRoutes({designRoot: badFormat.dir, mobileDir: badFormat.mobile}), 'MANIFEST_VISUAL_FORMAT_INVALID', /leaf/)
  note('non-WebP bytes declared as a mobile visual are rejected')

  // 9. Negative: partial manifest -> explicit pending; manifest authority pin;
  // unknown slot; disallowed / old-r6 paths.
  const partial = makeFixture('partial-manifest')
  const partialManifest = readFixtureJson(partial.dir, EXPECTED.manifest)
  partialManifest.visuals = partialManifest.visuals.filter(visual => visual.key !== 'wave')
  writeFixtureJson(partial.dir, EXPECTED.manifest, partialManifest)
  unlinkSync(join(partial.dir, EXPECTED.visualPrefix + 'wave.webp'))
  const pendingError = expectContractError(() => buildRoutes({designRoot: partial.dir, mobileDir: partial.mobile}), 'MOBILE_VISUALS_PENDING', /wave/)
  assert.ok(!pendingError.message.includes('sea'), 'present slots must not be reported as pending')
  runServerFailure(join(partial.mobile, 'server.mjs'), partial.dir, 'MOBILE_VISUALS_PENDING', /wave/)
  note('partial manifest (5/6 slots) fails closed as MOBILE_VISUALS_PENDING listing only the missing slot')

  const wrongPin = makeFixture('manifest-authority-pin')
  const pinned = readFixtureJson(wrongPin.dir, EXPECTED.manifest)
  pinned.authority = {...pinned.authority, supersession: 'SUP-042', version: '20261221-tide-liquid-r6'}
  writeFixtureJson(wrongPin.dir, EXPECTED.manifest, pinned)
  expectContractError(() => buildRoutes({designRoot: wrongPin.dir, mobileDir: wrongPin.mobile}), 'MANIFEST_AUTHORITY_MISMATCH', /SUP-042/)
  runServerFailure(join(wrongPin.mobile, 'server.mjs'), wrongPin.dir, 'MANIFEST_AUTHORITY_MISMATCH')
  note('manifest pinned to an older authority is rejected')

  const unknownSlot = makeFixture('unknown-slot')
  const unknownManifest = readFixtureJson(unknownSlot.dir, EXPECTED.manifest)
  unknownManifest.visuals.push({...unknownManifest.visuals[0], key: 'extra', url: '/extra.webp', path: EXPECTED.visualPrefix + 'extra.webp'})
  writeFixtureJson(unknownSlot.dir, EXPECTED.manifest, unknownManifest)
  expectContractError(() => buildRoutes({designRoot: unknownSlot.dir, mobileDir: unknownSlot.mobile}), 'MANIFEST_VISUAL_INVALID', /unknown key/)
  runServerFailure(join(unknownSlot.mobile, 'server.mjs'), unknownSlot.dir, 'MANIFEST_VISUAL_INVALID', /unknown key/)
  note('unknown manifest visual key is rejected (not ignored)')

  const oldR6Path = makeFixture('old-r6-asset-path')
  const oldR6Manifest = readFixtureJson(oldR6Path.dir, EXPECTED.manifest)
  const oldR6Tide = readFileSync(join(root, 'frontend/src/assets/tide/sea.webp'))
  Object.assign(oldR6Manifest.visuals.find(visual => visual.key === 'sea'), {path: 'frontend/src/assets/tide/sea.webp', bytes: oldR6Tide.length, sha256: sha(oldR6Tide)})
  writeFixtureJson(oldR6Path.dir, EXPECTED.manifest, oldR6Manifest)
  expectContractError(() => buildRoutes({designRoot: oldR6Path.dir, mobileDir: oldR6Path.mobile}), 'MANIFEST_VISUAL_PATH_INVALID', /mobile\/assets\//)
  note('old r6/tide asset path outside mobile/assets is rejected even with a valid byte hash')

  const traversal = makeFixture('path-traversal')
  const traversalManifest = readFixtureJson(traversal.dir, EXPECTED.manifest)
  traversalManifest.visuals.find(visual => visual.key === 'sea').path = 'mobile/assets/../assets/sea.webp'
  writeFixtureJson(traversal.dir, EXPECTED.manifest, traversalManifest)
  expectContractError(() => buildRoutes({designRoot: traversal.dir, mobileDir: traversal.mobile}), 'MANIFEST_VISUAL_PATH_INVALID', /parent segment|not normalized|safe repo-relative/)
  note('parent-segment path traversal in a visual path is rejected')

  const missingManifestFixture = makeFixture('missing-manifest')
  unlinkSync(join(missingManifestFixture.dir, EXPECTED.manifest))
  expectContractError(() => buildRoutes({designRoot: missingManifestFixture.dir, mobileDir: missingManifestFixture.mobile}), 'MANIFEST_UNREADABLE', /file missing/)
  runServerFailure(join(missingManifestFixture.mobile, 'server.mjs'), missingManifestFixture.dir, 'MANIFEST_UNREADABLE', /file missing/)
  note('missing asset manifest fails closed')

  // 10. Retired SUP-042/r6 bytes are rejected even when moved under mobile/assets/.
  const retiredBytes = makeFixture('retired-r6-bytes')
  const tideSea = readFileSync(join(root, 'frontend/src/assets/tide/sea.webp'))
  writeFileSync(join(retiredBytes.dir, EXPECTED.visualPrefix + 'sea.webp'), tideSea)
  const retiredManifest = readFixtureJson(retiredBytes.dir, EXPECTED.manifest)
  Object.assign(retiredManifest.visuals.find(visual => visual.key === 'sea'), {bytes: tideSea.length, sha256: sha(tideSea)})
  writeFixtureJson(retiredBytes.dir, EXPECTED.manifest, retiredManifest)
  expectContractError(() => buildRoutes({designRoot: retiredBytes.dir, mobileDir: retiredBytes.mobile}), 'MANIFEST_VISUAL_RETIRED', /retired SUP-042\/r6 sea/)
  runServerFailure(join(retiredBytes.mobile, 'server.mjs'), retiredBytes.dir, 'MANIFEST_VISUAL_RETIRED', /retired SUP-042\/r6 sea/)
  note('retired SUP-042/r6/tide bytes rejected even when copied into mobile/assets/ with matching hash')

  // 11. DOT/MUSE manifest helper: hashes the seven existing files only; never draws/selects artwork.
  const helperSource = join(root, 'mobile', 'build-assets-manifest.mjs')
  const runHelper = args => spawnSync(process.execPath, [helperSource, ...args], {cwd: root, encoding: 'utf8', timeout: 20000, windowsHide: true})
  const helperReady = makeFixture('helper-ready')
  const helperOriginal = readFixtureJson(helperReady.dir, EXPECTED.manifest)
  const helperReset = {...helperOriginal, visuals: []}
  writeFixtureJson(helperReady.dir, EXPECTED.manifest, helperReset)
  const helperStale = runHelper(['--check', '--design-root', helperReady.dir])
  assert.ok(!helperStale.error, 'helper spawn error: ' + (helperStale.error?.message || helperStale.error))
  assert.equal(helperStale.status, 1)
  assert.match(helperStale.stderr || '', /MANIFEST_STALE/)
  assert.match(helperStale.stdout || '', /SUMMARY .*"state":"MANIFEST_STALE"/)
  assert.deepEqual(readFixtureJson(helperReady.dir, EXPECTED.manifest), helperReset, 'helper --check must not write')
  const helperWrite = runHelper(['--design-root', helperReady.dir])
  assert.ok(!helperWrite.error, 'helper spawn error: ' + (helperWrite.error?.message || helperWrite.error))
  assert.equal(helperWrite.status, 0, 'helper write failed: ' + helperWrite.stderr)
  assert.equal(helperWrite.stderr.trim(), '', 'helper write should not warn on a clean fixture: ' + helperWrite.stderr)
  assert.match(helperWrite.stdout || '', /SUMMARY .*"state":"READY","written":true,"manifest_matches":true,"visuals":7/)
  const helperWritten = readFixtureJson(helperReady.dir, EXPECTED.manifest)
  assert.ok(isDeepStrictEqual(helperWritten, helperOriginal), 'helper must reproduce the same schema/pins/visuals from the seven files')
  const helperVerified = verifyManifest(helperReady.dir, verifyAuthority(helperReady.dir))
  assert.deepEqual(helperVerified.missing, [])
  assert.equal(buildRoutes({designRoot: helperReady.dir, mobileDir: helperReady.mobile}).routes.size, built.routes.size)
  const helperReadyCheck = runHelper(['--check', '--design-root', helperReady.dir])
  assert.equal(helperReadyCheck.status, 0, 'helper --check failed after write: ' + helperReadyCheck.stderr)
  assert.match(helperReadyCheck.stdout || '', /SUMMARY .*"state":"READY","written":false,"manifest_matches":true/)
  note('DOT/MUSE helper: stale manifest --check refuses, write rebuilds identical manifest, --check then READY and server routes build')

  const helperMissing = makeFixture('helper-missing')
  unlinkSync(join(helperMissing.dir, EXPECTED.visualPrefix + 'city.webp'))
  const missingBefore = readFileSync(join(helperMissing.dir, EXPECTED.manifest))
  const helperMissingRun = runHelper(['--design-root', helperMissing.dir])
  assert.equal(helperMissingRun.status, 1)
  assert.match(helperMissingRun.stdout || '', /SUMMARY .*"state":"PENDING_DOT_MUSE".*"missing":\["mobile\/assets\/city\.webp"\]/)
  assert.match(helperMissingRun.stderr || '', /refusing to write a partial or invalid manifest/)
  assert.deepEqual(readFileSync(join(helperMissing.dir, EXPECTED.manifest)), missingBefore, 'helper must not write a partial manifest')
  note('DOT/MUSE helper refuses missing asset (PENDING_DOT_MUSE) and leaves the manifest byte-identical')

  const helperRetired = makeFixture('helper-retired')
  writeFileSync(join(helperRetired.dir, EXPECTED.visualPrefix + 'sea.webp'), tideSea)
  const retiredBefore = readFileSync(join(helperRetired.dir, EXPECTED.manifest))
  const helperRetiredRun = runHelper(['--design-root', helperRetired.dir])
  assert.equal(helperRetiredRun.status, 1)
  assert.match(helperRetiredRun.stderr || '', /retired SUP-042\/r6 sea artwork/)
  assert.match(helperRetiredRun.stdout || '', /SUMMARY .*"state":"INVALID_ASSETS"/)
  assert.deepEqual(readFileSync(join(helperRetired.dir, EXPECTED.manifest)), retiredBefore)
  note('DOT/MUSE helper rejects retired r6 bytes instead of hashing them into the manifest')

  const helperBadFormat = makeFixture('helper-bad-format')
  writeFileSync(join(helperBadFormat.dir, EXPECTED.visualPrefix + 'leaf.webp'), 'not a WebP image')
  const badFormatBefore = readFileSync(join(helperBadFormat.dir, EXPECTED.manifest))
  const helperBadFormatRun = runHelper(['--design-root', helperBadFormat.dir])
  assert.equal(helperBadFormatRun.status, 1)
  assert.match(helperBadFormatRun.stderr || '', /not a RIFF\/WEBP image/)
  assert.match(helperBadFormatRun.stdout || '', /SUMMARY .*"state":"INVALID_ASSETS"/)
  assert.deepEqual(readFileSync(join(helperBadFormat.dir, EXPECTED.manifest)), badFormatBefore)
  note('DOT/MUSE helper rejects non-WebP files and leaves the manifest unchanged')

  // 12. Evidence summary.
  const summary = {
    ok: true,
    scope: 'Provider-side SUP-044 mobile asset authority contract: hash verification, fail-closed startup and serving rules. NOT visual, browser, real-offline or device acceptance.',
    node: process.version,
    authority: {
      registry: authority.registry, decision: authority.decision, supersession: authority.supersession, version: authority.version,
      selected_overlay: authority.selected_overlay, source_index_sha256: authority.source_index_sha256,
      visual_input: authority.visual_input, brand: authority.brand,
    },
    current: {
      state: currentState,
      missing_visuals: missing,
      manifest_brand_verified: true,
      server_fail_closed_exit: realServerPending ? realServerPending.status : null,
      server_fail_closed_marker: realServerPending ? (realServerPending.stderr.match(/MOBILE ASSETS UNVERIFIED \[[A-Z0-9_]+\][^\r\n]*/) || [])[0] || null : null,
    },
    fixture_cases: cases,
    visual_browser_or_device_acceptance: 'NOT_VERIFIED',
    unverified: [
      'DOT/MUSE mobile visual design, derivation and actual product visuals (manifest visuals are still pending unless state is DOT_MUSE_VISUALS_PRESENT)',
      'browser/visual acceptance: node mobile/check.mjs (blocked while mobile visuals are pending)',
      'real offline single-file acceptance: node mobile/check-portable.mjs (blocked while mobile visuals are pending)',
      'real phone, native host, system share and Owner visual acceptance',
    ],
  }
  const text = JSON.stringify(summary, null, 2) + '\n'
  if (outFile) {
    const target = resolve(process.cwd(), outFile)
    mkdirSync(dirname(target), {recursive: true})
    writeFileSync(target, text)
    console.log('result: ' + target)
  }
  console.log('SUMMARY ' + JSON.stringify({ok: true, state: currentState, missing_visuals: missing, cases: cases.length, visual_browser_or_device_acceptance: 'NOT_VERIFIED'}))
}

try {
  mkdirSync(fixturesDir, {recursive: true})
  await main()
} catch (error) {
  console.error('FAIL ' + (error?.message || error))
  if (error?.stack) console.error(error.stack.split('\n').slice(1, 4).join('\n'))
  process.exitCode = 1
} finally {
  if (ephemeralFixtures) {
    try {
      const real = realpathSync(fixturesDir)
      const expected = join(realpathSync(qaRoot), 'mobile-authority-' + process.pid)
      if (real !== expected) throw new Error('refusing to remove unexpected fixture path ' + real)
      rmSync(real, {recursive: true, force: true})
    } catch (error) {
      console.error('cleanup warning: ' + (error?.message || error))
    }
  }
}
