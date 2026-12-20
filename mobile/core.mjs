// Byte-preserving file transport for the Rust example, including Windows shells.
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {openSync,closeSync,writeFileSync,statSync} from 'node:fs'
const root=fileURLToPath(new URL('../',import.meta.url))
const exe=join(root,'.project-local/build/cargo/debug/examples/mobile'+(process.platform==='win32'?'.exe':''))
const [lab,action,...args]=process.argv.slice(2)
const output=args.indexOf('--out')
const dest=output<0?null:args.splice(output,2)[1]
if(output>=0&&!dest)throw Error('missing output file')
let file
if(action==='receive'){
  const path=args.shift()
  if(!path||!statSync(path).isFile())throw Error('select one regular .aaoshandoff file')
  file=openSync(path,'r')
}
const r=spawnSync(exe,[lab,action,...args],{cwd:root,stdio:[file??'ignore','pipe','inherit'],maxBuffer:16*1024*1024,windowsHide:true,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}})
if(file!==undefined)closeSync(file)
if(r.error)throw r.error
if(r.status!==0)process.exit(r.status||1)
if(dest)writeFileSync(dest,r.stdout,{flag:'wx'})
else process.stdout.write(r.stdout)
