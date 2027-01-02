import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import type { LibraryTitleOrder } from "./libraryTitleOrder";

type SourceKey = {source_id:string;sha256:string};
export const sourceKey = (source:SourceKey)=>JSON.stringify([source.source_id,source.sha256]);
export type Review = "pending" | "comparing" | "checked";
export const reviewLabels:Record<Review,string>={pending:"待核对",comparing:"对比中",checked:"已核对"};
type LibraryVisit = {
  selected:string; query:string; tag:string;
  content:"all"|"sources"|"original"|"linked"|"collection";
  review:"all"|Review;
  format?:string;
  originalQuery?:string;
  titleOrder?:LibraryTitleOrder;
};
function useVisit(){
  const list=useRef<LibraryVisit>({selected:"",query:"",tag:"",content:"all",review:"all",format:""});
  const [reviews,setReviews]=useState(new Map<string,Review>());
  const mark=useCallback((source:SourceKey,status:Review)=>{
    setReviews(previous=>{
      const id=sourceKey(source);
      if(previous.get(id)===status)return previous;
      return new Map(previous).set(id,status);
    });
  },[]);
  return {list,mark,status:(source:SourceKey)=>reviews.get(sourceKey(source))??"pending" as Review};
}
// Presentation state only. Never infer acceptance or a durable review from this visit.
const Visit=createContext<ReturnType<typeof useVisit>|null>(null);
export function MaterialVisit({children}:{children:ReactNode}){
  const visit=useVisit();
  return <Visit.Provider value={visit}>{children}</Visit.Provider>;
}
export function useMaterialVisit(){
  const current=useContext(Visit);
  const local=useVisit();
  return current??local;
}
