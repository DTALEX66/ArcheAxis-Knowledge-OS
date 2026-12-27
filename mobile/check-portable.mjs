import {chromium} from 'playwright-core'
import {execFileSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {root,python,browserOptions,qaRoot,qaProfile} from './check-env.mjs'
import {join} from 'node:path'
import {mkdirSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const file=execFileSync('node',['mobile/server.mjs','--portable'],{cwd:root,encoding:'utf8'}).trim()
const dir=join(qaRoot,'portable-'+Date.now())
mkdirSync(dir,{recursive:true})
console.log(file,dir)
const errors=[],urls=[]
let b,p
async function reopen(){
  b=await chromium.launchPersistentContext(qaProfile(),{...browserOptions(),headless:true,viewport:{width:390,height:844},isMobile:true,hasTouch:true,offline:true})
  p=b.pages()[0]||await b.newPage()
  p.setDefaultTimeout(5000)
  p.on('pageerror',e=>errors.push(e.message.slice(0,120)))
  p.on('request',r=>{if(/^https?:/.test(r.url()))urls.push(r.url())})
  await p.goto(pathToFileURL(file).href)
  const src=await p.locator('header .brand img').getAttribute('src')
  assert.ok(src.startsWith('data:image/svg+xml;base64,'))
  assert.equal(createHash('sha256').update(Buffer.from(src.split(',')[1],'base64')).digest('hex'),'07d3a4e5aea9ff7db4f76b28c0bc18d3ff196eadb526650c265c5904df057fcb')
}
try{
  await reopen()
  const act=a=>p.locator('[data-a="'+a+'"]').first().click()
  const page2=()=>p.getByText('原件 · 第 2 / 2 页').waitFor()
  await p.screenshot({path:join(dir,'first.png')})
  await act('collect')
  execFileSync(python,[join(root,'mobile/fixture.py'),dir])
  await p.locator('#files').setInputFiles(join(dir,'潮汐观测手册.pdf'))
  await act('capture')
  await p.locator('.row').first().click()
  await p.getByText('原件 · 第 1 / 2 页').waitFor()
  await act('next');await page2()
  await act('bookmark')
  await p.getByText('上次读到').waitFor()
  await p.reload()
  await act('resume');await page2()
  await b.close()
  await reopen()
  await act('resume');await page2()
  await p.screenshot({path:join(dir,'portable.png')})
  assert.deepEqual(urls,[])
  assert.deepEqual(errors,[])
  writeFileSync(join(dir,'result.json'),JSON.stringify({file,chrome:b.browser().version(),offline:true,coldRestart:true,restoredPage:2,errors,urls},null,2))
  console.log('PASS')
}finally{await b?.close()}
