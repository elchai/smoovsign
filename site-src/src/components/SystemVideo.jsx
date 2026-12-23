import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { STROKE, Heading, Section, Reveal } from './ui.jsx';

// סרטון היכולות: נטען רק כשמגיעים אליו, מתנגן בלי קול, ולחיצה מתחילה אותו מההתחלה עם קול.
// בנייד מוצגת הגרסה לאורך, כדי שמסכי המערכת יהיו קריאים.
const WIDE = { src: '/video/smoovsign-v2.mp4', poster: '/video/smoovsign-v2.jpg' };
const TALL = { src: '/video/smoovsign-v2-tall.mp4', poster: '/video/smoovsign-v2-tall.jpg' };

export function SystemVideo() {
  const ref = useRef(null);
  const soundRef = useRef(false);
  const inView = useRef(false);
  const [tall] = useState(() => window.matchMedia('(max-width: 639px)').matches);
  const [load, setLoad] = useState(false);
  const [sound, setSound] = useState(false);
  const file = tall ? TALL : WIDE;

  const play = () => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!calm || soundRef.current) ref.current.play().catch(() => {});
  };

  useEffect(() => { if (load && inView.current) play(); }, [load]);

  useEffect(() => {
    const v = ref.current;
    v.muted = true;
    const near = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setLoad(true); near.disconnect(); } }, { rootMargin: '300px' });
    const seen = new IntersectionObserver(([e]) => {
      inView.current = e.isIntersecting;
      if (!e.isIntersecting) v.pause();
      else play();
    }, { threshold: 0.35 });
    near.observe(v); seen.observe(v);
    return () => { near.disconnect(); seen.disconnect(); };
  }, []);

  const toggle = () => {
    const v = ref.current;
    const on = !sound;
    setLoad(true);
    v.muted = !on;
    if (on) v.currentTime = 0;
    soundRef.current = on;
    setSound(on);
    if (load && (on || inView.current)) play();
  };

  return (
    <Section id="video">
      <Heading eyebrow="סרטון קצר" title="המערכת בפעולה" lead="מהעלאת המסמך ועד החתימה, ב-36 שניות." />
      <Reveal>
        <div className="relative mx-auto max-w-[340px] overflow-hidden rounded-3xl bg-night shadow-lift sm:max-w-5xl">
          <video
            ref={ref}
            src={load ? file.src : undefined}
            poster={file.poster}
            autoPlay={false}
            muted
            loop
            playsInline
            controls={sound}
            preload="none"
            aria-label="סרטון שמציג את היכולות של סמובסיין, עם כתוביות בעברית"
            className={`block w-full ${tall ? 'aspect-[9/16]' : 'aspect-video'}`}
          />
        </div>
        <div className="mt-6 text-center">
          <button type="button" onClick={toggle} className="btn-cta !py-3">
            {sound ? <VolumeX size={18} strokeWidth={STROKE} aria-hidden="true" /> : <Volume2 size={18} strokeWidth={STROKE} aria-hidden="true" />}
            {sound ? 'השתקה' : 'הפעלה עם קול'}
          </button>
        </div>
      </Reveal>
    </Section>
  );
}
