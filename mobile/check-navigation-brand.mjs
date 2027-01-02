// Geometry of the symbol and the three groups in frontend/src/assets/brand/AAOS-2.svg.
// Hash the original d attributes in source order, joined by newlines.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'

export const BRAND_PATHS_SHA256='c26db4a4d9606f568bd58bb89ba40bedf6a8d81c5da36f5d79ae4189a99b65b9'
export const WORDMARK_PATHS_SHA256='4ca4f9860cbaf0388e7983c555c692c59bedf4b9272263b86ecc5bd18f6bcc0a'

export function checkWordmarkPaths(paths){
  assert.equal(paths.length,27)
  const hash=createHash('sha256').update(paths.join('\n')).digest('hex')
  assert.equal(hash,WORDMARK_PATHS_SHA256,'original English and Chinese outlines must stay together')
  return hash
}

export function checkBrandPaths(paths){
  assert.equal(paths.length,7)
  const hash=createHash('sha256').update(paths.join('\n')).digest('hex')
  assert.equal(hash,BRAND_PATHS_SHA256,'navigation glyph differs from the approved star and orbit')
  return hash
}

export async function checkNavigationBrand(page){
  const {paths,letters,...logo}=await page.locator('header button.brand > svg.aaos-brand-mark').evaluate(svg=>{
    const button=svg.parentElement, title=button.querySelector('svg.brand-title')
    const box=el=>el.getBoundingClientRect(), centerY=r=>r.top+r.height/2
    const mark=box(svg),label=box(title),hit=box(button),head=box(button.closest('header'))
    const back=document.querySelector('header [data-a=back]'),tools=box(document.querySelector('header .tools'))
    const style=getComputedStyle(svg),type=getComputedStyle(title)
    const size=matchMedia('(min-width:700px) and (min-height:600px)').matches?28:innerWidth<=335?20:24
    const children=[...svg.children],gap=label.left-mark.right
    const groups=[...title.children],letters=groups.flatMap(g=>[...g.children])
    const complete=[svg,title].every(el=>{
      const b=el.getBBox(),v=el.viewBox.baseVal,t=el.getScreenCTM()
      return b.x>=v.x&&b.x+b.width<=v.x+v.width&&b.y>=v.y&&b.y+b.height<=v.y+v.height&&
        t.a>0&&Math.abs(t.a-t.d)<.001&&t.b===0&&t.c===0&&el.getAttribute('aria-hidden')==='true'
    })
    const clear=[svg,title,button].every(el=>{
      const s=getComputedStyle(el)
      return s.backgroundImage==='none'&&s.boxShadow==='none'&&
        (s.backgroundColor==='rgba(0, 0, 0, 0)'||el.dataset.aaosBackdropGuard==='true')
    })
    return {
      paths:children.map(path=>path.getAttribute('d')),viewBox:svg.getAttribute('viewBox'),
      letters:letters.map(p=>p.getAttribute('d')),wordmarkViewBox:title.getAttribute('viewBox'),
      groups:groups.map(g=>g.children.length),lineHeights:groups.map(g=>box(g).height),
      theme:document.documentElement.dataset.aaosTheme,ink:style.fill,
      width:mark.width,height:mark.height,size,gap,font:parseFloat(type.fontSize),
      hit:[hit.width,hit.height],filter:style.filter,clear,
      monochrome:[...children,...letters].every(path=>path.localName==='path'&&getComputedStyle(path).fill===type.color&&
        getComputedStyle(path).stroke==='none'&&!path.hasAttribute('transform'))&&
        groups.every(g=>g.localName==='g'&&!g.hasAttribute('transform')&&getComputedStyle(g).visibility==='visible'),
      fits:complete&&label.height<=hit.height&&hit.left>=(back?box(back).right:head.left)&&hit.right<=tools.left&&
        hit.top>=head.top&&hit.bottom<=head.bottom&&mark.left>=hit.left&&label.right<=hit.right+.5&&
        Math.abs(centerY(mark)-centerY(label))<.5&&Math.abs(centerY(mark)-centerY(hit))<.5,
      accessible:button.dataset.a==='home'&&button.getAttribute('aria-label')==='ArcheAxis Knowledge OS · 星环知识系统，返回工作台'&&!button.querySelector('img'),
    }
  })
  logo.hash=checkBrandPaths(paths)
  logo.wordmarkHash=checkWordmarkPaths(letters)
  assert.deepEqual(logo.groups,[11,10,6])
  assert.ok(logo.lineHeights.every(n=>n>0))
  assert.equal(logo.wordmarkViewBox,'241 144 322 85')
  assert.equal(logo.viewBox,'22 68 203 203')
  assert.ok(logo.monochrome&&logo.accessible&&logo.clear&&logo.filter==='none',JSON.stringify(logo))
  assert.ok(logo.width===logo.size&&logo.height===logo.size&&logo.fits&&logo.hit.every(n=>n>=44),JSON.stringify(logo))
  assert.ok(logo.gap>=6&&logo.gap<=8&&logo.font>=14&&logo.font<=15,JSON.stringify(logo))
  return logo
}
