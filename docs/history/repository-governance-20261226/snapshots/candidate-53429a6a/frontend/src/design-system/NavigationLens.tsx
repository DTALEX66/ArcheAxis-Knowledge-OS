import { useLayoutEffect, useRef } from 'react';
import { OpticalLayer, useLiveNavBackdropSettings } from './OpticalLayer';
import { LiveNavBackdrop } from './vendor/creativoma/src/LiveNavBackdrop';

// The selected DOM control owns state. A single persistent lens follows its measured box.
// Never attach primary-navigation state to a transient dialog or a pending route.
export function NavigationLens({live=false}:{live?:boolean}) {
  const backdrop=useLiveNavBackdropSettings();
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const lens=ref.current, rail=lens?.parentElement;
    if (!lens || !rail || !window.ResizeObserver) return;
    let frame=0;
    const sync=()=>{
      frame=0;
      const active=rail.querySelector<HTMLElement>('[data-lens-target]') ??
        rail.querySelector<HTMLElement>('button:is([aria-current=page],[aria-current=location],[aria-selected=true],[aria-pressed=true])');
      const box=active?.getBoundingClientRect();
      if(!box?.width || !box.height){lens.hidden=true;return;}
      const parent=rail.getBoundingClientRect();
      const x=box.left-parent.left-rail.clientLeft+rail.scrollLeft;
      const y=box.top-parent.top-rail.clientTop+rail.scrollTop;
      lens.style.width=box.width+'px';lens.style.height=box.height+'px';
      lens.style.transform=`translate3d(${x}px,${y}px,0)`;
      lens.hidden=false;
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(sync);};
    const size=new ResizeObserver(schedule);
    const observe=()=>{size.disconnect();size.observe(rail);rail.querySelectorAll('button').forEach(b=>size.observe(b));};
    const state=new MutationObserver(changes=>{
      if(changes.some(c=>c.type==='childList'))observe();
      schedule();
    });
    state.observe(rail,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-selected','aria-pressed','aria-current','data-state','data-lens-target','open','disabled']});
    observe();sync();
    return ()=>{cancelAnimationFrame(frame);state.disconnect();size.disconnect();};
  },[]);
  return <i aria-hidden="true" className="tide-lens aaos-nav-lens" ref={ref} hidden>{live?<LiveNavBackdrop enabled={backdrop.enabled} strength={backdrop.strength} fallback={<OpticalLayer role="selection"/>}/>:<OpticalLayer role="selection"/>}</i>;
}
