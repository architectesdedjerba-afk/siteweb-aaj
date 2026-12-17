/**
 * Animated drawing of the gesture asked at each capture step, plus the
 * matching highlight drawn inside the on-screen card guide.
 *
 * Card layout (portrait, as printed): name at the top, matricule, validity,
 * QR code at the bottom. Zones are in % of the card, shared by both drawings.
 */

type Zone = { x: number; y: number; w: number; h: number };

const ZONES: Record<string, Zone> = {
  cover_name: { x: 6, y: 5, w: 88, h: 13 },
  cover_matricule: { x: 18, y: 27, w: 64, h: 14 },
  cover_validity: { x: 22, y: 45, w: 56, h: 13 },
  thumb_qr: { x: 22, y: 62, w: 56, h: 32 },
  cover_qr: { x: 22, y: 62, w: 56, h: 32 },
};

const TILTS: Record<string, number> = {
  tilt_left: -35,
  tilt_right: 35,
};

const STYLES = `
@keyframes aaj-finger-in {
  0%, 12% { transform: translate(var(--fx0), var(--fy0)); opacity: 0; }
  30% { opacity: 1; }
  45%, 80% { transform: translate(var(--fx1), var(--fy1)); opacity: 1; }
  100% { transform: translate(var(--fx0), var(--fy0)); opacity: 0; }
}
@keyframes aaj-zone-pulse {
  0%, 100% { opacity: .35; }
  50% { opacity: 1; }
}
@keyframes aaj-tilt {
  0%, 15% { transform: perspective(260px) rotateY(0deg); }
  45%, 75% { transform: perspective(260px) rotateY(var(--tilt)); }
  100% { transform: perspective(260px) rotateY(0deg); }
}
.aaj-finger { animation: aaj-finger-in 2.4s ease-in-out infinite; }
.aaj-zone { animation: aaj-zone-pulse 1.2s ease-in-out infinite; }
.aaj-tilt { animation: aaj-tilt 2.4s ease-in-out infinite; transform-origin: 50% 50%; }
@media (prefers-reduced-motion: reduce) {
  .aaj-finger, .aaj-zone, .aaj-tilt { animation: none; }
  .aaj-finger { transform: translate(var(--fx1), var(--fy1)); }
}
`;

const W = 60;
const H = 95;

/** Small animated card showing the gesture to perform. */
export const StepAnimation = ({ stepId }: { stepId: string }) => {
  const zone = ZONES[stepId];
  const tilt = TILTS[stepId];

  // Finger tip lands on the centre of the zone, coming from the bottom right.
  const cx = zone ? ((zone.x + zone.w / 2) / 100) * W : 0;
  const cy = zone ? ((zone.y + zone.h / 2) / 100) * H : 0;
  const fingerVars = zone
    ? ({
        '--fx0': `${W + 14}px`,
        '--fy0': `${H + 10}px`,
        '--fx1': `${cx}px`,
        '--fy1': `${cy}px`,
      } as React.CSSProperties)
    : undefined;

  return (
    <div className="shrink-0 w-[84px] h-[118px] flex items-center justify-center" aria-hidden="true">
      <style>{STYLES}</style>
      <div
        className={tilt !== undefined ? 'aaj-tilt' : undefined}
        style={tilt !== undefined ? ({ '--tilt': `${tilt}deg` } as React.CSSProperties) : undefined}
      >
        <svg width={W + 20} height={H + 20} viewBox={`-10 -10 ${W + 20} ${H + 20}`} overflow="visible">
          {/* Card */}
          <rect x="0" y="0" width={W} height={H} rx="5" fill="#13254f" stroke="#c7d2fe" strokeWidth="1" />
          {/* Name */}
          <rect x="9" y="10" width="42" height="4" rx="1" fill="#e2e8f0" />
          {/* Matricule */}
          <rect x="20" y="27" width="20" height="2.4" rx="1" fill="#94a3b8" />
          <rect x="14" y="32" width="32" height="4" rx="1" fill="#e2e8f0" />
          {/* Validity */}
          <rect x="21" y="44" width="18" height="2.4" rx="1" fill="#94a3b8" />
          <rect x="17" y="49" width="26" height="4" rx="1" fill="#e2e8f0" />
          {/* QR code */}
          <g fill="#cbd5e1">
            {Array.from({ length: 36 }).map((_, i) => {
              const col = i % 6;
              const row = Math.floor(i / 6);
              return (i * 7) % 5 < 3 ? (
                <rect key={i} x={16 + col * 4.6} y={60 + row * 4.6} width="3" height="3" rx="0.6" />
              ) : null;
            })}
          </g>
          {/* Highlighted zone */}
          {zone && (
            <rect
              className="aaj-zone"
              x={(zone.x / 100) * W}
              y={(zone.y / 100) * H}
              width={(zone.w / 100) * W}
              height={(zone.h / 100) * H}
              rx="2"
              fill="none"
              stroke="#fbbf24"
              strokeWidth="1.6"
            />
          )}
          {/* Finger: an elongated pad, tip at (0,0), coming from bottom right */}
          {zone && (
            <g className="aaj-finger" style={fingerVars}>
              <g transform="rotate(-35)">
                <rect x="-6" y="-4" width="12" height="40" rx="6" fill="#f2c6a0" stroke="#7c4a2d" strokeWidth="0.8" />
                <rect x="-3.6" y="-2" width="7.2" height="8" rx="3" fill="#fde7d4" />
              </g>
            </g>
          )}
        </svg>
      </div>
    </div>
  );
};

/** Pulsing highlight of the zone to touch, drawn inside the camera guide. */
export const GuideZone = ({ stepId }: { stepId: string }) => {
  const zone = ZONES[stepId];
  if (!zone) return null;
  return (
    <>
      <style>{STYLES}</style>
      <div
        className="aaj-zone absolute rounded-lg border-[3px] border-amber-400 bg-amber-300/15"
        style={{ left: `${zone.x}%`, top: `${zone.y}%`, width: `${zone.w}%`, height: `${zone.h}%` }}
      />
    </>
  );
};
