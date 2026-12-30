import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { STROKE, Heading, Section, Reveal } from './ui.jsx';

// סרטון היכולות: נטען רק כשמגיעים אליו, מתנגן בלי קול, ולחיצה מתחילה אותו מההתחלה עם קול.
// בנייד מוצגת הגרסה לאורך, כדי שמסכי המערכת יהיו קריאים.
const WIDE = { src: '/video/smoovsign-v3.mp4', poster: '/video/smoovsign-v3.jpg' };
const TALL = { src: '/video/smoovsign-v3-tall.mp4', poster: '/video/smoovsign-v3-tall.jpg' };

// כלל קבוע (אלחי, 29.12.2026): הכפתור אדום כל עוד הקול פועל, וחוזר לכחול בהשתקה, בעצירה ובסוף הסרטון.
// כחול כשהקול כבוי, אדום כשהוא פועל (אלחי, 30.12.2026), גם באתר שצבע המותג שלו אחר.
const SOUND_OFF = '!bg-none !bg-[#2563eb] !text-white !shadow-[0_12px_30px_-8px_rgba(37,99,235,.6)] hover:!bg-[#1d4ed8] hover:!brightness-100';
const SOUND_ON = '!bg-none !bg-[#e11d1d] !text-white !shadow-[0_12px_30px_-8px_rgba(225,29,29,.65)] hover:!bg-[#e11d1d] hover:!brightness-100';

export function SystemVideo() {
  const ref = useRef(null);
  const soundRef = useRef(false);
  const inView = useRef(false);
  const [tall] = useState(() => window.matchMedia('(max-width: 639px)').matches);
  const [load, setLoad] = useState(false);
  const [sound, setSound] = useState(false);
  const [paused, setPaused] = useState(false);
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
    const on = !(sound && !paused);
    setLoad(true);
    v.muted = !on;
    if (on) { if (!sound) v.currentTime = 0; if (!v.volume) v.volume = 1; }
    setPaused(false);
    soundRef.current = on;
    setSound(on);
    if (load && (on || inView.current)) play();
  };

  // הסרטון נגמר עם קול: חוזר להתנגן בלי קול והכפתור חוזר לכחול
  const finish = () => {
    const v = ref.current;
    v.muted = true;
    soundRef.current = false;
    setSound(false);
    v.currentTime = 0;
    if (inView.current) play();
  };

  // השתקה או הפעלה מהפקדים של הנגן עצמו
  const syncSound = () => {
    const v = ref.current;
    const on = !v.muted && v.volume > 0;
    if (on === soundRef.current) return;
    soundRef.current = on;
    setSound(on);
  };

  const on = sound && !paused;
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
            loop={!sound}
            onEnded={finish}
            playsInline
            disableRemotePlayback
            controls={sound}
            onPlay={() => setPaused(false)}
            onPause={() => setPaused(true)}
            onVolumeChange={syncSound}
            preload="none"
            aria-label="סרטון שמציג את היכולות של סמובסיין, עם כתוביות בעברית"
            className={`block w-full ${tall ? 'aspect-[9/16]' : 'aspect-video'}`}
          />
        </div>
        <div className="mt-6 text-center">
          <button type="button" onClick={toggle} className={`btn-cta !py-3 ${on ? SOUND_ON : SOUND_OFF}`}>
            {on ? 'השתקה' : 'הפעלה עם קול'}
            {/* רמקול פעיל כשהקול פועל, מושתק כשלא (אלחי, 30.12.2026) */}
            {on ? <Volume2 size={22} strokeWidth={STROKE} aria-hidden="true" /> : <VolumeX size={22} strokeWidth={STROKE} aria-hidden="true" />}
          </button>
        </div>
      </Reveal>
    </Section>
  );
}
