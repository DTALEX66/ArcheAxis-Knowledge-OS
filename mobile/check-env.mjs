// Shared paths for isolated QA; keep the existing Windows Chrome defaults.
import {accessSync, constants, mkdirSync, mkdtempSync, statSync} from 'node:fs'
import {dirname, isAbsolute, join, relative, resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'

export const root=fileURLToPath(new URL('../',import.meta.url))
const windows=process.platform==='win32'
const selected=process.env.AAOS_MOBILE_PYTHON??process.env.ARCHEAXIS_PYTHON
if(selected!==undefined){
  if(!isAbsolute(selected)||!statSync(selected,{throwIfNoEntry:false})?.isFile())
    throw Error('Mobile QA requires an absolute path to a Python executable')
  accessSync(selected,constants.X_OK)
}
export const python=selected??join(root,'.project-local','py',...(windows?['Scripts','python.exe']:['bin','python']))
const run=process.env.ARCHEAXIS_RUN_ROOT
if(run!==undefined){
  // dev.py stores every linked checkout's runs beneath the Git common owner.
  // Check both owners so a sibling worktree's evidence cannot be overwritten.
  const source=resolve(root)
  const common=execFileSync('git',['rev-parse','--path-format=absolute','--git-common-dir'],{cwd:source,encoding:'utf8'}).trim()
  const worktreeId=createHash('sha256').update(source.toLowerCase()).digest('hex').slice(0,10)
  const parent=join(dirname(common),'.project-local','runs',worktreeId)
  if(!isAbsolute(run)||!/^[a-zA-Z0-9_-]{1,64}$/.test(relative(parent,run)))
    throw Error('Mobile QA requires a project-local run directory for this worktree')
}
export const qaRoot=run?join(run,'artifacts','mobile'):join(root,'.project-local','task-runtime','mobile')
// Chromium adds deep cache paths on Windows. Keep each test's persistent profile
// short and unique, reusing it only for that test's offline restart.
const profiles=new Map()
export function qaProfile(name='default'){
  if(!profiles.has(name)){
    const base=run?join(run,'tmp'):join(root,'.project-local','task-runtime','mobile')
    mkdirSync(base,{recursive:true})
    profiles.set(name,mkdtempSync(join(base,'p-')))
  }
  return profiles.get(name)
}
export const coreBin=join(resolve(root,process.env.CARGO_TARGET_DIR||'.project-local/build/cargo'),'debug','examples',windows?'mobile.exe':'mobile')
export function browserOptions(){
  const path=process.env.AAOS_CHROMIUM_PATH
  if(!path)return windows?{channel:'chrome'}:{}
  if(!isAbsolute(path))throw Error('AAOS_CHROMIUM_PATH must be an absolute path to a verified Chromium binary')
  accessSync(path,constants.X_OK)
  return {executablePath:path}
}
