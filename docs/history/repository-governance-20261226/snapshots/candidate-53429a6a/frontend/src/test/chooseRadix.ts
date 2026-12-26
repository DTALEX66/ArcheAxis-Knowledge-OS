import {fireEvent,screen,waitFor} from "@testing-library/react";
import {expect} from "vitest";

/** Select through the real listbox, never the hidden form bubble. */
export async function chooseRadix(trigger:HTMLElement,label:string){
 trigger.focus();
 fireEvent.keyDown(trigger,{key:"ArrowDown"});
 const option=await screen.findByRole("option",{name:label});
 option.focus();fireEvent.keyDown(option,{key:"Enter"});
 await waitFor(()=>expect(trigger).toHaveAttribute("aria-expanded","false"));
 await waitFor(()=>expect(trigger).toHaveTextContent(label));
}
