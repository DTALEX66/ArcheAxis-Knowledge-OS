import {createContext,useContext,useState,useSyncExternalStore,type ReactNode} from "react";
import {coreCommand} from "../api/core";
import {CoreReadingPlaceSession} from "./coreReadingPlace";
const Context=createContext<CoreReadingPlaceSession|null>(null);
const subscribe=()=>()=>{};
const fallback=()=>null;
export function CoreReadingPlaceProvider({children}:{children:ReactNode}){
  const [session]=useState(()=>new CoreReadingPlaceSession({
    read:()=>coreCommand("reading_place_read",{}),
    write:body=>coreCommand("reading_place_write",{body}),
  }));
  return <Context.Provider value={session}>{children}</Context.Provider>;
}
export function useReadingPlaceSession(){return useContext(Context);}
export function useCoreReadingPlace(){
  const session=useReadingPlaceSession();
  const view=useSyncExternalStore(session?.subscribe??subscribe,session?.getSnapshot??fallback,session?.getSnapshot??fallback);
  return session&&view?{session,...view}:null;
}
