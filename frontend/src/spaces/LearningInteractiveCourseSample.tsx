import { useEffect, useId, useRef, useState } from "react";
import "./learning-interactive-course-sample.css";

const baseline = { length: 1, gravity: 9.81, mass: 1 };
const duration = 8;
const rows = [
  { id: "length", label: "摆长", unit: "m", min: .25, max: 2, step: .05 },
  { id: "gravity", label: "重力加速度", unit: "m/s²", min: 1.81, max: 19.81, step: .1 },
  { id: "mass", label: "摆球质量", unit: "kg", min: .25, max: 3, step: .25 },
] as const;
const questions = [
  { question: "若重力和质量不变，把摆长变为 4 倍，周期如何变化？", options: ["不变", "变为 2 倍", "变为 4 倍"], correct: 1,
    explanation: "周期与摆长的平方根成正比。把摆长从 0.50 m 调到 2.00 m，只改变摆长，周期会变为两倍。" },
  { question: "只把摆球质量增为两倍，摆长和重力不变，周期如何变化？", options: ["变长", "变短", "不变"], correct: 2,
    explanation: "理想小角度单摆的周期 T = 2π√(L/g)，公式里没有质量。只改变质量，当前曲线与基准重合。" },
] as const;

export const pendulumPeriod = (length: number, gravity: number) => 2 * Math.PI * Math.sqrt(length / gravity);
const initialPeriod = pendulumPeriod(baseline.length, baseline.gravity);
const axis = (time: number, period: number) => 91 - 62 * Math.cos(2 * Math.PI * time / period);
const chartX = (time: number) => 44 + 407 * time / duration;
const curve = (period: number) => Array.from({ length: 201 }, (_, i) => {
  const time = duration * i / 200;
  return (i ? "L" : "M") + chartX(time).toFixed(2) + " " + axis(time, period).toFixed(2);
}).join(" ");
const baselineCurve = curve(initialPeriod);

function QuizQuestion({ index, onResult, solved }: { index: number; onResult: (correct: boolean) => void; solved: boolean }) {
  const item = questions[index];
  const name = useId();
  const first = useRef<HTMLInputElement>(null);
  const [choice, setChoice] = useState<number>();
  const [verdict, setVerdict] = useState<"wrong" | "right" | "empty">();
  function verify() {
    if (choice === undefined) { setVerdict("empty"); first.current?.focus(); return; }
    const correct = choice === item.correct;
    setVerdict(correct ? "right" : "wrong");
    onResult(correct);
  }
  return <div className="aaos-pendulum-question">
    <fieldset>
      <legend>{index + 1}．{item.question}</legend>
      {item.options.map((option, i) => <label key={option}><input ref={i === 0 ? first : undefined} name={name}
        type="radio" checked={i === choice} onChange={() => { setChoice(i); setVerdict(undefined); if (solved) onResult(false); }} />{option}</label>)}
    </fieldset>
    <div className="aaos-pendulum-actions">
      <button type="button" onClick={verify}>检验第 {index + 1} 题</button>
      {(verdict === "right" || verdict === "wrong") && <button type="button" onClick={() => {
        setChoice(undefined); setVerdict(undefined); onResult(false); first.current?.focus();
      }}>重做第 {index + 1} 题</button>}
    </div>
    <p role="status" data-result={verdict}>{verdict === "empty" ? "先选一个答案。" : verdict
      ? (verdict === "right" ? "答对了。" : "还不对。") + item.explanation : null}</p>
  </div>;
}

export function LearningInteractiveCourseSample() {
  const [lesson, setLesson] = useState<"lab" | "quiz">("lab");
  const [settings, setSettings] = useState(baseline);
  const [play, setPlay] = useState(false);
  const [time, setTime] = useState(0);
  const [answers, setAnswers] = useState([false, false]);
  const heading = useRef<HTMLHeadingElement>(null);
  const didNavigate = useRef(false);
  const position = useRef(0);
  useEffect(() => { if (didNavigate.current) heading.current?.focus(); }, [lesson]);
  useEffect(() => {
    if (!play) return;
    let frame: number, last: number | undefined;
    function animate(ms: number) {
      if (last !== undefined) {
        position.current = Math.min(duration, position.current + (ms - last) / 1000);
        setTime(position.current);
      }
      last = ms;
      if (position.current < duration) frame = requestAnimationFrame(animate);
      else setPlay(false);
    }
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [play]);
  function rewind() { position.current = 0; setTime(0); }
  function go(to: typeof lesson) { if (lesson !== to) { didNavigate.current = true; setPlay(false); setLesson(to); } }
  const period = pendulumPeriod(settings.length, settings.gravity);
  const r = 80 + 34 * settings.length;
  const amplitude = Math.PI / 18;
  const angle = amplitude * Math.cos(2 * Math.PI * time / period);
  const x = 185 + r * Math.sin(angle), y = 26 + r * Math.cos(angle);
  const id = useId();
  const solved = answers.filter(Boolean).length;
  const difference = period - initialPeriod;
  const summary = settings.length === 1 && settings.gravity === 9.81
    ? settings.mass === 1 ? "当前为基准：2.01 秒" : "仅改变质量：周期不变（与基准重合）"
    : Math.abs(difference) < .005 ? "与基准之差不足 0.005 秒"
    : "比基准（2.01 秒）" + (difference > 0 ? "长 " : "短 ") + Math.abs(difference).toFixed(2) + " 秒";
  return <section className="aaos-interactive-course-sample" aria-label="单摆互动样课">
    <div className="aaos-pendulum-header">
      <div><small>内置互动样课 · 物理实验</small><h2>哪些变量会改变单摆周期？</h2></div>
      <span>本次练习不计入学习记录</span>
    </div>
    <nav className="aaos-pendulum-lessons" aria-label="单摆样课课程目录">
      <button type="button" aria-current={lesson === "lab" ? "step" : undefined} onClick={() => go("lab")}>01 单摆实验</button>
      <button type="button" aria-current={lesson === "quiz" ? "step" : undefined} onClick={() => go("quiz")}>02 验证结论</button>
    </nav>
    <h3 ref={heading} tabIndex={-1}>{lesson === "lab" ? "一次只改变一个变量" : "用实验解释你的判断"}</h3>
    <div hidden={lesson !== "lab"}>
      <div className="aaos-pendulum-stage">
        <figure><figcaption>装置示意与实时动画</figcaption>
          <svg role="img" aria-label="单摆的固定支点、摆球和虚线平衡位置" viewBox="0 0 370 213">
            <path className="aaos-pendulum-grid" d="M142 26h86m-61 0 6-11m7 11 6-11m7 11 6-11m7 11 6-11"/>
            <path className="aaos-pendulum-dashed" d="M185 26v171"/>
            <line className="aaos-pendulum-ink" x1="185" y1="26" x2={x} y2={y}/>
            <circle className="aaos-pendulum-dot" cx="185" cy="26" r="4"/>
            <circle className="aaos-pendulum-dot" data-testid="pendulum-bob" cx={x} cy={y} r={7 + 3 * Math.sqrt(settings.mass)}/>
            <text x="235" y="28">固定支点</text><text x="195" y="194">平衡线</text><text x="14" y="194">初始摆角 10°</text>
          </svg>
        </figure>
        <figure><figcaption><span>摆角随时间变化 · 实线当前／虚线基准</span><output aria-label="当前周期">{period.toFixed(2)} 秒</output></figcaption>
          <svg role="img" aria-label="模型计算的摆角曲线：当前和基准同轴比较" viewBox="0 0 470 195">
            <path className="aaos-pendulum-grid" d="M44 29H451M44 91H451M44 153H451M44 29V153M146 29V153M248 29V153M349 29V153M451 29V153"/>
            <path className="aaos-pendulum-dashed" d={baselineCurve}/><path className="aaos-pendulum-ink" d={curve(period)}/>
            <circle className="aaos-pendulum-dot" cx={chartX(time)} cy={axis(time, period)} r="4"/>
            <text x="4" y="33">+10°</text><text x="20" y="95">0°</text><text x="5" y="157">−10°</text>
            <text x="41" y="174">0</text><text x="141" y="174">2</text><text x="242" y="174">4</text><text x="343" y="174">6</text><text x="426" y="174">8 秒</text>
          </svg>
        </figure>
      </div>
      <div className="aaos-pendulum-controls">
        <div className="aaos-pendulum-control-header">
          <p role="status">{summary}</p>
          <div className="aaos-pendulum-actions"><button type="button" className="aaos-pendulum-primary" onClick={() => {
            if (position.current >= duration) rewind(); setPlay(!play);
          }}>{play ? "暂停" : "播放"}</button>
          <button type="button" onClick={() => { setPlay(false); setSettings(baseline); rewind(); }}>重置实验</button></div>
        </div>
        <div className="aaos-pendulum-sliders">{rows.map(row => {
          const input = id + "-" + row.id;
          const value = settings[row.id].toFixed(2) + " " + row.unit;
          return <div key={row.id}><div><label htmlFor={input}>{row.label}</label><span>{value}</span></div>
            <input id={input} type="range" min={row.min} max={row.max} step={row.step} value={settings[row.id]}
              aria-valuetext={value} onChange={event => { setPlay(false); rewind(); setSettings({ ...settings, [row.id]: Number(event.target.value) }); }}/></div>;
        })}</div>
        <details><summary>查看模型与公式</summary><p>周期是摆球完成一次往返的时间。小角度近似 T = 2π√(L/g)，假定无空气阻力、轻绳不可伸长。质量不在周期公式中；结论不应外推至大摆角。曲线来自模型计算，不是测量数据。</p></details>
      </div>
      <p><button type="button" onClick={() => go("quiz")}>完成比较，去验证 →</button></p>
    </div>
    <div hidden={lesson !== "quiz"} className="aaos-pendulum-practice">
      <p>本次 {solved} / 2 题已答对。可重做，不记录成绩。</p>
      {questions.map((question, index) => <QuizQuestion key={question.question} index={index} solved={answers[index]}
        onResult={correct => setAnswers(previous => previous.map((value, i) => i === index ? correct : value))}/>)}
      <p><button type="button" onClick={() => go("lab")}>← 回到实验（保留参数）</button></p>
    </div>
  </section>;
}
