import {createHash} from 'node:crypto';
import {existsSync,lstatSync,readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

/** Optional, private owner media pack. A clean source-only clone still builds
 * the unchanged stock background; a present pack must be complete byte-exact. */
export function checkBuiltinWallpaperAssets(root,{required=false}={}){
  const frontend=join(root,'frontend','src');
  const base=join(frontend,'assets','builtin-wallpapers');
  const {files}=JSON.parse(readFileSync(join(frontend,'design-system','builtinWallpaperManifest.json'),'utf8'));
  if(!existsSync(base)){
    if(required)throw Error('Owner wallpaper pack missing (private asset assembly required)');
    return {status:'NOT_INSTALLED',fileCount:0};
  }
  if(!lstatSync(base).isDirectory()||lstatSync(base).isSymbolicLink())throw Error('Owner wallpaper asset location invalid');
  const expected=[];
  for(const size of ['1280x800','1920x1080']){
    const dir=join(base,size);
    if(!existsSync(dir)||!lstatSync(dir).isDirectory()||lstatSync(dir).isSymbolicLink())throw Error('Incomplete owner wallpaper pack');
    const names=['silver','apricot','jade','violet'].flatMap(id=>['png','mp4'].map(ext=>id+'.'+ext)).sort();
    if(JSON.stringify(readdirSync(dir).sort())!==JSON.stringify(names))throw Error('Unexpected or missing owner wallpaper media');
    for(const name of names)expected.push(size+'/'+name);
  }
  if(JSON.stringify(readdirSync(base).sort())!==JSON.stringify(['1280x800','1920x1080'])||
    JSON.stringify(Object.keys(files).sort())!==JSON.stringify(expected.sort()))throw Error('Owner wallpaper manifest mismatch');
  for(const path of expected){
    const file=join(base,path),st=lstatSync(file),entry=files[path];
    if(!st.isFile()||st.isSymbolicLink()||st.size!==entry.bytes||createHash('sha256').update(readFileSync(file)).digest('hex')!==entry.sha256)
      throw Error('Original owner wallpaper media mismatch: '+path);
  }
  return {status:'EXACT_PRIVATE_PACK',fileCount:expected.length};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const root=fileURLToPath(new URL('../../',import.meta.url));
  console.log(JSON.stringify(checkBuiltinWallpaperAssets(root,{required:process.argv.includes('--require')})));
}
