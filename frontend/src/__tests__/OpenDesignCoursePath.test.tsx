import { cleanup, render, screen, fireEvent, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { OpenDesignCoursePath } from "../design-system/OpenDesignCoursePath";
afterEach(cleanup);
it("uses one inline return, no third-level navigation, and a visible exact fixed-version label",()=>{
 const goBack=vi.fn();
 render(<OpenDesignCoursePath parent="当前材料" current="课堂" detail="材料 V1" onReturn={goBack}/>);
 const group=screen.getByRole("group",{name:"课堂位置"});
 expect(screen.queryByRole("navigation")).toBeNull();
 expect(group.querySelector("[data-slot=breadcrumb-separator]")).toBeNull();
 expect(group.querySelector(".aaos-inline-task-context")).not.toBeNull();
 expect(within(group).getByText("课堂")).toBeVisible();
 expect(within(group).getByText("材料 V1")).toBeVisible();
 expect(within(group).queryByText("学习库")).toBeNull();
 expect(within(group).getAllByRole("button")).toHaveLength(1);
 fireEvent.click(within(group).getByRole("button",{name:"当前材料"}));expect(goBack).toHaveBeenCalledTimes(1);
 expect(group.querySelector("a[href]")).toBeNull();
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
 const group=screen.getByRole("group",{name:"课堂位置"});
 expect(screen.queryByRole("navigation")).toBeNull();
 expect(within(group).getAllByRole("button")).toHaveLength(2);
 expect(ref.current).toBe(within(group).getByRole("button",{name:"返回课程目录"}));
 fireEvent.click(ref.current!);expect(course).not.toHaveBeenCalled();
 fireEvent.click(within(group).getByRole("button",{name:"返回学习库"}));expect(library).toHaveBeenCalledTimes(1);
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
