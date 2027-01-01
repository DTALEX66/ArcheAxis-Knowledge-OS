import { GUIDE_TASKS, guideTask } from "./guideTasks";

export const FIRST_USE_GUIDE_STORAGE_KEY = "archeaxis.first-use-guide.v1";
export const OPEN_GUIDE_EVENT = "archeaxis-open-first-use-guide";
export type GuideEntry = "context" | "center" | "welcome" | "resume" | "reference";
export function requestFirstUseGuide(entry: GuideEntry = "resume") {
  window.dispatchEvent(new CustomEvent(OPEN_GUIDE_EVENT, { detail: entry }));
}
export const PRACTICE_STEPS = ["new", "open", "source", "edit", "save", "verify", "result"] as const;
export type PracticeStep = typeof PRACTICE_STEPS[number];
export const RESUME_PRACTICE_EVENT = "archeaxis-resume-guide-practice";
export type PracticeVisit = {
  start: PracticeStep;
  onProgress: (step: PracticeStep) => void;
};
export type GuideProgress = {
  version: 1;
  shown: boolean;
  current: number;
  completed: string[];
  seen: string[];
  manual: string[];
  skipped: string[];
  topic?: string;
  resume?: "topic" | "practice" | "tour" | "reference";
  practice?: PracticeStep;
  tour?: number;
};
export function emptyProgress(): GuideProgress {
  return { version:1, shown:false, current:0, completed:[], seen:[], manual:[], skipped:[] };
}

// Add fields to the existing v1 record. Old manual checkmarks retain their original meaning.
export function readProgress(reference: readonly {id:string}[]): GuideProgress {
  try {
    const raw = JSON.parse(localStorage.getItem(FIRST_USE_GUIDE_STORAGE_KEY) ?? "null") as Partial<GuideProgress> | null;
    if (!raw || raw.version !== 1 || typeof raw.shown !== "boolean" || !Number.isInteger(raw.current)
      || !Array.isArray(raw.completed)) return emptyProgress();
    const known = (values?: string[], source: readonly {id:string}[] = GUIDE_TASKS) =>
      source.filter(item => Array.isArray(values) && values.includes(item.id)).map(item => item.id);
    const current = Math.max(0, Math.min(reference.length - 1, raw.current!));
    const completed = known(raw.completed, reference);
    const topic = guideTask(raw.topic)?.id;
    const practice = PRACTICE_STEPS.find(value => value === raw.practice);
    const tour = [0,1,2].find(value => value === raw.tour);
    const manual = known(raw.manual);
    const resume = raw.resume === "topic" && topic ? "topic" : raw.resume === "practice" && practice ? "practice"
      : raw.resume === "tour" && tour !== undefined ? "tour" : raw.resume === "reference" ||
        (!raw.resume && !raw.seen && (current || completed.length)) ? "reference" : undefined;
    return { version:1, shown:raw.shown, current, completed, topic, practice, tour, resume,
      seen:known(raw.seen), manual, skipped:known(raw.skipped).filter(id => !manual.includes(id)) };
  } catch { return emptyProgress(); }
}
export function recordTopic(progress: GuideProgress, id: string, action: "seen" | "manual" | "skipped"): GuideProgress {
  const without = (ids: string[]) => ids.filter(item => item !== id);
  const checked = action === "manual" && !progress.manual.includes(id);
  const skipped = action === "skipped" && !progress.skipped.includes(id);
  return {
    ...progress, topic:id, resume:skipped || checked ? undefined : "topic",
    seen:progress.seen.includes(id) ? progress.seen : [...progress.seen, id],
    manual:action === "seen" ? progress.manual : checked ? [...progress.manual, id] : without(progress.manual),
    skipped:action === "seen" ? progress.skipped : skipped ? [...progress.skipped, id] : without(progress.skipped),
  };
}
