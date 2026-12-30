import {createContext,useContext,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {createPortal} from "react-dom";

/** React owns the business controls; this module exclusively owns the movable
 * portal target. The source marker stays with the retained business page. */
export const SidebarRailTransportContext=createContext(false);
const transports=new WeakMap<HTMLElement,HTMLElement>();
export function sidebarRailCarrier(anchor:HTMLElement){return transports.get(anchor);}
export function relocateSidebarRail(anchor:HTMLElement,carrier:HTMLElement,target:HTMLElement=anchor){
 if(carrier.parentElement===target)return;
 const focused=carrier.contains(document.activeElement)?document.activeElement as HTMLElement:null;
 target.appendChild(carrier);
 if(focused?.isConnected&&!focused.closest("[inert],[hidden]"))focused.focus({preventScroll:true});
}
export function SidebarRailTransport({children,classes}:{children:ReactNode;classes:string}){
 const enabled=useContext(SidebarRailTransportContext);
 const anchor=useRef<HTMLDivElement>(null);
 const [carrier]=useState(()=>typeof document!=="undefined"?document.createElement("div"):null);
 useLayoutEffect(()=>{
  if(!enabled||!anchor.current||!carrier)return;
  const marker=anchor.current;
  carrier.className="aaos-sidebar-rail-carrier";
  transports.set(marker,carrier);
  marker.appendChild(carrier);
  return ()=>{transports.delete(marker);carrier.remove();};
 },[enabled,carrier]);
 if(!enabled||!carrier)return <>{children}</>;
 return <><div className={classes} data-aaos-sidebar-rail-anchor="" ref={anchor}/>{createPortal(children,carrier)}</>;
}
