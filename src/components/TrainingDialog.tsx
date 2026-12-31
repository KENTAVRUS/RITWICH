import { useEffect, useRef, useState } from "react";
import { lessons, rosariaLinks, type LessonId, type TrainingProgress } from "../lib/training";
import { openExternalUrl } from "../lib/platform";
import { Glyph } from "./Glyph";
import "./TrainingDialog.css";

const paths = {
  list: "M8 6h13M8 12h13M8 18h13M3 6h.4M3 12h.4M3 18h.4",
  next: "M4 12h16m-6-6 6 6-6 6",
  back: "M20 12H4m6-6-6 6 6 6",
  play: "M6 4v16l13-8Z",
  pause: "M8 5v14M16 5v14",
  expand: "M3 10V3h7M14 3h7v7M3 14v7h7m4 0h7v-7",
  collapse: "M3 9h6V3M21 9h-6V3M3 15h6v6m12-6h-6v6",
  external: "M5 19 19 5M6 5h13v13",
};

function Icon({ name }: { name: keyof typeof paths }) {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name]} />
  </svg>;
}

function Telegram() {
  return <svg className="rw-tg" width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
    <circle cx="18" cy="18" r="18" fill="#229ED9" />
    <path fill="#fff" d="M8.2 17.4 26 10.5c1.2-.5 1.8.1 1.5 1.5l-3.1 14.3c-.2 1.1-.9 1.4-1.9.8l-6-4.4c-.9-.7-.6-1.2.1-1.9l7-6.3c.4-.4.1-.6-.4-.3l-9.6 6.1c-.6.4-1.1.5-1.9.2l-3.6-1.1c-1.6-.5-1.3-1.4.1-2Z"/>
  </svg>;
}

function Credits() {
  const [failed, setFailed] = useState("");
  return <div className="rw-credits">
    <div className="rw-credits-brand"><img src="/RITWICH.svg" width="62" height="62" alt="" /></div>
    <h2 id="training-title">Обучение завершено</h2>
    <p>Приложение разработано <strong>ROSARIA™</strong></p>
    <div className="rw-credits-links">
      {rosariaLinks.map(link => (
        <a key={link.handle} href={link.url} target="_blank" rel="noopener noreferrer"
          onClick={event => {
            event.preventDefault();
            setFailed("");
            void openExternalUrl(link.url).catch(() => setFailed(link.handle));
          }}>
          <Telegram />
          <span><strong>{link.title}</strong><small>{link.handle}</small></span>
          <Icon name="external" />
        </a>
      ))}
    </div>
    {failed && <p role="alert">Не удалось открыть браузер. Найди {failed} в Telegram.</p>}
    <p className="rw-revisit">Повторить уроки можно в разделе «Настройки» → «Обучение».</p>
  </div>;
}

const time = (seconds: number) => "0:" + String(Math.floor(seconds)).padStart(2, "0");

function Recording({ id, label }: { id: LessonId; label: string }) {
  const player = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const video = player.current!;
    const controller = new AbortController();
    let url: string | undefined;
    // Load only this bundled clip. Blob URLs support seeking even without HTTP ranges.
    async function load() {
      const response = await fetch("/training/" + id + ".webm", { signal: controller.signal });
      if (!response.ok) throw new Error("Missing recording");
      const data = await response.arrayBuffer();
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(new Blob([data], { type: "video/webm" }));
      video.src = url;
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        void video.play().catch(() => {});
      }
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => {
      controller.abort();
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, retry]);

  function play(restart = false) {
    const video = player.current!;
    if (restart) video.currentTime = 0;
    if (video.paused || restart) void video.play().catch(() => setFailed(true));
    else video.pause();
  }

  return <div className="rw-recording" data-expanded={expanded} onKeyDown={event => {
    if (expanded && event.key === "Escape") { event.stopPropagation(); setExpanded(false); }
  }}>
    <video ref={player} muted playsInline loop aria-label={label} hidden={failed}
      onLoadedMetadata={event => setDuration(event.currentTarget.duration)}
      onTimeUpdate={event => setPosition(event.currentTarget.currentTime)}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
      onError={() => setFailed(true)} />
    {failed ? <div className="rw-training-row" role="alert">Не удалось открыть ролик.
      <button onClick={() => { setExpanded(false); setFailed(false); setRetry(value => value + 1); }}>Повторить</button>
    </div> : <div className="rw-training-row rw-playback">
      <button disabled={!duration} aria-label={playing ? "Пауза" : "Воспроизвести"} onClick={() => play()}>
        <Icon name={playing ? "pause" : "play"} />
      </button>
      <input type="range" min="0" max={duration || 1} step="0.01" value={position}
        aria-label="Позиция видео" onChange={event => {
          player.current!.currentTime = event.target.valueAsNumber;
          setPosition(event.target.valueAsNumber);
        }} />
      <time>{time(position)} / {time(duration)}</time>
      <button disabled={!duration} aria-label="Повторить ролик" onClick={() => play(true)}><Glyph name="refresh" /></button>
      <button aria-label={expanded ? "Уменьшить запись" : "Увеличить запись"} onClick={() => setExpanded(!expanded)}>
        <Icon name={expanded ? "collapse" : "expand"} />
      </button>
    </div>}
  </div>;
}

type TrainingProps = {
  progress: TrainingProgress;
  onChange: (progress: TrainingProgress) => void;
  onClose: () => void;
  saveError: boolean;
};

export function TrainingOptions({ hidden, onChange }: { hidden: boolean; onChange: (value: boolean) => void }) {
  return <>
    <label className="rw-appearance">Скрыть обучение
      <input type="checkbox" checked={hidden} onChange={event => onChange(event.target.checked)} />
    </label>
    <p className="rw-meta">{hidden ? "Уроки доступны вручную в настройках." : "При запуске обучение откроется с последней темы."}</p>
  </>;
}

export function TrainingDialog({ progress, onChange, onClose, saveError }: TrainingProps) {
  const [view, setView] = useState<"lesson" | "menu" | "settings" | "finish">("lesson");
  const [seven, setSeven] = useState(false);
  const index = lessons.findIndex(item => item.id === progress.lesson);
  const lesson = lessons[index];
  const last = index === lessons.length - 1;
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollTo(0, 0);
  }, [view, index]);

  function go(to: number) {
    if (to === lessons.length) { setView("finish"); return; }
    onChange({ ...progress, lesson: lessons[to].id });
    setSeven(false);
    setView("lesson");
  }
  function finish(hide: boolean) {
    onChange({ hidden: hide || progress.hidden, lesson: lessons[0].id });
    onClose();
  }

  return <div className="rw-training-shade" onKeyDown={event => {
    if (event.key === "Escape") {
      if (view === "lesson") onClose();
      else if (view === "finish") finish(false);
      else setView("lesson");
    }
  }}>
    <div className="rw-training" role="dialog" aria-modal="true" aria-labelledby="training-title" data-page={view}>
      <div className="rw-training-row rw-training-top">
        <strong><img src="/RITWICH.svg" width="24" height="24" alt="" />RITWICH</strong>
        <button onClick={() => setView(view === "menu" ? "lesson" : "menu")}>
          <Icon name={view === "menu" ? "back" : "list"} />{view === "menu" ? "К уроку" : "Темы"}
        </button>
        <button aria-label="Настройки обучения" onClick={() => setView(view === "settings" ? "lesson" : "settings")}>
          <Glyph name="settings" />
        </button>
        <button aria-label="Закрыть обучение" onClick={() => view === "finish" ? finish(false) : onClose()}><Glyph name="close" /></button>
      </div>
      {view === "lesson" && <div className="rw-training-progress" aria-hidden="true">
        {lessons.map((t, i) => <span key={t.id} data-complete={i <= index} />)}
      </div>}
      <div className="rw-training-body" ref={panel} tabIndex={-1}>
        {saveError && <p role="alert">Не удалось сохранить настройки обучения на этом устройстве.</p>}
        {view === "menu" && <>
          <h2 id="training-title">Все темы</h2>
          <div className="rw-training-menu">
            {lessons.map((t, i) => <button key={t.id} aria-current={i === index} onClick={() => go(i)}>
              <span>{String(i + 1).padStart(2, "0")}</span>{t.label}
            </button>)}
            <button onClick={() => setView("finish")}><Glyph name="check" />Завершение</button>
          </div>
        </>}
        {view === "settings" && <>
          <h2 id="training-title">Настройки обучения</h2>
          <div className="rw-method">
            <TrainingOptions hidden={progress.hidden} onChange={hidden => onChange({ ...progress, hidden })} />
            <button className="mt-4" onClick={() => go(0)}>Пройти обучение заново</button>
          </div>
        </>}
        {view === "finish" && <Credits />}
        {view === "lesson" && <>
          <span className="rw-meta">Обучение · {index + 1} из {lessons.length} · {lesson.label}</span>
          <h2 id="training-title" aria-live="polite">{lesson.title}</h2>
          <p>{lesson.text}</p>
          {lesson.id === "search" && <div className="rw-training-row rw-count">
            <button aria-pressed={seven} onClick={() => setSeven(true)}>7 аккаунтов</button>
            <button aria-pressed={!seven} onClick={() => setSeven(false)}>8 аккаунтов</button>
          </div>}
          {lesson.id === "search" && seven
            ? <img className="rw-seven" src="/training/seven.png" alt="При семи аккаунтах лупы в панели нет" />
            : <Recording key={lesson.id} id={lesson.id} label={lesson.label} />}
        </>}
      </div>
      <div className="rw-training-row rw-training-bottom">
        {view === "lesson" && <>
          <button onClick={() => index ? go(index - 1) : onClose()}>
            {index ? <><Icon name="back" />Назад</> : "Пройти позже"}
          </button>
          <button className="rw-primary" onClick={() => go(index + 1)}>{last ? "Завершить" : "Дальше"}<Icon name="next" /></button>
        </>}
        {view === "finish" && <>
          <button onClick={() => setView("lesson")}><Icon name="back" />Назад</button>
          <button onClick={() => finish(false)}>Закрыть</button>
          <button className="rw-primary" onClick={() => finish(true)}>Больше не показывать</button>
        </>}
        {(view === "settings" || view === "menu") && <button className="rw-primary" onClick={() => setView("lesson")}>К уроку</button>}
      </div>
    </div>
  </div>;
}
