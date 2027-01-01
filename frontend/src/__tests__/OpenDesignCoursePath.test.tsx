import { cleanup, render, screen, fireEvent, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OpenDesignCoursePath } from "../design-system/OpenDesignCoursePath";
afterEach(cleanup);
it("uses actual OpenDesign slots, a single current location, exact fixed-version label and a real guarded button",()=>{
 const goBack=vi.fn();
 render(<OpenDesignCoursePath parent="当前材料" current="课堂" detail="材料 V1" onReturn={goBack}/>);
 const nav=screen.getByRole("navigation",{name:"课堂位置"});
 expect(nav.getAttribute("data-odui-component")).toBe("breadcrumb");
 expect(nav.querySelectorAll("[data-slot=breadcrumb-item]")).toHaveLength(3);
 expect(nav.querySelectorAll("[data-slot=breadcrumb-separator][aria-hidden=true]")).toHaveLength(2);
 const current=nav.querySelector("[aria-current=page]");
 expect(current?.textContent).toBe("课堂材料 V1");
 expect(current?.getAttribute("aria-disabled")).toBe("true");
 fireEvent.click(within(nav).getByRole("button",{name:"当前材料"}));expect(goBack).toHaveBeenCalledTimes(1);
 expect(nav.querySelector("a[href]")).toBeNull();
});
it("cannot bypass the host's unsaved or busy return fence",()=>{
 const goBack=vi.fn();const {rerender}=render(<OpenDesignCoursePath parent="课程目录" current="当前课堂" onReturn={goBack} disabled/>);
 const b=screen.getByRole("button",{name:"课程目录"}) as HTMLButtonElement;
 expect(b.disabled).toBe(true);fireEvent.click(b);expect(goBack).not.toHaveBeenCalled();
 rerender(<OpenDesignCoursePath parent="课程目录" current="当前课堂" onReturn={goBack}/>);
 fireEvent.click(screen.getByRole("button",{name:"课程目录"}));expect(goBack).toHaveBeenCalledTimes(1);
});
it("keeps separate library and course returns with one focused guarded course control",()=>{
 const library=vi.fn(),course=vi.fn(),ref={current:null as HTMLButtonElement|null};
 const {rerender}=render(<OpenDesignCoursePath parent="课程目录" parentLabel="返回课程目录" parentRef={ref} current="当前课堂" onReturn={course} returnToLibrary={library} disabled/>);
 const nav=screen.getByRole("navigation",{name:"课堂位置"});
 expect(within(nav).getAllByRole("button")).toHaveLength(2);
 expect(ref.current).toBe(within(nav).getByRole("button",{name:"返回课程目录"}));
 fireEvent.click(ref.current!);expect(course).not.toHaveBeenCalled();
 fireEvent.click(within(nav).getByRole("button",{name:"返回学习库"}));expect(library).toHaveBeenCalledTimes(1);
 rerender(<OpenDesignCoursePath parent="课程目录" parentLabel="返回课程目录" parentRef={ref} current="当前课堂" onReturn={course} returnToLibrary={library}/>);
 fireEvent.click(ref.current!);expect(course).toHaveBeenCalledTimes(1);expect(library).toHaveBeenCalledTimes(1);
});

it("returns from a resource position through the visible classroom path and honors pending work",()=>{
 const resources=vi.fn(),course=vi.fn();
 const path=<OpenDesignCoursePath parent="继续学习" current="外部课程" onReturn={course} returnToResources={resources}/>;
 const {rerender}=render(<OpenDesignCoursePath parent="继续学习" current="外部课程" onReturn={course} returnToResources={resources} disabled/>);
 const button=screen.getByRole("button",{name:"返回我的资源"});
 expect(button).toBeDisabled();
 fireEvent.click(button);expect(resources).not.toHaveBeenCalled();
 rerender(path);
 expect(screen.queryByRole("button",{name:"返回学习库"})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"返回我的资源"}));
 expect(resources).toHaveBeenCalledOnce();expect(course).not.toHaveBeenCalled();
});
