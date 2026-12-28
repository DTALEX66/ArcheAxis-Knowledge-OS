import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ApiError } from "../api/client";
import { queryResources, readResourceScope, sameScope, type ResourcePage, type ResourceScope } from "../api/personalResources";
import { originalDirectoryQuery, verifyOriginalDirectoryPage } from "../presentation/originalDirectory";
import { failureMessage } from "../presentation/labels";

type Window = { page: ResourcePage; index: number; cursors: (string | null)[]; query: string };
type DirectoryFailure = { message: string; origin: unknown; missing: boolean };
const reason = (error: unknown): DirectoryFailure => ({
  message: failureMessage(error), origin: error, missing: (error as {status?: number} | null)?.status === 404,
});

/** Professional original directory on the same authorized catalogue as 我的资源.
 * Only one response window is shown. Cursor history has no copies of raw records. */
export function useOriginalDirectory(active: boolean, search: string) {
  const query = search.trim();
  const [window, setWindow] = useState<Window>();
  const [error, setError] = useState<DirectoryFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [context, setContext] = useState<ResourceScope>();
  const latest = useRef<Window>();
  const scope = useRef<ResourceScope>();
  const epoch = useRef(0);
  const running = useRef(false);
  const criteria = useRef({ active, query });

  const load = useCallback(async (index: number, cursors: (string|null)[], replace: boolean) => {
    const request = criteria.current;
    if (!request.active || (running.current && !replace)) return;
    const ticket = ++epoch.current;
    const valid = () => ticket === epoch.current && criteria.current.active && criteria.current.query === request.query;
    running.current = true;
    setBusy(true);
    setError(null);
    let checked: ResourceScope | undefined;
    try {
      const current = await readResourceScope();
      if (!valid()) return;
      checked = current;
      if (scope.current && !sameScope(scope.current, current)) {
        latest.current = undefined;
        setWindow(undefined);
        index = 0;
        cursors = [null];
      }
      scope.current = current;
      setContext(current);
      const previous = latest.current;
      const next = verifyOriginalDirectoryPage(await queryResources(current, originalDirectoryQuery(request.query, cursors[index])), index);
      if (!valid()) return;
      const after = await readResourceScope();
      if (!valid()) return;
      if (!sameScope(current, after)) {
        scope.current = after;
        setContext(after);
        throw new ApiError(409, "工作区已变化，请刷新原件目录。", "incompatible");
      }
      if (next.next_cursor !== null && cursors.slice(0,index+1).includes(next.next_cursor))
        throw new ApiError(409, "目录游标重复，请刷新后重新分页。", "incompatible");
      if (index > 0 && previous && (next.total !== previous.page.total || next.revision !== previous.page.revision))
        throw new ApiError(409, "目录内容已变化，请刷新后重新分页。", "incompatible");
      const accepted = { page: next, index, cursors, query: request.query };
      latest.current = accepted;
      setWindow(accepted);
    } catch (cause) {
      if (!valid()) return;
      // A pre-request scope is not a failure receipt. Recheck the actual scope
      // after any non-authorization error, including uncertain cursor failures.
      // If this fails, neither old rows nor a previously checked source detail
      // may be exposed as current. Ordinary same-scope outages retain the
      // exact checked original and the disabled, explicitly stale directory.
      const status = (cause as {status?: number} | null)?.status;
      let rechecked: ResourceScope | undefined;
      if (checked && ![401,403].includes(status ?? 0)) {
        try {
          rechecked = await readResourceScope();
        } catch {
          // Unknown is not evidence of the old workspace or current permission.
        }
      }
      if (!valid()) return;
      if (rechecked) {
        scope.current = rechecked;
        setContext(rechecked);
      } else {
        setContext(undefined);
      }
      const retain = !!rechecked && !!latest.current && latest.current.query === request.query &&
        sameScope(latest.current.page, rechecked) && ![401,403,404,409,422].includes(status ?? 0);
      if (!retain) {
        latest.current = undefined;
        setWindow(undefined);
      }
      setError(reason(cause));
    } finally {
      if (valid()) { running.current = false; setBusy(false); }
    }
  }, []);

  useLayoutEffect(() => {
    criteria.current = { active, query };
    // A changed query is a new server snapshot, not a filter over the stale window.
    if (!active || latest.current?.query !== query) {
      latest.current = undefined;
      setWindow(undefined);
    }
    if (active) void load(0, [null], true);
    return () => { ++epoch.current; running.current = false; };
  }, [active, query, load]);

  const visible = active && window?.query === query ? window : undefined;
  return {
    page: visible?.page,
    index: visible?.index ?? 0,
    context,
    error, busy,
    refresh: () => void load(0, [null], true),
    previous: () => {
      const state = latest.current;
      if (state && state.index > 0 && !error) void load(state.index-1, state.cursors, false);
    },
    next: () => {
      const state = latest.current;
      if (state?.page.next_cursor && !error) void load(state.index+1,
        [...state.cursors.slice(0,state.index+1),state.page.next_cursor],false);
    },
  };
}
