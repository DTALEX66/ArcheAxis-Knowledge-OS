import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { OpenMaicMoreBelow } from "../components/OpenMaicMoreBelow";

it("scrolls the clipping lesson host, releases the action at the bottom, and handles resizing", async () => {
  const { container, unmount } = render(<div style={{overflowY:"auto"}}>
    <section tabIndex={-1}><OpenMaicMoreBelow /></section>
  </div>);
  const host = container.firstElementChild as HTMLElement;
  const stage = host.firstElementChild as HTMLElement;
  const scroll = vi.fn();
  Object.defineProperties(host, {
    scrollBy: {value: scroll}, scrollHeight:{value:1600}, clientHeight:{value:400},
  });
  host.getBoundingClientRect = () => new DOMRect(0, 0, 800, 400);
  stage.getBoundingClientRect = () => new DOMRect(0, 0, 800, 1600);
  fireEvent.resize(window);
  const cue = await screen.findByRole("button", {name:"继续查看下方内容"});
  cue.focus();
  fireEvent.click(cue);
  expect(scroll).toHaveBeenCalledWith(0,320);
  stage.getBoundingClientRect = () => new DOMRect(0,-1200,800,1600);
  fireEvent.scroll(host);
  await waitFor(() => expect(cue).not.toBeInTheDocument());
  expect(stage).toHaveFocus();
  stage.getBoundingClientRect = () => new DOMRect(0,0,800,408);
  fireEvent.resize(window);
  expect(screen.queryByRole("button")).toBeNull();
  unmount();
});
