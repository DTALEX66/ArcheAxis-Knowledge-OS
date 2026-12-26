let st=await p.addStyleTag({content:'.glass{visibility:hidden!important}'})
let img=await p.screenshot({type:'png',scale:'css'})
await st.evaluate(z=>z.remove())
await p.evaluate(async encoded=>{
 const bg=document.createElement('canvas');bg.width=1600;bg.height=960;let c=bg.getContext('2d',{willReadFrequently:true}),src=new Image();src.src=encoded;await src.decode();c.drawImage(src,0,0);const pix=c.getImageData(0,0,1600,960).data
 const clamp=(x,max)=>Math.min(Math.max(0,x),max),sq=x=>x*x,gauss=(x,u,s)=>Math.exp(-sq((x-u)/s))
 for(let e of document.querySelectorAll('nav.glass,.optic,.notch,.subnav,aside.glass,.tools .orb,.jsuggest .pill,.shortcuts .pill')){
  let rect=e.getBoundingClientRect(),w=rect.width,h=rect.height,s=2,ww=Math.round(w*s),hh=Math.round(h*s),r=Math.min(parseFloat(getComputedStyle(e).borderTopLeftRadius),w/2,h/2)
  let t=Math.min(18,h*.175,r*.46)
  let cv=document.createElement('canvas');cv.width=ww;cv.height=hh;let ctx=cv.getContext('2d'),bits=ctx.createImageData(ww,hh),out=bits.data
  for(let y=0;y<hh;y++){let Y=(y+.5)/s-h/2,dy=Math.max(0,Math.abs(Y)-h/2+r);for(let x=0;x<ww;x++){
   if(y>t*s&&y<hh-t*s&&x>r*s&&x<ww-r*s){x=Math.floor(ww-r*s);continue}
   let X=(x+.5)/s-w/2,dx=Math.max(0,Math.abs(X)-w/2+r),len=Math.sqrt(dx*dx+dy*dy),d=r-len;if(d<=0||d>t)continue
   let nx=dx/len*Math.sign(X),ny=dy/len*Math.sign(Y),u=d/t,k=(1-u)**2.2*(42+3.85*t),sx=rect.x+w/2+X-k*nx,sy=rect.y+h/2+Y-k*ny
   let j=(y*ww+x)*4,lit=nx*(-.6)+ny*(-.8),spec=Math.pow(Math.abs(lit),4),facet=.5+.5*Math.sin(.015*X+.027*Y+nx*2)
   let opacity=.92*Math.pow(1-u,1.14)+.22*gauss(u,.42,.19),glint=gauss(d,1.4,.96)*(.49+.46*spec)+gauss(u,.48,.23)*(.2+.35*facet+.4*spec)+.15*u
   let shade=gauss(u,.255,.137)*(.28+.72*(1-spec))*(1-.6*facet)
   for(let m=0;m<3;m++){
    let shift=(m-1)*1.85*(1-u),xx=clamp(sx+shift*nx,1598.8),yy=clamp(sy+shift*ny,958.8),a=(Math.floor(yy)*1600+Math.floor(xx))*4+m,bx=xx%1,by=yy%1
    let col=((1-bx)*pix[a]+bx*pix[a+4])*(1-by)+by*((1-bx)*pix[a+6400]+bx*pix[a+6404])
    out[j+m]=col+(255-col)*glint-shade*[75,57,32][m]
   }
   out[j+3]=255*opacity
  }}
  ctx.putImageData(bits,0,0);cv.style.cssText='pointer-events:none;display:block;position:absolute;top:-1px;left:-1px;width:'+w+'px;height:'+h+'px;border-radius:inherit;z-index:-1';e.append(cv)
 }
},'data:image/png;base64,'+img.toString('base64'));await p.waitForTimeout(140)
