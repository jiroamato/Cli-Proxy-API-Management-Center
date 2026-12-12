import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from './motion';

type ScrollStrip = Pick<HTMLElement, 'scrollWidth' | 'clientWidth' | 'scrollLeft'>;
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

export function hiddenEdges({ scrollWidth, clientWidth, scrollLeft }: Readonly<ScrollStrip>) {
  return {
    start: scrollLeft > FRACTIONAL_SCROLL_SLACK,
    end: scrollLeft < scrollWidth - clientWidth - FRACTIONAL_SCROLL_SLACK,
  };
}

export function useTabStrip(revealKey: string) {
  const ref = useRef<HTMLDivElement>(null);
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
    // React delegates wheel events passively; use a local listener to prevent page scrolling.
    strip.addEventListener('wheel', onWheel, { passive: false });
    strip.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    observer?.observe(strip);
    return () => {
      strip.removeEventListener('wheel', onWheel);
      strip.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, [measure]);

  useEffect(() => {
    const strip = ref.current;
    const tab = strip?.querySelector('[aria-selected="true"], [aria-pressed="true"]');
    if (!strip || !tab || strip.scrollWidth <= strip.clientWidth) return;
    const stripRect = strip.getBoundingClientRect();
    const tabRect = tab.getBoundingClientRect();
    strip.scrollTo({
      left:
        strip.scrollLeft + tabRect.left - stripRect.left - (stripRect.width - tabRect.width) / 2,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  }, [revealKey]);

  return {
    ref,
    'data-overflow-start': edges.start || undefined,
    'data-overflow-end': edges.end || undefined,
  };
}
