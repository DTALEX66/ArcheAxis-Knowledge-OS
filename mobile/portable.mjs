// Local artifact only. Include the verified UI illustrations, never any records.
import {writeFileSync,readFileSync,mkdirSync,existsSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {DISTRIBUTED_VISUALS} from './authority.mjs'

export function renderPortable(routes){
  const get=key=>routes.get('/'+key)[1].toString()
  const inline=key=>{
    const [type,data]=routes.get('/'+key)
    return 'data:'+type+';base64,'+data.toString('base64')
  }
  const files=Object.fromEntries(['brand-icon.png','brand-glass.png',...DISTRIBUTED_VISUALS.map(k=>k+'.webp'),'pdf.mjs','pdf.worker.mjs','NOTICE.txt'].map(k=>[k,inline(k)]))
  const css=get('app.css')
  if(/(?:lake|night|sea)\.webp/i.test(css+get('app.js')))throw Error('Retired background reference in mobile runtime source')
  const script=get('app.js').replace("'./exchange.js'","'"+inline('exchange.js')+"'")
  return get('').replace(/<link [^>]*>\s*/g,'').replace('<script type="module" src="/app.js"></script>',()=>
    '<meta http-equiv="Content-Security-Policy" content="default-src '+ "'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline' data: blob:; worker-src blob: data:; connect-src data: blob:; base-uri 'none'; form-action 'none'"+'">'+
    '<style>'+css+'</style><script type="module">globalThis.AAOS_BUNDLE='+JSON.stringify(files)+';\n'+script+'</script>')
}

export function bundle(routes){
  const content=renderPortable(routes)
  const dir=fileURLToPath(new URL('../.project-local/task-runtime/mobile/portable/',import.meta.url))
  mkdirSync(dir,{recursive:true})
  const hash=createHash('sha256').update(content).digest('hex')
  const file=join(dir,'AAOS-mobile-'+hash.slice(0,12)+'.html')
  if(!existsSync(file))writeFileSync(file,content,{flag:'wx'})
  else if(readFileSync(file,'utf8')!==content)throw Error('portable file mismatch')
  return file
}
