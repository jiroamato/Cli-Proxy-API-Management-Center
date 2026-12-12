import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from './motion';

type ScrollStrip = Pick<HTMLElement, 'scrollWidth' | 'clientWidth' | 'scrollLeft'>;
type Span = Pick<DOMRect, 'left' | 'right'>;
type StripWheelEvent = Pick<
  WheelEvent,
  'deltaX' | 'deltaY' | 'deltaMode' | 'ctrlKey' | 'defaultPrevented' | 'preventDefault'
>;

export function scrollTabStrip(strip: ScrollStrip, event: StripWheelEvent): void {
  const maxScroll = strip.scrollWidth - strip.clientWidth;
  if (
    event.ctrlKey ||
    event.defaultPrevented ||
    maxScroll <= 0 ||
    event.deltaY === 0 ||
    Math.abs(event.deltaX) > Math.abs(event.deltaY)
  ) {
    return;
  }

  event.preventDefault();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? strip.clientWidth : 1;
  strip.scrollLeft = Math.max(0, Math.min(maxScroll, strip.scrollLeft + event.deltaY * unit));
}

const FRACTIONAL_SCROLL_SLACK = 1;
const SELECTED_TAB = '[aria-selected="true"], [aria-pressed="true"]';

export function hiddenEdges({ scrollWidth, clientWidth, scrollLeft }: Readonly<ScrollStrip>) {
  return {
    start: scrollLeft > FRACTIONAL_SCROLL_SLACK,
    end: scrollLeft < scrollWidth - clientWidth - FRACTIONAL_SCROLL_SLACK,
  };
}

export function isClearOfFades(
  strip: Readonly<ScrollStrip>,
  view: Span,
  tab: Span,
  fadeWidth: number
): boolean {
  const edges = hiddenEdges(strip);
  return (
    tab.left >= view.left + (edges.start ? fadeWidth : 0) - FRACTIONAL_SCROLL_SLACK &&
    tab.right <= view.right - (edges.end ? fadeWidth : 0) + FRACTIONAL_SCROLL_SLACK
  );
}

function centerTab(strip: HTMLElement, tab: Element) {
  const stripRect = strip.getBoundingClientRect();
  const tabRect = tab.getBoundingClientRect();
  strip.scrollTo({
    left: strip.scrollLeft + tabRect.left - stripRect.left - (stripRect.width - tabRect.width) / 2,
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
  });
}

function revealTab(strip: HTMLElement, tab: Element | null) {
  if (!tab) return;
  const view = strip.getBoundingClientRect();
  const fadeWidth = parseFloat(getComputedStyle(strip).getPropertyValue('--tab-strip-fade-width'));
  if (!isClearOfFades(strip, view, tab.getBoundingClientRect(), fadeWidth)) {
    centerTab(strip, tab);
  }
}

export function useTabStrip(revealKey: string) {
  const ref = useRef<HTMLDivElement>(null);
  const revealedKey = useRef<string | null>(null);
  const [edges, setEdges] = useState({ start: false, end: false });

  const measure = useCallback(() => {
    if (!ref.current) return;
    const next = hiddenEdges(ref.current);
    setEdges((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
  }, []);

  useLayoutEffect(measure);

  useEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    const onWheel = (event: WheelEvent) => scrollTabStrip(strip, event);
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.matches(':focus-visible')) {
        revealTab(strip, event.target);
      }
    };
    const onResize = () => {
      measure();
      revealTab(strip, strip.querySelector(SELECTED_TAB));
    };
    // React delegates wheel events passively; use a local listener to prevent page scrolling.
    strip.addEventListener('wheel', onWheel, { passive: false });
    strip.addEventListener('scroll', measure, { passive: true });
    strip.addEventListener('focusin', onFocus);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    observer?.observe(strip);
    return () => {
      strip.removeEventListener('wheel', onWheel);
      strip.removeEventListener('scroll', measure);
      strip.removeEventListener('focusin', onFocus);
      observer?.disconnect();
    };
  }, [measure]);

  useEffect(() => {
    const strip = ref.current;
    if (!strip || revealedKey.current === revealKey) return;
    const tab = strip.querySelector(SELECTED_TAB);
    if (!tab) return;
    revealedKey.current = revealKey;
    centerTab(strip, tab);
  });

  return {
    ref,
    'data-overflow-start': edges.start || undefined,
    'data-overflow-end': edges.end || undefined,
  };
}
