// Only skip complete leading wiki templates. A preview is one exact span of the
// original text, never a parsed/reassembled sentence or a replacement citation.
export function wikipediaLead(text:string, locator:string|null|undefined, url?:string) {
  const revision=/^pageid=[1-9]\d*;revid=([1-9]\d*);section=0$/.exec(locator??"")?.[1];
  if (!revision || url!=="https://en.wikipedia.org/w/index.php?oldid="+revision) return;
  let i=0;
  while (i<text.length && /\s/.test(text[i])) i++;
  if (!text.startsWith("{{",i)) return;
  while (text.startsWith("{{",i)) {
    let depth=0;
    do {
      if (i>=text.length || text.startsWith("{{{",i)) return;
      if (text.startsWith("{{",i)) {depth++;i+=2;}
      else if (text.startsWith("}}",i)) {depth--;i+=2;}
      else if (/[<>{}]/.test(text[i])) return;
      else i++;
    } while (depth);
    const separator=i;
    while (i<text.length && /\s/.test(text[i])) i++;
    if (!text.startsWith("{{",i) && !/[\r\n]/.test(text.slice(separator,i))) return;
  }
  // If a line, tag or template interrupts the prose, never splice across it.
  const lead=text.slice(i).split(/[\r\n<>{}]/,1)[0].trimEnd();
  if (lead.length>320 || !/^(?:'{2,5})?[\p{L}\p{N}]/u.test(lead) || !/[.?!。？！]["”’')]*$/u.test(lead)) return;
  return lead;
}
