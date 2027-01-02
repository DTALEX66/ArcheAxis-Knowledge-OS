import {createContext, useContext, useId, type ReactNode} from "react";
import * as RadixSelect from "@radix-ui/react-select";
import {Check,ChevronDown,ChevronUp} from "lucide-react";
import "../styles/radix-select.css";

/** AAOS tokens on the official MIT Radix Select primitive (2.3.8).
 * Radix owns portal, listbox, keyboard/typeahead, focus return, dismissal and
 * its native form bubble input. No additional menu state or fake form control. */
export type AaosSelectOption<T extends string>={value:T;label:string;disabled?:boolean};
/** Optional visual choices reuse the field's current options and permission check. */
export const AaosSelectExtras=createContext<null | ((props:{
  label:string; value:string; options:readonly AaosSelectOption<string>[];
  disabled:boolean; choose:(next:string)=>void;
})=>ReactNode)>(null);
export function AaosSelect<T extends string>({label,showLabel=true,className,value,options,onValueChange,disabled=false,name,required,form,contextCommand}:{
  label:string;showLabel?:boolean;className?:string;value:T;options:readonly AaosSelectOption<T>[];
  onValueChange:(value:T)=>void;disabled?:boolean;name?:string;required?:boolean;form?:string;contextCommand?:"sort"|"filter";
}){
 const id=useId();
 const extras=useContext(AaosSelectExtras);
 const choose=(next:string)=>{
   const option=options.find(o=>o.value===next&&!o.disabled);
   if(option&&!disabled)onValueChange(option.value);
 };
 const empty=options.find(o=>o.value==="")?.label;
 return <div className={["aaos-choice",className].filter(Boolean).join(" ")}>
  <label id={id+"-label"} htmlFor={id} className={showLabel?undefined:"sr-only"}>{label}</label>
  <RadixSelect.Root value={value} disabled={disabled} name={name} required={required} form={form}
    onValueChange={choose}>
    <RadixSelect.Trigger data-context-command={contextCommand} data-context-label={contextCommand?label:undefined} id={id} aria-labelledby={id+"-label"} className="aaos-choice-trigger">
      <RadixSelect.Value placeholder={empty}/>
      <RadixSelect.Icon asChild><ChevronDown size={17} aria-hidden/></RadixSelect.Icon>
    </RadixSelect.Trigger>
    <RadixSelect.Portal>
      <RadixSelect.Content className="aaos-choice-content" position="popper" align="start" sideOffset={6} collisionPadding={8}>
        <RadixSelect.ScrollUpButton className="aaos-choice-scroll"><ChevronUp size={16} aria-hidden/></RadixSelect.ScrollUpButton>
        <RadixSelect.Viewport className="aaos-choice-viewport">
          {options.map(option=><RadixSelect.Item key={option.value} className="aaos-choice-item" value={option.value} disabled={option.disabled}>
            <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
            <RadixSelect.ItemIndicator className="aaos-choice-check"><Check size={16} aria-hidden/></RadixSelect.ItemIndicator>
          </RadixSelect.Item>)}
        </RadixSelect.Viewport>
        <RadixSelect.ScrollDownButton className="aaos-choice-scroll"><ChevronDown size={16} aria-hidden/></RadixSelect.ScrollDownButton>
      </RadixSelect.Content>
    </RadixSelect.Portal>
  </RadixSelect.Root>
  {extras?.({label,value,options,disabled,choose})}
 </div>;
}
