import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {join} from 'node:path'
import {mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('../',import.meta.url))
const file=execFileSync('node',['mobile/server.mjs','--portable'],{cwd:root,encoding:'utf8'}).trim()
const dir=join(root,'.project-local','portable-'+Date.now())
mkdirSync(dir)
console.log(file,dir)
const errors=[],urls=[]
const b=await chromium.launch({channel:'chrome'})
try{
  const p=await b.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,offline:true})
  p.setDefaultTimeout(5000)
  p.on('pageerror',e=>errors.push(e.message.slice(0,120)))
  p.on('request',r=>{if(/^https?:/.test(r.url()))urls.push(r.url())})
  p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,160))})
  await p.goto(pathToFileURL(file).href)
  const act=a=>p.locator('[data-a="'+a+'"]').first().click()
  const page2=()=>p.getByText('原件 · 第 2 / 2 页').waitFor()
  await p.screenshot({path:join(dir,'first.png')})
  await act('collect')
  execFileSync(join(root,'.project-local/py/Scripts/python.exe'),[join(root,'mobile/fixture.py'),dir])
  await p.locator('#files').setInputFiles(join(dir,'潮汐观测手册.pdf'))
  await act('capture')
  await p.locator('.row').first().click()
  await p.getByText('原件 · 第 1 / 2 页').waitFor()
  await act('next');await page2()
  await act('bookmark')
  await p.getByText('上次读到').waitFor()
  await p.reload()
  await act('resume');await page2()
  await p.screenshot({path:join(dir,'portable.png')})
  assert.deepEqual(urls,[])
  assert.deepEqual(errors,[])
  writeFileSync(join(dir,'result.json'),JSON.stringify({file,chrome:b.version(),offline:true,restoredPage:2,errors,urls},null,2))
  console.log('PASS')
}finally{await b.close()}
