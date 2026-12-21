// Only serves a fixed application bundle on loopback. Never mounts the repo or lab.
import {createServer} from 'node:http'
import {readFileSync as read} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join, resolve} from 'node:path'
import {createHash} from 'node:crypto'

const here=fileURLToPath(new URL('.',import.meta.url))
const desktop=resolve(process.env.AAOS_DESIGN_ROOT || join(here,'../../ArcheAxis-Knowledge-OS'))
const expected='bc0d63fdf74e0f62dd9b2f9f35948a01c2712a466507604bf5b0de4ed3268264'
let ui,html
try{
  ui=JSON.parse(read(join(desktop,'docs/current/AAOS-UI-AUTHORITY.json')))
  html=read(join(desktop,'.project-local/archives/frontend-ui/current/index.html'))
}catch{
  throw Error('UI UNVERIFIED. The current SUP-042 register and artifact are required. Run mobile/check-protocol.mjs for nonvisual QA.')
}
if(ui?.version!=='20261221-tide-liquid'||ui.sha256!==expected||createHash('sha256').update(html).digest('hex')!==expected)
  throw Error('UI UNVERIFIED. Check the current SUP-042 source before rebasing mobile.')
const source=html.toString()
const routes=new Map()
for(const name of ['sea','night','leaf','arch','city','wave']){
  const encoded=source.split('"'+name+'":"data:image/webp;base64,')[1].split('"')[0]
  routes.set('/'+name+'.webp',['image/webp',Buffer.from(encoded,'base64')])
}
const logo=source.match(/const brand=.([^]*?<\/svg>)/)[1]
routes.set('/brand.svg',['image/svg+xml',Buffer.from(logo.replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" color="white" '))])
const add=(url,type,path)=>routes.set(url,[type,read(join(here,path))])
add('/','text/html; charset=utf-8','index.html')
add('/app.css','text/css','app.css')
add('/app.webmanifest','application/manifest+json','app.webmanifest')
for(const f of ['app','exchange','sw'])add('/'+f+'.js','text/javascript',f+'.js')
for(const f of ['pdf','pdf.worker'])add('/'+f+'.mjs','text/javascript','node_modules/pdfjs-dist/build/'+f+'.mjs')
const build=createHash('sha256')
for(const [,data] of routes.values())build.update(data)
routes.set('/sw.js',['text/javascript',Buffer.from(routes.get('/sw.js')[1].toString().replace('aaos-mobile-v1','aaos-mobile-'+build.digest('hex').slice(0,16)))])
if(process.argv.includes('--portable')){
  const {bundle}=await import('./portable.mjs')
  console.log(bundle(routes))
  process.exit(0)
}
const port=Number(process.env.PORT||4178)
export const server=createServer((req,res)=>{
  const asset=routes.get(req.url)
  if(req.method!=='GET'||!['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host)||!asset){
    res.writeHead(404);res.end();return
  }
  res.writeHead(200,{'Content-Type':asset[0],'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'self'; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; worker-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'",
    'Referrer-Policy':'no-referrer'})
  res.end(asset[1])
})
server.listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port+'/'))
