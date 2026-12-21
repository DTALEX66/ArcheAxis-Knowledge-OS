// Shared paths for isolated QA; keep the existing Windows Chrome defaults.
import {accessSync, constants} from 'node:fs'
import {isAbsolute, join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export const root=fileURLToPath(new URL('../',import.meta.url))
const windows=process.platform==='win32'
export const python=join(root,'.project-local','py',...(windows?['Scripts','python.exe']:['bin','python']))
export const coreBin=join(resolve(root,process.env.CARGO_TARGET_DIR||'.project-local/build/cargo'),'debug','examples',windows?'mobile.exe':'mobile')
export function browserOptions(){
  const path=process.env.AAOS_CHROMIUM_PATH
  if(!path)return windows?{channel:'chrome'}:{}
  if(!isAbsolute(path))throw Error('AAOS_CHROMIUM_PATH must be an absolute path to a verified Chromium binary')
  accessSync(path,constants.X_OK)
  return {executablePath:path}
}
