/*
 * SPDX-License-Identifier: Apache-2.0
 * Derived from nexu-io/open-design-ui src/breadcrumb.tsx, Git blob
 * dbfc67e49f4db2e2f21899ca1670ebcb835a8a24, npm version 0.3.0.
 * Modified: select five composable primitives; local simple class join for an
 * AAOS CSS-token host without Tailwind; no new routing or data state.
 * Chevron from upstream includes Remix Icon attribution, see public notices.
 */
import { createContext, forwardRef, useContext, type HTMLAttributes, type LiHTMLAttributes,
  type OlHTMLAttributes, type ReactNode } from "react";
function cn(...values: Array<string | undefined>) {
  return values.filter(Boolean).join(" ");
}

function ChevronRightIcon() {
  return (
    <svg
      className="size-4 shrink-0"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M13.1717 12.0007L8.22192 7.05093L9.63614 5.63672L16.0001 12.0007L9.63614 18.3646L8.22192 16.9504L13.1717 12.0007Z" />
    </svg>
  );
}

const DEFAULT_BREADCRUMB_SEPARATOR = <ChevronRightIcon />;

const BreadcrumbSeparatorContext = createContext<ReactNode>(DEFAULT_BREADCRUMB_SEPARATOR);

export interface BreadcrumbProps extends HTMLAttributes<HTMLElement> {
  /** Default separator rendered by `BreadcrumbSeparator` when it has no children. */
  separator?: ReactNode;
}

export const Breadcrumb = forwardRef<HTMLElement, BreadcrumbProps>(
  ({ separator = DEFAULT_BREADCRUMB_SEPARATOR, className, children, ...props }, ref) => {
    return (
      <BreadcrumbSeparatorContext.Provider value={separator}>
        <nav
          ref={ref}
          aria-label="Breadcrumb"
          className={cn("font-sans", className)}
          data-slot="breadcrumb"
          {...props}
          data-odui-component="breadcrumb"
        >
          {children}
        </nav>
      </BreadcrumbSeparatorContext.Provider>
    );
  },
);
Breadcrumb.displayName = "Breadcrumb";

export type BreadcrumbListProps = OlHTMLAttributes<HTMLOListElement>;

export const BreadcrumbList = forwardRef<HTMLOListElement, BreadcrumbListProps>(
  ({ className, ...props }, ref) => {
    return (
      <ol
        ref={ref}
        className={cn(
          "m-0 p-0 list-none flex flex-wrap items-center gap-x-2 gap-y-1",
          "font-sans text-step-13 font-normal text-text-2 break-words",
          className,
        )}
        data-slot="breadcrumb-list"
        {...props}
      />
    );
  },
);
BreadcrumbList.displayName = "BreadcrumbList";

export type BreadcrumbItemProps = LiHTMLAttributes<HTMLLIElement>;

export const BreadcrumbItem = forwardRef<HTMLLIElement, BreadcrumbItemProps>(
  ({ className, ...props }, ref) => {
    return (
      <li
        ref={ref}
        className={cn("inline-flex items-center gap-1.5", className)}
        data-slot="breadcrumb-item"
        {...props}
      />
    );
  },
);
BreadcrumbItem.displayName = "BreadcrumbItem";

export type BreadcrumbPageProps = HTMLAttributes<HTMLSpanElement>;

export const BreadcrumbPage = forwardRef<HTMLSpanElement, BreadcrumbPageProps>(
  ({ className, ...props }, ref) => {
    return (
      <span
        ref={ref}
        role="link"
        aria-disabled="true"
        aria-current="page"
        className={cn("inline-flex items-center gap-1.5 font-medium text-text-0", className)}
        data-slot="breadcrumb-page"
        {...props}
      />
    );
  },
);
BreadcrumbPage.displayName = "BreadcrumbPage";

export type BreadcrumbSeparatorProps = LiHTMLAttributes<HTMLLIElement>;

export const BreadcrumbSeparator = forwardRef<HTMLLIElement, BreadcrumbSeparatorProps>(
  ({ children, className, ...props }, ref) => {
    const contextSeparator = useContext(BreadcrumbSeparatorContext);

    return (
      <li
        ref={ref}
        role="presentation"
        aria-hidden="true"
        className={cn(
          "inline-flex items-center select-none text-text-muted [&>svg]:size-4",
          className,
        )}
        data-slot="breadcrumb-separator"
        {...props}
      >
        {children ?? contextSeparator}
      </li>
    );
  },
);
BreadcrumbSeparator.displayName = "BreadcrumbSeparator";
