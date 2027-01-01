// Only serves a contract-verified application bundle on loopback. Never mounts the repo or lab.
// Authority, shared brand and DOT/MUSE mobile visuals are verified by authority.mjs
// against the current SUP-044 registry + mobile/assets.manifest.json before any
// route exists. Missing, stale or unknown material fails closed (see
// docs/current/AAOS-MOBILE-ASSET-CONTRACT.md); the retired r6 archive is not read.
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {resolve, join} from 'node:path'
import {buildRoutes, AssetContractError} from './authority.mjs'

const here=fileURLToPath(new URL('.',import.meta.url))
// Default design root: the repository checkout that owns this mobile/ directory.
// AAOS_DESIGN_ROOT may point at another checkout only when it carries the same
// pinned SUP-044 authority and a matching mobile/assets.manifest.json.
const desktop=resolve(process.env.AAOS_DESIGN_ROOT || join(here,'..'))
let contract
try{
  contract=buildRoutes({designRoot:desktop,mobileDir:here})
}catch(error){
  if(error instanceof AssetContractError){
    console.error('MOBILE ASSETS UNVERIFIED ['+error.code+'] '+error.message)
  }
  throw error
}
const {routes}=contract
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
    'Referrer-Policy':'no-referrer','X-AAOS-Mobile-Build':contract.build})
  res.end(asset[1])
})
server.listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port+'/'))
