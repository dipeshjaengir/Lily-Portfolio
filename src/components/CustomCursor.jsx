import React, { useEffect, useRef, useState } from 'react';
import { useTheme } from '../utils/ThemeContext';

const INTERACTIVE_SELECTOR =
  'a, button, [role="button"], input, select, textarea, .interactive-hover';

/**
 * Custom dual-element cursor (inner dot + trailing ring) for premium editorial feel.
 * Uses O(1) event delegation and proper rAF cleanup to prevent memory leaks.
 */
const CustomCursor = () => {
  const cursorDotRef = useRef(null);
  const cursorRingRef = useRef(null);
  const isVisibleRef = useRef(false);
  const [isHovered, setIsHovered] = useState(false);
  const [isVisible, setIsVisible] = useState(false);

  const { theme } = useTheme();
  const isDarkPage = theme === 'dark';

  useEffect(() => {
    const isMobile = window.matchMedia('(max-width: 768px)').matches;
    if (isMobile) return undefined;

    document.body.classList.add('custom-cursor-active');

    let dotX = 0;
    let dotY = 0;
    let ringX = 0;
    let ringY = 0;
    const ringSpeed = 0.15;
    let rafId = null;

    const onMouseMove = (e) => {
      dotX = e.clientX;
      dotY = e.clientY;
      if (!isVisibleRef.current) {
        isVisibleRef.current = true;
        setIsVisible(true);
      }

      if (cursorDotRef.current) {
        cursorDotRef.current.style.transform = `translate3d(${dotX}px, ${dotY}px, 0)`;
      }
    };

    const updateRingPosition = () => {
      ringX += (dotX - ringX) * ringSpeed;
      ringY += (dotY - ringY) * ringSpeed;

      if (cursorRingRef.current) {
        cursorRingRef.current.style.transform = `translate3d(${ringX}px, ${ringY}px, 0)`;
      }
      rafId = requestAnimationFrame(updateRingPosition);
    };

    const onMouseLeaveWindow = () => {
      isVisibleRef.current = false;
      setIsVisible(false);
    };

    const onMouseOver = (e) => {
      if (e.target && e.target.closest && e.target.closest(INTERACTIVE_SELECTOR)) {
        setIsHovered(true);
      }
    };

    const onMouseOut = (e) => {
      if (e.target && e.target.closest && e.target.closest(INTERACTIVE_SELECTOR)) {
        setIsHovered(false);
      }
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    document.addEventListener('mouseleave', onMouseLeaveWindow);
    document.addEventListener('mouseover', onMouseOver, { passive: true });
    document.addEventListener('mouseout', onMouseOut, { passive: true });
    rafId = requestAnimationFrame(updateRingPosition);

    return () => {
      document.body.classList.remove('custom-cursor-active');
      window.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseleave', onMouseLeaveWindow);
      document.removeEventListener('mouseover', onMouseOver);
      document.removeEventListener('mouseout', onMouseOut);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      className={`hidden md:block pointer-events-none fixed inset-0 z-[9999] ${
        isDarkPage ? 'cursor-dark' : 'cursor-light'
      }`}
      style={{ opacity: isVisible ? 1 : 0, transition: 'opacity 0.3s ease' }}
    >
      <div
        ref={cursorRingRef}
        className={`cursor-ring ${isHovered ? 'hovered' : ''}`}
      />
      <div ref={cursorDotRef} className="cursor-dot" />
    </div>
  );
};

export default CustomCursor;
