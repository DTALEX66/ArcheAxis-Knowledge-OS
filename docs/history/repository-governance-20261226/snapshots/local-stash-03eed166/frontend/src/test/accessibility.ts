/**
 * Accessibility audit utilities
 * Provides tools for checking ARIA labels, keyboard navigation, and color contrast
 */

export type AccessibilityIssue = {
  severity: "error" | "warning" | "info";
  element: string;
  issue: string;
  recommendation: string;
};

/**
 * Check for missing ARIA labels on interactive elements
 */
export function auditAriaLabels(container: HTMLElement): AccessibilityIssue[] {
  const issues: AccessibilityIssue[] = [];
  const interactiveSelectors = ["button", "a", "input", "select", "textarea", "[role='button']"];

  interactiveSelectors.forEach((selector) => {
    const elements = container.querySelectorAll(selector);
    elements.forEach((el) => {
      const labelledBy = (el.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean).map(id=>el.ownerDocument.getElementById(id)?.textContent?.trim() ?? "").join("");
      const labels = Array.from((el as HTMLInputElement).labels ?? []).map(label=>label.textContent?.trim()).join("");
      const buttonValue = el.tagName==="INPUT" && ["button","submit","reset"].includes((el as HTMLInputElement).type) ? (el as HTMLInputElement).value : "";
      const hasLabel =
        el.getAttribute("aria-label")?.trim() ||
        labelledBy || labels || buttonValue ||
        el.textContent?.trim() ||
        el.getAttribute("title");

      if (!hasLabel) {
        issues.push({
          severity: "error",
          element: selector,
          issue: "Interactive element missing accessible label",
          recommendation: "Add aria-label or visible text content",
        });
      }
    });
  });

  return issues;
}

/**
 * Check keyboard navigation support
 */
export function auditKeyboardNavigation(container: HTMLElement): AccessibilityIssue[] {
  const issues: AccessibilityIssue[] = [];
  const focusableElements = container.querySelectorAll(
    'button, a, input, select, textarea, [tabindex]:not([tabindex="-1"])'
  );

  focusableElements.forEach((el) => {
    const tabIndex = el.getAttribute("tabindex");
    if (tabIndex && parseInt(tabIndex) > 0) {
      issues.push({
        severity: "warning",
        element: el.tagName.toLowerCase(),
        issue: "Positive tabindex disrupts natural tab order",
        recommendation: "Use tabindex='0' or remove tabindex",
      });
    }

    // Check if element is visible but not focusable
    const style = window.getComputedStyle(el);
    if (style.display !== "none" && style.visibility !== "hidden") {
      const isFocusable = el.getAttribute("tabindex") !== "-1";
      if (!isFocusable && el.tagName !== "INPUT") {
        issues.push({
          severity: "info",
          element: el.tagName.toLowerCase(),
          issue: "Interactive element not in tab order",
          recommendation: "Ensure element is keyboard accessible",
        });
      }
    }
  });

  return issues;
}

/** Solid CSS layers only. Complex paints require a rendered pixel measurement. */
export function auditColorContrast(container: HTMLElement): AccessibilityIssue[] {
  const issues: AccessibilityIssue[] = [];
  const styles = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (el:Element) => {
    if (!styles.has(el)) styles.set(el, window.getComputedStyle(el));
    return styles.get(el)!;
  };
  for (const el of [container,...container.querySelectorAll("*")]) {
    if (el.matches("script,style,template,option,svg *,input[type=hidden]")) continue;
    if (!Array.from(el.childNodes).some(n => n.nodeType===Node.TEXT_NODE && n.textContent?.trim())
        && !el.matches("input:not([type=checkbox],[type=radio]),textarea,select")) continue;
    const layers:CSSStyleDeclaration[]=[];
    let hidden=false;
    for (let node:Element|null=el; node; node=node.parentElement) {
      const style=styleOf(node);
      if (node.hasAttribute("hidden") || style.display==="none" || style.visibility==="hidden" ||
          style.visibility==="collapse" || style.opacity==="0" ||
          (node.matches("details:not([open])") && !node.querySelector(":scope > summary")?.contains(el))) {
        hidden=true;
        break;
      }
      layers.push(style);
    }
    if (hidden) continue;
    const style=layers[0];
    const ratio = compositeContrast(layers);
    const fontSize=parseFloat(style.fontSize);
    const bold=style.fontWeight==="bold" || Number(style.fontWeight)>=700;
    const requiredRatio=fontSize>=24 || (fontSize>=56/3 && bold) ? 3 : 4.5;
    if (ratio===null || ratio<requiredRatio) issues.push({
      severity:"error",
      element:el.tagName.toLowerCase(),
      issue:ratio===null ? "Contrast not evaluated: unresolved paint or background"
        : "Insufficient contrast ratio "+ratio.toFixed(2)+":1 (required "+requiredRatio+":1)",
      recommendation:ratio===null ? "Measure composited colors in the actual browser/theme"
        : "Increase color contrast between text and background",
    });
  }
  return issues;
}

/**
 * Calculate relative luminance
 */
function getLuminance(r: number, g: number, b: number): number {
  const [rs, gs, bs] = [r, g, b].map((c) => {
    c = c / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

type Paint={r:number;g:number;b:number;a:number};
const clear:Paint={r:0,g:0,b:0,a:0};
function over(top:Paint,base:Paint,opacity:number):Paint {
  const below=base.a*(1-top.a);
  const a=top.a+below;
  if (!a) return clear;
  const channel=(k:"r"|"g"|"b")=>(top[k]*top.a+base[k]*below)/a;
  return {r:channel("r"),g:channel("g"),b:channel("b"),a:a*opacity};
}

function compositeContrast(layers:CSSStyleDeclaration[]):number|null {
  let ink=parseColor(layers[0].color);
  let paper=clear;
  if (!ink) return null;
  for (const layer of layers) {
    if ((layer.filter && layer.filter!=="none") || (layer.mixBlendMode && layer.mixBlendMode!=="normal")) return null;
    const opacity=Number(layer.opacity || "1");
    if (!Number.isFinite(opacity) || opacity<0 || opacity>1) return null;
    if (paper.a<1 && layer.backgroundImage && layer.backgroundImage!=="none") return null;
    const base=paper.a===1 ? clear : parseColor(layer.backgroundColor);
    if (!base) return null;
    ink=over(ink,base,opacity);
    paper=over(paper,base,opacity);
  }
  if (paper.a!==1 || ink.a!==1) return null;
  const a=getLuminance(ink.r,ink.g,ink.b), b=getLuminance(paper.r,paper.g,paper.b);
  return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
}

function parseColor(color:string):Paint|null {
  if (color==="transparent") return clear;
  const match=/^(rgba?\(|color\(srgb\s+)([^)]+)\)$/.exec(color.trim());
  if (!match) return null;
  const values=match[2].trim().split(/\s*[,/]\s*|\s+/);
  if (values.length!==3 && values.length!==4) return null;
  const [r,g,b,a=1]=values.map((v,i)=>{
    if (!/^(?:\d+\.?\d*|\.\d+)%?$/.test(v)) return NaN;
    const unit=i===3 ? 1 : 255;
    const n=v.endsWith("%") ? parseFloat(v)/100 : Number(v)/(i===3 || match[1].startsWith("color") ? 1 : 255);
    return n>=0 && n<=1 ? n*unit : NaN;
  });
  return [r,g,b,a].every(Number.isFinite) ? {r,g,b,a} : null;
}

/**
 * Run scoped DOM checks. These do not establish full WCAG or installed-runtime qualification.
 */
export function runAccessibilityAudit(container: HTMLElement): {
  errors: AccessibilityIssue[];
  warnings: AccessibilityIssue[];
  info: AccessibilityIssue[];
} {
  const allIssues = [
    ...auditAriaLabels(container),
    ...auditKeyboardNavigation(container),
    ...auditColorContrast(container),
  ];

  return {
    errors: allIssues.filter((i) => i.severity === "error"),
    warnings: allIssues.filter((i) => i.severity === "warning"),
    info: allIssues.filter((i) => i.severity === "info"),
  };
}
