import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  LayoutGrid,
  Lightbulb,
  ListChecks,
  Play,
  Search,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  LEARN_LESSONS,
  LEARN_SECTIONS,
  lessonsInSection,
  searchLearnLessons,
  type LearnAction,
  type LearnLesson,
  type LearnMedia as LearnMediaType,
  type LearnSectionId,
} from '../lib/learn';
import { resolveLearnMediaUrl } from '../lib/learnMedia';
import { LogoMark } from './Brand';

interface LearnViewProps {
  onTry: (action: LearnAction) => void;
}

const SECTION_ICONS: Record<LearnSectionId, typeof BookOpen> = {
  start: BookOpen,
  organise: ListChecks,
  views: LayoutGrid,
  power: Zap,
};

const SECTION_CHIPS: Record<LearnSectionId, string> = {
  start: 'bg-ember-soft text-ember-strong',
  organise: 'bg-fern-soft text-fern',
  views: 'bg-[#efe9da] text-[#71500A] dark:bg-[#302c1f] dark:text-[#e6c987]',
  power: 'bg-ink/[0.07] text-ink-soft',
};

function sectionTitle(id: LearnSectionId): string {
  return LEARN_SECTIONS.find((section) => section.id === id)?.title ?? '';
}

function scrollToSection(id: LearnSectionId) {
  const node = document.getElementById(`learn-section-${id}`);
  if (!node) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  node.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
}

function scrollToTop() {
  const scroller = document.querySelector<HTMLElement>('[data-testid="learn-view"]');
  if (!scroller) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  scroller.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
}

function LessonMedia({ media, title }: { media: LearnMediaType; title: string }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const resolvedSrc = resolveLearnMediaUrl(media.src);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [loadVideo, setLoadVideo] = useState(false);

  useEffect(() => {
    if (media.kind !== 'video') return;
    const frame = frameRef.current;
    if (!frame) return;
    if (typeof IntersectionObserver === 'undefined') {
      setLoadVideo(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setLoadVideo(true);
          observer.disconnect();
        }
      },
      { rootMargin: '320px 0px' },
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, [media.kind]);

  useEffect(() => {
    if (media.kind !== 'video' || !loadVideo) return;
    const video = videoRef.current;
    if (!video) return;
    video.load();
    const play = video.play();
    if (play) void play.catch(() => undefined);
  }, [loadVideo, media.kind]);

  if (media.kind === 'image') {
    const contain = media.fit === 'contain';
    return (
      <div
        ref={frameRef}
        className={`relative aspect-[16/10] w-full overflow-hidden ${
          contain ? 'bg-[#e9e2d5] dark:bg-[#20261f]' : 'bg-canvas'
        }`}
      >
        <img
          src={resolvedSrc}
          alt={media.alt}
          loading="lazy"
          decoding="async"
          width={media.width ?? 960}
          height={media.height ?? 600}
          data-learn-media="image"
          data-media-src={media.src}
          className={`h-full w-full ${
            contain ? 'object-contain object-center py-2' : 'object-cover'
          }`}
        />
      </div>
    );
  }

  return (
    <div ref={frameRef} className="relative aspect-[16/10] w-full overflow-hidden bg-canvas">
      <video
        ref={videoRef}
        poster={resolveLearnMediaUrl(media.poster)}
        muted
        loop
        playsInline
        autoPlay
        preload="none"
        width={media.width ?? 960}
        height={media.height ?? 600}
        aria-label={media.alt}
        data-learn-media="video"
        data-media-src={media.src}
        className="h-full w-full object-cover"
      >
        {loadVideo ? <source src={resolvedSrc} type="video/mp4" /> : null}
      </video>
      <span className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-ink/80 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-paper shadow-sm backdrop-blur">
        <Play size={9} fill="currentColor" aria-hidden="true" />
        Animation
      </span>
      <span className="sr-only">{title} demonstration</span>
    </div>
  );
}

function LessonCard({
  lesson,
  index,
  onTry,
}: {
  lesson: LearnLesson;
  index: number;
  onTry: LearnViewProps['onTry'];
}) {
  const cardRef = useRef<HTMLElement>(null);
  return (
    <article
      ref={cardRef}
      id={`learn-lesson-${lesson.id}`}
      data-testid={`lesson-${lesson.id}`}
      data-section={lesson.section}
      className="group flex min-w-0 flex-col overflow-hidden rounded-[26px] border border-line bg-surface shadow-card transition duration-300 hover:-translate-y-0.5 hover:shadow-lift"
    >
      <div className="relative overflow-hidden border-b border-line/80">
        <LessonMedia media={lesson.media} title={lesson.title} />
      </div>
      <div className="flex flex-1 flex-col p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em] ${
              SECTION_CHIPS[lesson.section]
            }`}
          >
            {sectionTitle(lesson.section)}
          </span>
          <span className="font-display text-[13px] font-semibold tabular-nums text-muted">
            Lesson {String(index + 1).padStart(2, '0')}
          </span>
        </div>

        <h3 className="mt-3 font-display text-[24px] font-semibold leading-[1.12] tracking-[-0.02em] text-ink sm:text-[26px]">
          {lesson.title}
        </h3>
        <p className="mt-2.5 text-[13.5px] leading-relaxed text-ink-soft sm:text-sm">{lesson.body}</p>

        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-line bg-canvas/65 px-3.5 py-3">
          <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ember-soft text-ember-strong">
            <Lightbulb size={13} aria-hidden="true" />
          </span>
          <p className="min-w-0 text-[12.5px] leading-relaxed text-ink-soft">
            <span className="font-bold uppercase tracking-[0.1em] text-ink-soft">Tip </span>
            {lesson.tip}
          </p>
        </div>

        <div className="mt-5 flex items-center justify-between gap-3 pt-0.5">
          <button
            type="button"
            data-testid={`try-${lesson.id}`}
            aria-label={`Try it: ${lesson.title}`}
            onClick={() => onTry(lesson.action)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-bold text-paper shadow-sm transition hover:bg-[#2b352f]"
          >
            Try it
            <ArrowUpRight size={15} aria-hidden="true" />
          </button>
          <span className="text-[11.5px] font-semibold text-muted">Opens in Kando</span>
        </div>
      </div>
    </article>
  );
}

export function LearnView({ onTry }: LearnViewProps) {
  const [query, setQuery] = useState('');
  const [activeSection, setActiveSection] = useState<LearnSectionId>('start');
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => searchLearnLessons(query), [query]);
  const trimmedQuery = query.trim();
  const visibleSections = useMemo(
    () =>
      LEARN_SECTIONS.map((section) => ({
        section,
        lessons: lessonsInSection(section.id, filtered),
      })).filter((entry) => entry.lessons.length > 0),
    [filtered],
  );

  const sectionCounts = useMemo(() => {
    const counts: Record<LearnSectionId, number> = { start: 0, organise: 0, views: 0, power: 0 };
    for (const lesson of filtered) counts[lesson.section] += 1;
    return counts;
  }, [filtered]);

  const totalLessons = LEARN_LESSONS.length;
  const visibleSectionKey = visibleSections.map((entry) => entry.section.id).join('|');

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || !visibleSectionKey) return;
    const ids = visibleSectionKey.split('|') as LearnSectionId[];
    let frame = 0;
    const update = () => {
      frame = 0;
      const threshold = scroller.getBoundingClientRect().top + 96;
      let current = ids[0];
      for (const id of ids) {
        const node = document.getElementById(`learn-section-${id}`);
        if (node && node.getBoundingClientRect().top <= threshold) current = id;
      }
      setActiveSection((previous) => (previous === current ? previous : current));
    };
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(update);
    };
    update();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [visibleSectionKey]);

  const jumpTo = (id: LearnSectionId) => {
    setActiveSection(id);
    scrollToSection(id);
  };

  const clearSearch = () => {
    setQuery('');
    inputRef.current?.focus();
  };

  return (
    <div
      ref={scrollerRef}
      data-testid="learn-view"
      className="kando-scroll relative min-h-0 flex-1 overflow-y-auto overflow-x-clip bg-canvas pb-[calc(6.75rem+env(safe-area-inset-bottom))] md:pb-12"
    >
      <div className="mx-auto w-full max-w-[1320px] px-4 pb-4 pt-4 sm:px-6 sm:pt-6 lg:px-8">
        {/* Hero */}
        <section
          aria-labelledby="learn-title"
          className="relative overflow-hidden rounded-[30px] border border-line bg-paper shadow-card"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-80 dark:opacity-45"
            style={{
              background:
                'radial-gradient(circle at 92% 8%, rgba(212, 82, 45, 0.16), transparent 34%), radial-gradient(circle at 78% 96%, rgba(47, 107, 85, 0.12), transparent 38%), radial-gradient(circle at 8% 0%, rgba(255, 255, 255, 0.8), transparent 36%)',
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 top-1/2 hidden h-[280px] w-[280px] -translate-y-1/2 rotate-6 rounded-[56px] border border-ink/[0.07] bg-surface/60 shadow-card lg:block"
          >
            <div className="flex h-full flex-col justify-between p-6 opacity-70">
              <span className="font-display text-[64px] font-bold leading-none tracking-[-0.05em] text-ink/10">
                K
              </span>
              <div className="space-y-2.5">
                <span className="block h-3 w-2/3 rounded-full bg-ember/25" />
                <span className="block h-3 w-1/2 rounded-full bg-ink/10" />
                <span className="block h-3 w-3/4 rounded-full bg-ink/10" />
              </div>
              <div className="flex gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-ember/50" />
                <span className="h-2.5 w-2.5 rounded-full bg-fern/40" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#b07d2b]/45" />
              </div>
            </div>
          </div>

          <div className="relative z-10 p-5 sm:p-8 lg:p-10 lg:pr-[330px]">
            <div className="flex flex-wrap items-center gap-2.5">
              <LogoMark size={34} />
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/85 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.15em] text-ember-strong">
                <Sparkles size={13} aria-hidden="true" />
                Learn Kando
              </span>
            </div>
            <h1
              id="learn-title"
              className="mt-4 max-w-[700px] font-display text-[34px] font-semibold leading-[1.03] tracking-[-0.035em] text-ink sm:text-[46px] lg:text-[54px]"
            >
              A calm guide to{' '}
              <span className="italic text-ember-strong">work that flows.</span>
            </h1>
            <p className="mt-3 max-w-[610px] text-[14px] leading-relaxed text-ink-soft sm:text-[15px]">
              {totalLessons} short lessons across four sections. Each one shows a real part of the
              app, gives you a practical tip and opens the screen to try it yourself.
            </p>

            <div className="mt-5 max-w-[640px]">
              <label htmlFor="learn-search" className="sr-only">
                Search lessons
              </label>
              <div className="relative flex items-center">
                <Search
                  size={18}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-4 text-muted"
                />
                <input
                  ref={inputRef}
                  id="learn-search"
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search lessons — try filters, planner or automation"
                  autoComplete="off"
                  aria-label="Search lessons"
                  data-testid="learn-search"
                  className="h-12 w-full rounded-full border border-line bg-surface pl-11 pr-24 text-[14px] font-semibold text-ink shadow-card transition placeholder:font-medium placeholder:text-muted focus:border-ember-strong [&::-webkit-search-cancel-button]:appearance-none"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={clearSearch}
                    aria-label="Clear lesson search"
                    className="absolute right-3 grid h-8 w-8 place-items-center rounded-full text-muted transition hover:bg-canvas hover:text-ink"
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                ) : (
                  <span className="pointer-events-none absolute right-4 hidden text-[11.5px] font-semibold text-muted sm:inline">
                    {totalLessons} lessons
                  </span>
                )}
              </div>
              <p
                data-testid="learn-result-count"
                role="status"
                aria-live="polite"
                className="mt-2.5 px-1 text-[12px] font-semibold text-muted"
              >
                {trimmedQuery
                  ? filtered.length === 0
                    ? `No lessons match “${trimmedQuery}”.`
                    : `${filtered.length} of ${totalLessons} lessons match “${trimmedQuery}”.`
                  : `Four sections: Start here, Organise, Views and Power features.`}
              </p>
            </div>
          </div>
        </section>

        {/* Mobile / tablet top index */}
        {visibleSections.length > 0 ? (
          <nav
            aria-label="Lesson sections"
            data-testid="learn-index-top"
            className="kando-chip-row sticky top-0 z-20 -mx-4 mt-3 flex flex-nowrap items-center gap-2 overflow-x-auto border-b border-line/70 bg-canvas/95 px-4 py-2 shadow-sm backdrop-blur sm:-mx-6 sm:px-6 lg:hidden"
          >
            {LEARN_SECTIONS.map((section) => {
              const count = sectionCounts[section.id];
              if (count === 0) return null;
              const Icon = SECTION_ICONS[section.id];
              const active = activeSection === section.id && count > 0;
              return (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => jumpTo(section.id)}
                  aria-current={active ? 'true' : undefined}
                  className={`inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-[12.5px] font-bold shadow-sm transition ${
                    active
                      ? 'border-ember-strong bg-ember-soft text-ember-strong'
                      : 'border-line bg-surface text-ink-soft hover:bg-paper hover:text-ink'
                  }`}
                >
                  <Icon size={14} aria-hidden="true" className="text-ember-strong" />
                  {section.title}
                  <span className="rounded-full bg-canvas px-1.5 py-0.5 text-[10.5px] leading-none text-muted">
                    {count}
                  </span>
                </button>
              );
            })}
          </nav>
        ) : null}

        <div className="mt-5 grid gap-6 lg:grid-cols-[248px_minmax(0,1fr)] lg:gap-8">
          {/* Desktop section index */}
          <aside
            className="hidden lg:sticky lg:top-4 lg:block lg:self-start"
            aria-label="Lesson guide index"
          >
            <div className="space-y-3">
              <div className="rounded-[24px] border border-line bg-paper/85 p-3.5 shadow-card backdrop-blur">
                <p className="px-1.5 text-[10.5px] font-bold uppercase tracking-[0.15em] text-muted">
                  Guide index
                </p>
                <nav aria-label="Lesson sections" className="mt-2 space-y-1">
                  {LEARN_SECTIONS.map((section, index) => {
                    const count = sectionCounts[section.id];
                    const Icon = SECTION_ICONS[section.id];
                    const active = activeSection === section.id && count > 0;
                    return (
                      <button
                        key={section.id}
                        type="button"
                        disabled={count === 0}
                        onClick={() => jumpTo(section.id)}
                        aria-current={active ? 'true' : undefined}
                        className={`flex w-full items-center gap-2.5 rounded-2xl px-2.5 py-2.5 text-left text-[13px] font-bold transition disabled:opacity-35 ${
                          active
                            ? 'bg-ember-soft text-ember-strong'
                            : 'text-ink-soft hover:bg-canvas hover:text-ink'
                        }`}
                      >
                        <span
                          className={`grid h-7 w-7 shrink-0 place-items-center rounded-xl ${
                            active ? 'bg-surface text-ember-strong' : 'bg-canvas text-muted'
                          }`}
                        >
                          <Icon size={14} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1 text-[12.5px] leading-tight">
                          <span className="mr-1.5 text-[10px] font-bold tabular-nums text-muted">
                            0{index + 1}
                          </span>
                          {section.title}
                        </span>
                        <span className="rounded-full bg-surface px-1.5 py-0.5 text-[10.5px] tabular-nums text-muted">
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </nav>
                <button
                  type="button"
                  onClick={scrollToTop}
                  className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-2xl border border-line px-3 py-2 text-[11.5px] font-bold text-muted transition hover:bg-canvas hover:text-ink"
                >
                  Back to top
                </button>
              </div>

              <button
                type="button"
                onClick={() => onTry({ kind: 'home' })}
                className="group flex w-full items-center gap-3 rounded-[24px] border border-line bg-surface/80 p-3.5 text-left shadow-card transition hover:-translate-y-0.5 hover:bg-surface hover:shadow-lift"
              >
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-ink text-paper">
                  <LogoMark size={22} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-[17px] font-semibold leading-tight text-ink">
                    Back to your boards
                  </span>
                  <span className="mt-0.5 block text-[11.5px] font-semibold text-muted">
                    Keep going in the real app
                  </span>
                </span>
                <ArrowRight
                  size={16}
                  aria-hidden="true"
                  className="shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-ember-strong"
                />
              </button>
            </div>
          </aside>

          {/* Lessons */}
          <div className="min-w-0">
            {filtered.length === 0 ? (
              <div
                data-testid="learn-empty"
                className="rounded-[28px] border border-dashed border-line-strong bg-surface/70 px-5 py-14 text-center shadow-card sm:px-10"
              >
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-surface text-ember-strong shadow-card">
                  <Search size={24} aria-hidden="true" />
                </span>
                <h2 className="mt-4 font-display text-[28px] font-semibold tracking-[-0.025em] text-ink">
                  No lessons found
                </h2>
                <p className="mx-auto mt-2 max-w-[400px] text-sm leading-relaxed text-muted">
                  Nothing matches “{trimmedQuery}”. Try a simpler word, or start again with one of
                  these topics.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  {['filters', 'planner', 'automation', 'drag'].map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => setQuery(suggestion)}
                      className="inline-flex h-9 items-center rounded-full border border-line bg-surface px-3.5 text-[12.5px] font-bold capitalize text-ink-soft transition hover:bg-canvas hover:text-ink"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={clearSearch}
                  className="mt-5 inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-[13px] font-bold text-paper transition hover:bg-[#2b352f]"
                >
                  Clear search
                </button>
              </div>
            ) : (
              <div className="space-y-10">
                {visibleSections.map(({ section, lessons }, sectionIndex) => (
                  <section
                    key={section.id}
                    id={`learn-section-${section.id}`}
                    data-testid={`learn-section-${section.id}`}
                    aria-labelledby={`learn-heading-${section.id}`}
                    className="scroll-mt-[4.5rem] lg:scroll-mt-4"
                  >
                    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1.5 border-b border-line pb-3">
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 text-[10.5px] font-bold uppercase tracking-[0.16em] text-ember-strong">
                          <span className="h-1.5 w-1.5 rounded-full bg-ember" aria-hidden="true" />
                          Section 0{LEARN_SECTIONS.findIndex((item) => item.id === section.id) + 1}
                        </p>
                        <h2
                          id={`learn-heading-${section.id}`}
                          className="mt-1 font-display text-[28px] font-semibold leading-tight tracking-[-0.025em] text-ink sm:text-[32px]"
                        >
                          {section.title}
                        </h2>
                      </div>
                      <span className="rounded-full border border-line bg-surface/70 px-2.5 py-1 text-[11px] font-bold text-muted">
                        {lessons.length} {lessons.length === 1 ? 'lesson' : 'lessons'}
                      </span>
                    </div>
                    <p className="mt-2.5 max-w-[640px] text-[13.5px] leading-relaxed text-ink-soft">
                      {section.description}
                    </p>

                    <div className="mt-5 grid grid-cols-1 items-stretch gap-4 sm:gap-5 xl:grid-cols-2">
                      {lessons.map((lesson) => {
                        const index = LEARN_LESSONS.findIndex((item) => item.id === lesson.id);
                        return (
                          <LessonCard
                            key={lesson.id}
                            lesson={lesson}
                            index={index}
                            onTry={onTry}
                          />
                        );
                      })}
                    </div>
                    {sectionIndex === visibleSections.length - 1 ? (
                      <div className="mt-8 flex flex-col items-center justify-between gap-3 rounded-[24px] border border-line bg-paper/75 px-5 py-5 text-center shadow-card sm:flex-row sm:text-left">
                        <div className="flex items-center gap-3">
                          <LogoMark size={30} />
                          <div>
                            <p className="font-display text-[19px] font-semibold leading-tight text-ink">
                              That is the full tour.
                            </p>
                            <p className="mt-0.5 text-[12.5px] font-semibold text-muted">
                              Open this guide again from Home or the avatar menu.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onTry({ kind: 'home' })}
                          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-4 text-[12.5px] font-bold text-ink transition hover:bg-canvas"
                        >
                          Back to your boards
                          <ArrowRight size={14} aria-hidden="true" />
                        </button>
                      </div>
                    ) : null}
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
