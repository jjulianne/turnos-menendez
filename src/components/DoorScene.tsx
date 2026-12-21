import { useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'framer-motion';
import { EASE_INOUT } from '@/lib/motion';

const GRAIN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='180' height='180' filter='url(%23n)'/%3E%3C/svg%3E")`;
const BRASS = 'linear-gradient(135deg, #F3E3B3 0%, #C9A961 45%, #8E7336 55%, #E6CF93 100%)';

interface Props {
  professionalName: string;
  specialty: string;
  state: 'closed' | 'ajar' | 'open';
  /** Se llama cuando el "ingreso" terminó y hay que navegar. */
  onEntered: () => void;
  onActivate?: () => void;
}

/** Lo que hay del otro lado de la puerta: sala luminosa con ventanal, escritorio y planta. Se ve desenfocada, como en profundidad de campo. */
function Interior() {
  return (
    <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, #FBF1D6 0%, #F4E4BC 62%, #E8D4A6 100%)', filter: 'blur(1.2px)' }}>
      <div className="absolute left-[24%] top-[14%] h-[36%] w-[30%] rounded-sm bg-[#FFFDF2]" style={{ boxShadow: '0 0 70px 24px rgba(255,252,235,.95), inset 0 0 0 5px rgba(244,229,190,.9)' }}>
        <div className="absolute inset-y-0 left-1/2 w-[4px] -translate-x-1/2 bg-[#EAD9AE]" /><div className="absolute inset-x-0 top-1/2 h-[4px] -translate-y-1/2 bg-[#EAD9AE]" />
      </div>
      {/* haces de luz del ventanal sobre el piso */}
      <div className="absolute bottom-[8%] left-[18%] h-[26%] w-[24%] bg-white/45" style={{ clipPath: 'polygon(30% 0, 60% 0, 100% 100%, 0 100%)', filter: 'blur(3px)' }} />
      <div className="absolute inset-x-0 bottom-0 h-[30%]" style={{ background: 'linear-gradient(180deg, #E4CFA0 0%, #D2B98A 100%)' }} />
      <div className="absolute inset-x-0 bottom-[30%] h-[1.6%] bg-white/50" />
      {/* escritorio con lámpara */}
      <div className="absolute bottom-[24%] left-[42%] h-[6%] w-[46%] rounded-sm bg-[#5E4B37]" style={{ boxShadow: '0 6px 10px rgba(0,0,0,.25)' }} />
      <div className="absolute bottom-[14%] left-[46%] h-[11%] w-[3%] bg-[#4A3A2A]" /><div className="absolute bottom-[14%] left-[82%] h-[11%] w-[3%] bg-[#4A3A2A]" />
      <div className="absolute bottom-[30%] left-[76%] h-[10%] w-[2%] bg-[#3C3C34]" /><div className="absolute bottom-[38%] left-[72%] h-[4%] w-[10%] rounded-t-full bg-[#F3D590]" style={{ boxShadow: '0 0 30px 10px rgba(255,214,140,.7)' }} />
      {/* planta */}
      <div className="absolute bottom-[16%] left-[8%] h-[9%] w-[8%] rounded-b-lg bg-[#9A7B5A]" />
      {[[-14, 24], [0, 30], [14, 22]].map(([rot, h], i) => <div key={i} className="absolute bottom-[25%] left-[11%] w-[3%] origin-bottom rounded-full bg-sage-deep" style={{ height: `${h}%`, transform: `rotate(${rot}deg)` }} />)}
    </div>
  );
}

/**
 * Entrada al consultorio como escena 3D: pared con friso, piso en perspectiva, marco con molduras,
 * hoja con paneles en relieve y herrajes, luz que se derrama al abrir y paralaje con el puntero.
 * Al abrir, la cámara avanza hacia el vano (zoom) y se navega cuando la luz del interior llena la pantalla.
 */
export default function DoorScene({ professionalName, specialty, state, onEntered, onActivate }: Props) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(520);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => e && setW(e.contentRect.width));
    ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const open = state === 'open';
  const angle = reduce ? 0 : open ? -80 : state === 'ajar' ? -11 : 0;

  // Paralaje con el puntero: cada capa se mueve distinto según su "distancia".
  const mx = useMotionValue(0), my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 70, damping: 20 }), sy = useSpring(my, { stiffness: 70, damping: 20 });
  const envX = useTransform(sx, (v) => v * -9), envY = useTransform(sy, (v) => v * -3);
  const doorX = useTransform(sx, (v) => v * 11), doorY = useTransform(sy, (v) => v * 3);
  const onMove = (e: React.PointerEvent) => {
    if (reduce || e.pointerType !== 'mouse' || open) return;
    const r = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5); my.set((e.clientY - r.top) / r.height - 0.5);
  };
  const dolly = { delay: 0.25, duration: 0.85, ease: EASE_INOUT };

  return (
    <>
      <div
        ref={ref} aria-hidden onClick={onActivate} onPointerMove={onMove} onPointerLeave={() => { mx.set(0); my.set(0); }}
        className="relative mx-auto aspect-[4/5] w-full max-w-[560px] select-none overflow-hidden rounded-[28px]"
        style={{ boxShadow: '0 50px 70px -40px rgba(18,63,69,.55), 0 18px 30px -18px rgba(30,43,44,.35), 0 0 0 1px rgba(30,43,44,.08)', containerType: 'inline-size' }}
      >
        <motion.div className="absolute inset-0" style={{ transformOrigin: '50% 49.5%' }} animate={{ scale: open && !reduce ? 3.4 : 1 }} transition={dolly}>
          {/* ───── Entorno: pared, friso, zócalo y piso (una sola capa para que nada se separe) ───── */}
          <motion.div className="absolute -inset-[4%]" style={{ x: envX, y: envY }}>
            <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, #F0E9DA 0%, #E3DAC6 100%)' }} />
            <div className="absolute inset-x-0 top-[58%] bottom-[19.6%]" style={{ background: 'linear-gradient(180deg, #D3DCCD 0%, #C6D1C0 100%)', boxShadow: 'inset 0 10px 14px -10px rgba(30,43,44,.35)' }}>
              <div className="absolute inset-0" style={{ background: 'repeating-linear-gradient(90deg, transparent 0 13.2%, rgba(30,43,44,.10) 13.2% 13.6%, rgba(255,255,255,.35) 13.6% 14%)' }} />
            </div>
            <div className="absolute inset-x-0 top-[56.6%] h-[1.8%]" style={{ background: 'linear-gradient(180deg, #FBF7EC, #E9E1CF)', boxShadow: '0 3px 5px rgba(30,43,44,.3)' }} />
            <div className="absolute inset-x-0 top-[80.4%] h-[3.6%]" style={{ background: 'linear-gradient(180deg, #FBF7EC, #EAE2D0)', boxShadow: '0 4px 6px rgba(30,43,44,.28)' }} />
            {/* piso de madera clara en perspectiva */}
            <div className="absolute inset-x-0 top-[84%] bottom-0 overflow-hidden bg-[#BFA680]">
              <div className="absolute left-[-60%] right-[-60%] top-0 h-[420%] origin-top" style={{ transform: 'perspective(520px) rotateX(62deg)', background: 'repeating-linear-gradient(90deg, #CDB690 0 6%, #BCA37B 6% 6.4%), linear-gradient(180deg, rgba(255,255,255,.18), rgba(0,0,0,.25))', backgroundBlendMode: 'multiply' }} />
              <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(30,43,44,.28), transparent 35%, rgba(30,43,44,.18))' }} />
            </div>
            {/* luz de ventana desde arriba a la izquierda */}
            <div className="absolute inset-0" style={{ background: 'radial-gradient(70% 55% at 16% 4%, rgba(255,250,232,.8), transparent 62%)' }} />

            {/* aplique de pared con su resplandor */}
            <div className="absolute left-[12%] top-[34%] h-[16%] w-[10%]">
              <div className="absolute -inset-[160%] rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(255,214,140,.55), transparent)' }} />
              <div className="absolute left-[34%] top-0 h-[26%] w-[32%] rounded-sm" style={{ background: BRASS, boxShadow: '0 2px 4px rgba(0,0,0,.35)' }} />
              <div className="absolute left-[18%] top-[22%] h-[64%] w-[64%] rounded-b-[40%] rounded-t-md" style={{ background: 'linear-gradient(180deg, #FFF3CF, #FFD98F)', boxShadow: '0 0 18px 6px rgba(255,214,140,.7), inset 0 -6px 8px rgba(214,160,70,.5)' }} />
            </div>
            {/* placa en la pared */}
            <div className="absolute left-[75%] top-[38%] w-[17%] rounded-[3px] px-[1.2%] py-[1.6%] text-center" style={{ background: BRASS, boxShadow: '0 3px 5px rgba(30,43,44,.4), inset 0 0 0 1px rgba(255,255,255,.35)', fontSize: w * 0.019, lineHeight: 1.2 }}>
              <p className="font-display font-semibold text-[#3A2E12]">{professionalName}</p>
              <p className="mt-[3%] uppercase tracking-[0.1em] text-[#3A2E12]/80" style={{ fontSize: '0.8em' }}>{specialty}</p>
            </div>
          </motion.div>

          {/* ───── Puerta: marco, vano con interior, hoja y herrajes ───── */}
          <motion.div className="absolute left-[30%] top-[15%] h-[69%] w-[40%]" style={{ x: doorX, y: doorY, perspective: w * 1.7 }}>
            {/* resplandor que se derrama sobre el piso al abrir */}
            <motion.div className="pointer-events-none absolute left-[-14%] right-[-14%] top-[99%] h-[34%]" initial={false} animate={{ opacity: open ? 1 : state === 'ajar' ? 0.35 : 0 }} transition={{ duration: 0.6 }}
              style={{ clipPath: 'polygon(14% 0, 86% 0, 112% 100%, -12% 100%)', background: 'linear-gradient(180deg, rgba(255,232,170,.95), rgba(255,232,170,0))', filter: 'blur(2px)' }} />
            {/* sombra de contacto en el piso */}
            <div className="absolute -bottom-[1.2%] left-[-12%] right-[-12%] h-[3%] rounded-[50%] bg-black/35 blur-[6px]" />

            {/* moldura superior (cornisa) y marco biselado */}
            <div className="absolute -top-[7.2%] left-[-13%] right-[-13%] h-[3.4%] rounded-[2px]" style={{ background: 'linear-gradient(180deg, #FFFDF6, #EDE5D2)', boxShadow: '0 5px 8px -2px rgba(30,43,44,.4), inset 0 -2px 0 rgba(0,0,0,.08)' }} />
            <div className="absolute -top-[4%] bottom-0 left-[-8%] right-[-8%] rounded-[2px]" style={{ background: 'linear-gradient(135deg, #FFFDF6 0%, #F1EADA 55%, #DDD3BC 100%)', boxShadow: 'inset 2px 2px 0 rgba(255,255,255,.9), inset -2px -2px 0 rgba(0,0,0,.14), 0 10px 18px -6px rgba(30,43,44,.45)' }} />

            {/* vano (recortado) con el interior y la sombra de las jambas */}
            <div className="absolute inset-0 overflow-hidden bg-[#2A2A24]">
              <motion.div className="absolute -inset-[30%]" animate={{ scale: open && !reduce ? 0.7 : 1 }} transition={dolly}><Interior /></motion.div>
              <motion.div className="absolute inset-0" initial={false} animate={{ opacity: open ? 0 : 1 }} transition={{ duration: 0.5 }} style={{ background: '#1E2B2C' }} />
              <div className="absolute inset-0" style={{ boxShadow: 'inset 14px 0 22px -10px rgba(0,0,0,.6), inset -10px 0 18px -10px rgba(0,0,0,.35), inset 0 16px 20px -10px rgba(0,0,0,.55)' }} />
            </div>

            {/* hoja */}
            <motion.div
              className="absolute inset-0" style={{ transformOrigin: 'left center', transformStyle: 'preserve-3d' }}
              initial={false} animate={{ rotateY: angle }} transition={{ duration: open ? 0.75 : 0.45, ease: EASE_INOUT }}
            >
              {/* cara */}
              <div className="absolute inset-0 overflow-hidden rounded-[2px]" style={{ background: 'linear-gradient(105deg, #1F5E67 0%, #25707A 48%, #1B5A62 100%)', boxShadow: 'inset 0 0 0 1px rgba(255,255,255,.06), inset -12px 0 22px -14px rgba(0,0,0,.45)' }}>
                <div className="absolute inset-0 opacity-[.16] mix-blend-multiply" style={{ backgroundImage: GRAIN, backgroundSize: '180px' }} />
                {/* paneles en relieve: borde claro arriba-izquierda, oscuro abajo-derecha */}
                {[[9, 7, 36, 36], [55, 7, 36, 36], [9, 55, 36, 38], [55, 55, 36, 38]].map(([l, t, pw, ph], i) => (
                  <div key={i} className="absolute rounded-[3px]" style={{ left: `${l}%`, top: `${t}%`, width: `${pw}%`, height: `${ph}%`, boxShadow: '0 0 0 3px rgba(18,63,69,.55), 0 0 0 4px rgba(255,255,255,.12), inset 3px 3px 5px rgba(0,0,0,.4), inset -2px -2px 4px rgba(255,255,255,.1)', background: 'linear-gradient(135deg, rgba(0,0,0,.1), rgba(255,255,255,.07))' }} />
                ))}
                {/* número */}
                <div className="absolute left-1/2 top-[45.5%] -translate-x-1/2 rounded-[2px] px-[3%] py-[0.6%] font-display font-semibold text-[#3A2E12]" style={{ background: BRASS, fontSize: w * 0.022, boxShadow: '0 2px 3px rgba(0,0,0,.4)' }}>14</div>
                {/* picaporte: roseta y palanca */}
                <div className="absolute right-[7%] top-[47%] h-[4.6%] w-[11%]">
                  <div className="absolute right-0 top-1/2 aspect-square h-[130%] -translate-y-1/2 rounded-full" style={{ background: BRASS, boxShadow: '0 3px 5px rgba(0,0,0,.5), inset 0 1px 1px rgba(255,255,255,.7)' }} />
                  <div className="absolute right-[8%] top-[20%] h-[60%] w-[150%] -translate-x-[5%] rounded-full" style={{ background: BRASS, boxShadow: '0 3px 4px rgba(0,0,0,.5), inset 0 1px 1px rgba(255,255,255,.7)' }} />
                </div>
                <div className="absolute right-[8.4%] top-[56%] h-[3%] w-[3.4%] rounded-[3px]" style={{ background: BRASS, boxShadow: '0 2px 3px rgba(0,0,0,.4)' }} />
                {/* bisagras */}
                {[10, 47, 86].map((t) => <div key={t} className="absolute left-0 h-[6%] w-[3.2%] rounded-r-[2px]" style={{ top: `${t}%`, background: BRASS, boxShadow: '1px 1px 2px rgba(0,0,0,.5)' }} />)}
                {/* sombra propia: se oscurece al abrir */}
                <motion.div className="absolute inset-0 bg-black" initial={false} animate={{ opacity: open ? 0.4 : state === 'ajar' ? 0.12 : 0 }} transition={{ duration: 0.55 }} />
              </div>
              {/* canto de la hoja (espesor): visible cuando gira hacia el visitante */}
              <div className="absolute right-0 top-0 h-full w-[3.2%]" style={{ transformOrigin: 'right center', transform: 'rotateY(-90deg)', background: 'linear-gradient(90deg, #123F45, #0E3237)' }} />
            </motion.div>
          </motion.div>

          {/* felpudo */}
          <motion.div className="absolute left-[34%] top-[89%] h-[6%] w-[32%]" style={{ x: doorX }}>
            <div className="h-full w-full" style={{ clipPath: 'polygon(6% 0, 94% 0, 100% 100%, 0 100%)', background: 'repeating-linear-gradient(90deg, #123F45 0 3px, #1B5A62 3px 6px)', boxShadow: '0 4px 6px rgba(0,0,0,.4)' }} />
          </motion.div>
        </motion.div>

        {/* viñeta y grano: unifican la escena y le dan atmósfera */}
        <div className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(120% 100% at 50% 42%, transparent 55%, rgba(30,43,44,.34) 100%)' }} />
        <div className="pointer-events-none absolute inset-0 opacity-[.09] mix-blend-multiply" style={{ backgroundImage: GRAIN, backgroundSize: '180px' }} />
      </div>

      {/* El interior llena la pantalla y recién ahí se navega. */}
      {open && (
        <motion.div
          aria-hidden className="pointer-events-none fixed inset-0 z-50"
          style={{ background: 'radial-gradient(120% 90% at 50% 45%, #FFF8E2 0%, #F7EBCB 60%, #F0E2BC 100%)' }}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }}
          transition={reduce ? { duration: 0.01 } : { delay: 0.72, duration: 0.32, ease: 'easeIn' }}
          onAnimationComplete={onEntered}
        />
      )}
    </>
  );
}
