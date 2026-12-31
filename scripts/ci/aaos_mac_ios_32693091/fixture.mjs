// Exact source-only loopback fixture for an authorized iOS Safari Simulator test.
// Six synthetic pixels, not actual production artwork or authority verification.
import {createServer} from 'node:http'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const [repoArg,pdfArg]=process.argv.slice(2)
assert.ok(repoArg&&pdfArg,'usage: node fixture.mjs <exact repo/git-dir> <existing pdfjs-dist root>')
const repo=resolve(repoArg),pdf=resolve(pdfArg)
const tree='885f06da0fb9661957638d68f8a7566d7a849f46'
const stage=name=>console.error(JSON.stringify({fixture_stage:name,at:new Date().toISOString()}))
const run=(...args)=>execFileSync('git',['-C',repo,...args],{maxBuffer:20e6,timeout:60000})
stage('resolve_commit')
const commit=run('rev-parse','HEAD').toString().trim()
stage('verify_source_identity')
const identity=JSON.parse(execFileSync('python3',[resolve(repo,'scripts/ci/aaos_mac_ios_32693091/verify_identity.py')],{cwd:repo,encoding:'utf8',timeout:120000}))
assert.equal(identity.source_tree,tree);assert.equal(identity.diagnostic_sha,commit)
stage('read_locked_mobile_blobs')
const read=f=>run('show',commit+':mobile/'+f)
const {verifiedNoticeRoute,DISTRIBUTED_VISUALS}=await import('data:text/javascript;base64,'+read('authority.mjs').toString('base64'))
const sha=x=>createHash('sha256').update(x).digest('hex')
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2wsUAAAAASUVORK5CYII=','base64')
const webp=Buffer.from('UklGRh4AAABXRUJQVlA4TBEAAAAvD8ADAAdQrmIUr/+BiOh/AAA=','base64')
const routes=new Map()
for(const n of ['brand-icon.png','brand-glass.png'])routes.set('/'+n,['image/png',png])
for(const n of DISTRIBUTED_VISUALS)routes.set('/'+n+'.webp',['image/webp',webp])
for(const [u,f,t] of [['/','index.html','text/html; charset=utf-8'],['/app.css','app.css','text/css'],['/app.webmanifest','app.webmanifest','application/manifest+json'],['/app.js','app.js','text/javascript'],['/exchange.js','exchange.js','text/javascript']])routes.set(u,[t,read(f)])
routes.set('/NOTICE.txt',verifiedNoticeRoute(read('NOTICE.txt')))
routes.set('/sw.js',['text/javascript',read('sw.js')])
const hashes={'pdf.mjs':'bc51f4874a66e3853189cb5d50aba4b3096afa83ed433b885d293a3d94583cdc','pdf.worker.mjs':'bb422f60804477de4a0b09091d8347a916a387755ed1cbad24ccaec1d09c78bf'}
stage('verify_locked_pdf_assets')
assert.equal(JSON.parse(readFileSync(resolve(pdf,'package.json'))).version,'6.4.299')
for(const [f,h] of Object.entries(hashes)){const bytes=readFileSync(resolve(pdf,'legacy/build',f));assert.equal(sha(bytes),h);routes.set('/'+f,['text/javascript',bytes])}
const h=createHash('sha256');for(const [,b] of routes.values())h.update(b)
const cache='aaos-mobile-'+h.digest('hex').slice(0,16)
routes.set('/sw.js',['text/javascript',Buffer.from(routes.get('/sw.js')[1].toString().replace('aaos-mobile-v1',cache))])
assert.equal(routes.size,15)
const noticeSha=sha(routes.get('/NOTICE.txt')[1]);assert.equal(noticeSha,'a0c89e3ca485a98381817bc05bb4124bb28669ef700e547b0cb0e5314bf88bfe')
let port
const server=createServer((req,res)=>{
 const a=routes.get(req.url)
 if(req.method!=='GET'||!a||!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host)){res.writeHead(404);return res.end()}
 res.writeHead(200,{'Content-Type':a[0],'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; worker-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'"});res.end(a[1])
})
stage('listen_loopback')
server.listen(0,'127.0.0.1',()=>{port=server.address().port;stage('ready');console.log(JSON.stringify({url:'http://127.0.0.1:'+port+'/',port,commit,tree,cache,noticeSha,scope:'six synthetic visual placeholders only'}))})
