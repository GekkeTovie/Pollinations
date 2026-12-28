import type { KeyboardEvent, ReactNode } from 'react';
import type { PartId } from '../data/lockParts';
import {
  BLADE_BOTTOM_Y,
  blockingStacks,
  CHAMBER_TOP_Y,
  DRIVER_LENGTH,
  isOpen,
  keyForTurnState,
  RIDGE_Y,
  SHEAR_Y,
  springPath,
  stackPositions,
  STACK_X,
  WRONG_STACK_INDEX,
  type TurnState,
} from '../engine/lock';

export interface DiagramProps {
  selectedId: PartId | null;
  onSelect: (id: PartId) => void;
}

interface PartGroupProps extends DiagramProps {
  id: PartId;
  label: string;
  className?: string;
  children: ReactNode;
}

function PartGroup({ id, label, selectedId, onSelect, className, children }: PartGroupProps) {
  const selected = selectedId === id;
  const handleKey = (event: KeyboardEvent<SVGGElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(id);
    }
  };
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`Part: ${label}`}
      aria-pressed={selected}
      data-testid={`part-${id}`}
      data-part={id}
      className={`part${selected ? ' is-selected' : ''}${className ? ` ${className}` : ''}`}
      onClick={() => onSelect(id)}
      onKeyDown={handleKey}
    >
      {children}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Stage 0: the whole lock                                             */
/* ------------------------------------------------------------------ */

export function WholeLock({ selectedId, onSelect }: DiagramProps) {
  return (
    <svg
      className="diagram-svg whole-lock"
      viewBox="0 0 720 520"
      role="group"
      aria-label="A closed five-pin brass padlock on the workbench"
      data-testid="diagram-whole"
    >
      <defs>
        <radialGradient id="wb-glow" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor="#f5cf86" stopOpacity="0.22" />
          <stop offset="60%" stopColor="#f5cf86" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#f5cf86" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="wb-steel" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#eef3f8" />
          <stop offset="45%" stopColor="#b9c7d5" />
          <stop offset="100%" stopColor="#7d8d9d" />
        </linearGradient>
        <linearGradient id="wb-brass" x1="0" y1="0" x2="1" y2="0.2">
          <stop offset="0%" stopColor="#f2c873" />
          <stop offset="38%" stopColor="#dba850" />
          <stop offset="78%" stopColor="#b38136" />
          <stop offset="100%" stopColor="#93672a" />
        </linearGradient>
      </defs>

      <g pointerEvents="none">
        <circle cx="360" cy="292" r="238" fill="url(#wb-glow)" />
        <circle cx="360" cy="300" r="212" fill="none" stroke="#e0ad52" strokeOpacity="0.14" strokeDasharray="3 9" />
        <line x1="70" y1="300" x2="650" y2="300" stroke="#e0ad52" strokeOpacity="0.1" />
        <ellipse cx="360" cy="496" rx="215" ry="13" fill="#070b10" fillOpacity="0.65" />
      </g>

      <PartGroup id="shackle" label="the shackle" selectedId={selectedId} onSelect={onSelect}>
        <path
          d="M 300 244 L 300 150 A 60 60 0 0 1 420 150 L 420 244"
          fill="none"
          stroke="#1d2733"
          strokeWidth="28"
          strokeLinecap="round"
        />
        <path
          d="M 300 244 L 300 150 A 60 60 0 0 1 420 150 L 420 244"
          fill="none"
          stroke="url(#wb-steel)"
          strokeWidth="22"
          strokeLinecap="round"
        />
        <path
          d="M 300 158 A 60 60 0 0 1 384 101"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.5"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <rect x="288" y="210" width="24" height="10" rx="3" fill="#2b3644" />
        <rect x="408" y="210" width="24" height="10" rx="3" fill="#2b3644" />
        <rect className="hit" x="272" y="72" width="176" height="180" rx="24" />
        <rect className="sel-ring" x="268" y="70" width="184" height="184" rx="30" />
      </PartGroup>

      <PartGroup id="body" label="the body" selectedId={selectedId} onSelect={onSelect}>
        <rect x="250" y="228" width="220" height="212" rx="30" fill="url(#wb-brass)" stroke="#38270f" strokeWidth="3" />
        <rect
          x="262"
          y="240"
          width="196"
          height="188"
          rx="22"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.26"
          strokeWidth="2"
        />
        <path
          d="M 280 262 C 294 250 318 247 344 247"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.4"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <rect x="250" y="416" width="220" height="24" rx="12" fill="#4a3314" fillOpacity="0.28" />
        <circle cx="276" cy="256" r="4" fill="#8a652b" stroke="#5b4218" strokeWidth="1.5" />
        <circle cx="444" cy="256" r="4" fill="#8a652b" stroke="#5b4218" strokeWidth="1.5" />
        <circle cx="276" cy="418" r="4" fill="#8a652b" stroke="#5b4218" strokeWidth="1.5" />
        <circle cx="444" cy="418" r="4" fill="#8a652b" stroke="#5b4218" strokeWidth="1.5" />
        <rect className="hit" x="250" y="228" width="220" height="212" rx="30" />
        <rect className="sel-ring" x="243" y="221" width="234" height="226" rx="36" />
      </PartGroup>

      <g pointerEvents="none" className="svg-labels">
        <text x="360" y="304" textAnchor="middle" fontSize="12" letterSpacing="2.4" fill="#4a3314" fontWeight="700">
          BRASS
        </text>
      </g>

      <PartGroup id="keyway" label="the keyway" selectedId={selectedId} onSelect={onSelect}>
        <circle cx="360" cy="366" r="39" fill="#27313d" stroke="#3a2910" strokeWidth="4" />
        <circle cx="360" cy="366" r="39" fill="none" stroke="#f0c36a" strokeWidth="2.5" />
        <circle cx="360" cy="366" r="29" fill="#10161d" />
        <circle cx="360" cy="358" r="8" fill="#eccb8d" />
        <path d="M 355 362 L 365 362 L 370 388 L 350 388 Z" fill="#eccb8d" />
        <circle className="hit" cx="360" cy="366" r="48" />
        <circle className="sel-ring" cx="360" cy="366" r="47" />
      </PartGroup>

      {/* the key lying on the bench */}
      <PartGroup id="key" label="the key" selectedId={selectedId} onSelect={onSelect}>
        <g transform="rotate(-10 190 468)">
          <rect className="hit" x="126" y="438" width="192" height="62" rx="20" />
          <circle cx="160" cy="468" r="22" fill="none" stroke="#33240f" strokeWidth="13" />
          <circle cx="160" cy="468" r="22" fill="none" stroke="#dcb46b" strokeWidth="9" />
          <path d="M 145 456 A 21 21 0 0 1 171 450" fill="none" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="3" strokeLinecap="round" />
          <path
            d="M 182 462 L 306 462 L 306 474 L 298 474 L 294 467 L 284 467 L 280 474 L 264 474 L 260 466 L 248 466 L 244 474 L 230 474 L 226 468 L 216 468 L 212 474 L 196 474 L 192 470 L 188 470 L 184 474 L 182 474 Z"
            fill="url(#wb-steel)"
            stroke="#2b3644"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <line x1="190" y1="465.5" x2="300" y2="465.5" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="1.6" strokeLinecap="round" />
          <rect className="sel-ring" x="122" y="432" width="200" height="74" rx="24" />
        </g>
      </PartGroup>

      {/* paper tag tied to the shackle */}
      <g pointerEvents="none" transform="rotate(7 560 112)" aria-hidden="true">
        <path d="M 418 182 C 448 164 478 140 506 124" fill="none" stroke="#c9b892" strokeWidth="1.8" strokeDasharray="3 4" />
        <rect x="500" y="86" width="134" height="54" rx="6" fill="#f4ead6" stroke="#c9b892" strokeWidth="1.5" />
        <circle cx="512" cy="98" r="3.4" fill="#141c25" />
        <text x="569" y="110" textAnchor="middle" fontSize="12" fontWeight="700" letterSpacing="1.6" fill="#3a2c17">
          BENCH No. 5
        </text>
        <text x="569" y="127" textAnchor="middle" fontSize="11" fill="#6a5636">
          five-pin brass padlock
        </text>
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Stages 1 and 3: the cutaway                                         */
/* ------------------------------------------------------------------ */

function keyOutline(cuts: number[], ridgeY: number, bottomY: number, startX: number, endX: number): string {
  const points: Array<[number, number]> = [
    [startX, bottomY],
    [startX, ridgeY],
  ];
  cuts.forEach((cutY, index) => {
    const cx = STACK_X[index];
    points.push([cx - 16, ridgeY], [cx - 10, cutY], [cx + 10, cutY], [cx + 16, ridgeY]);
  });
  points.push([endX, ridgeY], [endX, bottomY]);
  return `${points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ')} Z`;
}

export interface CutawayProps extends DiagramProps {
  turn: TurnState;
  /** 'open' is the plain cutaway; 'turn' shows the working key and the turn states. */
  mode: 'open' | 'turn';
}

export function Cutaway({ turn, mode, selectedId, onSelect }: CutawayProps) {
  const keyKind = mode === 'turn' ? keyForTurnState(turn) : 'right';
  const stacks = stackPositions(keyKind);
  const open = mode === 'turn' && isOpen(turn);
  const wrong = keyKind === 'wrong';
  const blocking = blockingStacks(keyKind);
  const cuts = stacks.map((stack) => stack.keySurfaceY);
  const blade = keyOutline(cuts, RIDGE_Y, BLADE_BOTTOM_Y, 122, 610);
  const ringBlade = keyOutline(cuts, RIDGE_Y - 5, BLADE_BOTTOM_Y + 5, 117, 615);
  const springTop = CHAMBER_TOP_Y + 8;
  const driverRingTop = Math.min(...stacks.map((stack) => stack.driverTopY)) - 6;
  const driverRingBottom = Math.max(...stacks.map((stack) => stack.driverBottomY)) + 6;
  const pinRingTop = Math.min(...stacks.map((stack) => stack.keyPinTopY)) - 6;
  const pinRingBottom = Math.max(...stacks.map((stack) => stack.keySurfaceY)) + 6;

  return (
    <svg
      className={`diagram-svg cutaway${open ? ' is-open' : ''}${wrong ? ' is-wrong' : ''}`}
      viewBox="0 0 760 540"
      role="group"
      aria-label="Cutaway diagram of the padlock with five pin stacks"
      data-testid="diagram-cutaway"
    >
      <defs>
        <linearGradient id="cw-brass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#d9aa58" />
          <stop offset="45%" stopColor="#bd8c40" />
          <stop offset="100%" stopColor="#8a6229" />
        </linearGradient>
        <linearGradient id="cw-steel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e8eff5" />
          <stop offset="50%" stopColor="#b3c1cf" />
          <stop offset="100%" stopColor="#7f8f9f" />
        </linearGradient>
        <linearGradient id="cw-steel-blade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#d7e2ec" />
          <stop offset="55%" stopColor="#a9b8c7" />
          <stop offset="100%" stopColor="#8494a4" />
        </linearGradient>
        <linearGradient id="cw-pin-steel" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#dfe8f0" />
          <stop offset="50%" stopColor="#a7b6c5" />
          <stop offset="100%" stopColor="#7b8b9b" />
        </linearGradient>
        <linearGradient id="cw-brass-pin" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#f6d489" />
          <stop offset="55%" stopColor="#d8a64c" />
          <stop offset="100%" stopColor="#a57832" />
        </linearGradient>
        <linearGradient id="cw-plug" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#64788c" />
          <stop offset="55%" stopColor="#4b5d70" />
          <stop offset="100%" stopColor="#364656" />
        </linearGradient>
        <linearGradient id="cw-red-pin" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#ff9d86" />
          <stop offset="55%" stopColor="#e9614a" />
          <stop offset="100%" stopColor="#b23a2a" />
        </linearGradient>
      </defs>

      {/* 1. The body sits behind everything. */}
      <PartGroup id="body" label="the body" selectedId={selectedId} onSelect={onSelect}>
        <rect x="76" y="228" width="624" height="262" rx="28" fill="url(#cw-brass)" stroke="#2c1f0d" strokeWidth="3" />
        <path
          d="M 108 246 C 170 236 250 236 330 236"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.3"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <rect className="hit" x="76" y="228" width="624" height="262" rx="28" />
        <rect className="sel-ring" x="69" y="221" width="638" height="276" rx="34" />
      </PartGroup>

      {/* 2. Static cutaway interior. */}
      <g pointerEvents="none" className="svg-labels">
        <rect x="104" y="254" width="568" height="216" rx="14" fill="#0f1720" stroke="#6b4e22" strokeWidth="2.5" />
        <rect x="129" y="223" width="22" height="12" rx="3" fill="#281c0c" />
        <rect x="197" y="223" width="22" height="12" rx="3" fill="#281c0c" />
        {/* linkage from the cam to the locking bolts (simplified) */}
        <path
          d="M 620 406 L 654 406 L 654 244 L 104 244 L 104 292 M 236 244 L 236 292"
          fill="none"
          stroke="#9fb2c5"
          strokeOpacity="0.34"
          strokeWidth="2"
          strokeDasharray="5 5"
        />
        {/* pin chambers in the housing and in the plug */}
        {stacks.map((stack) => (
          <g key={stack.index}>
            <rect
              x={stack.cx - 15}
              y={CHAMBER_TOP_Y}
              width="30"
              height={SHEAR_Y - CHAMBER_TOP_Y}
              rx="3"
              fill="#0b1219"
              stroke="#33465a"
              strokeWidth="1.5"
            />
            <rect x={stack.cx - 13} y={SHEAR_Y} width="26" height="40" rx="2" fill="#1b2632" stroke="#3d4e60" strokeWidth="1" />
            <text x={stack.cx} y={CHAMBER_TOP_Y - 7} textAnchor="middle" fontSize="11" fill="#d8c39b" fillOpacity="0.9">
              {stack.number}
            </text>
          </g>
        ))}
        <text x="84" y="524" fontSize="11" letterSpacing="1.6" fill="#c9b184" fillOpacity="0.8">
          CUTAWAY · SCHEMATIC, NOT TO SCALE
        </text>
      </g>

      {/* 3. Shackle (lifts when open). */}
      <PartGroup id="shackle" label="the shackle" selectedId={selectedId} onSelect={onSelect} className="shackle">
        <path
          d="M 140 330 L 140 168 A 34 34 0 0 1 208 168 L 208 330"
          fill="none"
          stroke="#18212c"
          strokeWidth="25"
          strokeLinecap="round"
        />
        <path
          d="M 140 330 L 140 168 A 34 34 0 0 1 208 168 L 208 330"
          fill="none"
          stroke="url(#cw-steel)"
          strokeWidth="19"
          strokeLinecap="round"
        />
        <path d="M 142 168 A 32 32 0 0 1 196 143" fill="none" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="4" strokeLinecap="round" />
        <rect x="129" y="298" width="22" height="18" rx="3" fill="#0c1218" stroke="#33465a" strokeWidth="1" />
        <rect x="197" y="298" width="22" height="18" rx="3" fill="#0c1218" stroke="#33465a" strokeWidth="1" />
        <rect className="hit" x="118" y="120" width="114" height="216" rx="18" />
        <rect className="sel-ring" x="112" y="116" width="126" height="226" rx="22" />
      </PartGroup>

      {/* 4. Shackle spring, coiled around the left shackle leg. */}
      <PartGroup id="shackle-spring" label="the shackle spring" selectedId={selectedId} onSelect={onSelect}>
        <path
          d="M 124 230 C 158 236 158 244 124 250 C 158 256 158 264 124 270 C 158 276 158 284 124 290 C 156 294 156 298 126 300"
          fill="none"
          stroke="#f0dba6"
          strokeWidth="3.4"
          strokeLinecap="round"
        />
        <rect className="hit" x="112" y="226" width="58" height="76" rx="10" />
        <rect className="sel-ring" x="108" y="222" width="66" height="84" rx="14" />
      </PartGroup>

      {/* 5. Plug. */}
      <PartGroup id="plug" label="the plug" selectedId={selectedId} onSelect={onSelect}>
        <rect x="250" y={SHEAR_Y} width="354" height="70" rx="12" fill="url(#cw-plug)" stroke="#a9bccd" strokeWidth="2" />
        <line x1="262" y1={SHEAR_Y + 7} x2="592" y2={SHEAR_Y + 7} stroke="#dfe8f0" strokeOpacity="0.28" strokeWidth="2.5" strokeLinecap="round" />
        <rect className="hit" x="250" y={SHEAR_Y + 2} width="52" height="62" rx="10" />
        <rect className="sel-ring" x="244" y={SHEAR_Y - 6} width="366" height="82" rx="16" />
      </PartGroup>

      {/* 6. Cam (rotates when the plug turns). */}
      <PartGroup id="cam" label="the cam" selectedId={selectedId} onSelect={onSelect} className="cam">
        <g className="cam-arm">
          <rect x="610" y="404" width="50" height="28" rx="12" fill="url(#cw-steel)" stroke="#23303d" strokeWidth="2" />
          <rect x="646" y="410" width="14" height="16" rx="4" fill="#c5d2df" stroke="#23303d" strokeWidth="1.5" />
          <circle cx="620" cy="418" r="6" fill="#2a3644" stroke="#eef3f8" strokeWidth="1.6" />
        </g>
        <rect className="hit" x="604" y="392" width="64" height="52" rx="10" />
        <rect className="sel-ring" x="600" y="388" width="72" height="60" rx="16" />
      </PartGroup>

      {/* 7. Locking bolts (slide out of the notches when open). */}
      <PartGroup id="locking-bolts" label="the locking bolts" selectedId={selectedId} onSelect={onSelect} className="bolts">
        <g className="bolt bolt-left">
          <rect x="98" y="298" width="46" height="18" rx="4" fill="url(#cw-steel)" stroke="#23303d" strokeWidth="2" />
          <rect className="hit" x="90" y="288" width="60" height="38" rx="10" />
          <rect className="sel-ring" x="86" y="284" width="68" height="46" rx="13" />
        </g>
        <g className="bolt bolt-right">
          <rect x="208" y="298" width="54" height="18" rx="4" fill="url(#cw-steel)" stroke="#23303d" strokeWidth="2" />
          <rect className="hit" x="200" y="288" width="68" height="38" rx="10" />
          <rect className="sel-ring" x="196" y="284" width="76" height="46" rx="13" />
        </g>
      </PartGroup>

      {/* 8. The key. */}
      <PartGroup id="key" label="the key" selectedId={selectedId} onSelect={onSelect}>
        <path d={blade} fill="url(#cw-steel-blade)" stroke="#26323f" strokeWidth="2" strokeLinejoin="round" />
        <circle cx="86" cy="430" r="25" fill="none" stroke="#33240f" strokeWidth="13" />
        <circle cx="86" cy="430" r="25" fill="none" stroke="#d9b36a" strokeWidth="9" />
        <path d="M 70 417 A 22 22 0 0 1 97 409" fill="none" stroke="#ffffff" strokeOpacity="0.45" strokeWidth="3" strokeLinecap="round" />
        <path className="hit" d={blade} />
        <circle className="hit" cx="86" cy="430" r="35" />
        <path className="sel-ring" d={ringBlade} fill="none" />
        <circle className="sel-ring" cx="86" cy="430" r="34" />
      </PartGroup>

      {/* 9. Springs. */}
      <PartGroup id="springs" label="the pin springs" selectedId={selectedId} onSelect={onSelect}>
        {stacks.map((stack) => (
          <path
            key={stack.index}
            d={springPath(stack)}
            fill="none"
            stroke={wrong && stack.index === WRONG_STACK_INDEX ? '#ffc0b0' : '#ecd39a'}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
        <rect className="hit" x="296" y={CHAMBER_TOP_Y} width="284" height={springTop + 54 - CHAMBER_TOP_Y} rx="12" />
        <rect className="sel-ring" x="292" y={CHAMBER_TOP_Y - 2} width="292" height={springTop + 64 - CHAMBER_TOP_Y} rx="16" />
      </PartGroup>

      {/* 10. Driver pins. */}
      <PartGroup id="driver-pins" label="the driver pins" selectedId={selectedId} onSelect={onSelect}>
        {stacks.map((stack) => {
          const blocked = wrong && stack.index === WRONG_STACK_INDEX;
          return (
            <g key={stack.index}>
              <rect
                x={stack.cx - 11}
                y={stack.driverTopY}
                width="22"
                height={DRIVER_LENGTH}
                rx="4"
                fill={blocked ? 'url(#cw-red-pin)' : 'url(#cw-pin-steel)'}
                stroke={blocked ? '#ffc1b3' : '#2b3947'}
                strokeWidth="1.5"
              />
              <line
                x1={stack.cx - 4}
                y1={stack.driverTopY + 5}
                x2={stack.cx - 4}
                y2={stack.driverBottomY - 5}
                stroke="#ffffff"
                strokeOpacity="0.3"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <rect className="hit" x={stack.cx - 16} y={stack.driverTopY - 3} width="32" height={DRIVER_LENGTH + 6} />
            </g>
          );
        })}
        <rect className="sel-ring" x="292" y={driverRingTop} width="292" height={driverRingBottom - driverRingTop} rx="14" />
      </PartGroup>

      {/* 11. Key pins. */}
      <PartGroup id="key-pins" label="the key pins" selectedId={selectedId} onSelect={onSelect}>
        {stacks.map((stack) => {
          const blocked = wrong && stack.index === WRONG_STACK_INDEX;
          return (
            <g key={stack.index}>
              <rect
                x={stack.cx - 11}
                y={stack.keyPinTopY}
                width="22"
                height={stack.keyPinLength}
                rx="5"
                fill="url(#cw-brass-pin)"
                stroke={blocked ? '#ffc1b3' : '#3a2910'}
                strokeWidth="1.5"
              />
              <line
                x1={stack.cx - 4}
                y1={stack.keyPinTopY + 4}
                x2={stack.cx - 4}
                y2={stack.keySurfaceY - 5}
                stroke="#ffffff"
                strokeOpacity="0.32"
                strokeWidth="2.4"
                strokeLinecap="round"
              />
              <rect className="hit" x={stack.cx - 16} y={stack.keyPinTopY - 2} width="32" height={stack.keyPinLength + 4} />
            </g>
          );
        })}
        <rect className="sel-ring" x="292" y={pinRingTop} width="292" height={pinRingBottom - pinRingTop} rx="14" />
      </PartGroup>

      {/* 12. Shear line. */}
      <PartGroup id="shear-line" label="the shear line" selectedId={selectedId} onSelect={onSelect}>
        <line x1="250" y1={SHEAR_Y} x2="604" y2={SHEAR_Y} stroke="#ffd98a" strokeWidth="2.5" strokeDasharray="8 7" />
        <text x="254" y={SHEAR_Y - 6} fontSize="10.5" fontWeight="700" fill="#ffd98a" letterSpacing="0.4">
          shear line
        </text>
        <rect className="hit" x="252" y={SHEAR_Y - 18} width="46" height="36" rx="6" />
        <rect className="hit" x="576" y={SHEAR_Y - 18} width="28" height="36" rx="6" />
        {[334, 394, 454, 514].map((x) => (
          <rect key={x} className="hit" x={x} y={SHEAR_Y - 14} width="28" height="28" rx="6" />
        ))}
        <rect className="sel-ring" x="246" y={SHEAR_Y - 5} width="362" height="10" rx="5" />
      </PartGroup>

      {/* 13. Wrong-key warning. */}
      {blocking.length > 0 && (
        <g pointerEvents="none" aria-hidden="true">
          <rect x="402" y="232" width="72" height="18" rx="9" fill="#3a1410" stroke="#ef7458" strokeWidth="1.3" />
          <text x="438" y="245" textAnchor="middle" fontSize="10" fontWeight="700" fill="#ffb4a3" letterSpacing="0.6">
            BLOCKED
          </text>
          <circle cx={STACK_X[WRONG_STACK_INDEX]} cy={356} r="13" fill="#3a1410" stroke="#ef7458" strokeWidth="1.5" />
          <text x={STACK_X[WRONG_STACK_INDEX]} y="361" textAnchor="middle" fontSize="14" fontWeight="700" fill="#ffb4a3">
            !
          </text>
        </g>
      )}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Stage 2: one pin stack, magnified                                   */
/* ------------------------------------------------------------------ */

export function PinStack({ selectedId, onSelect }: DiagramProps) {
  const blade = 'M 150 418 L 150 330 L 310 330 L 332 362 L 428 362 L 450 330 L 610 330 L 610 418 Z';
  const ringBlade = 'M 145 423 L 145 325 L 313 325 L 335 357 L 425 357 L 447 325 L 615 325 L 615 423 Z';
  return (
    <svg
      className="diagram-svg pin-stack"
      viewBox="0 0 760 470"
      role="group"
      aria-label="One pin stack magnified: spring, driver pin, key pin and key cut at the shear line"
      data-testid="diagram-stack"
    >
      <defs>
        <linearGradient id="ps-plug" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#5b6f83" />
          <stop offset="55%" stopColor="#47596c" />
          <stop offset="100%" stopColor="#354555" />
        </linearGradient>
        <linearGradient id="ps-steel" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#e3ecf4" />
          <stop offset="50%" stopColor="#a8b7c6" />
          <stop offset="100%" stopColor="#7c8c9c" />
        </linearGradient>
        <linearGradient id="ps-brass" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#f6d489" />
          <stop offset="55%" stopColor="#d8a64c" />
          <stop offset="100%" stopColor="#a57832" />
        </linearGradient>
        <linearGradient id="ps-blade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#d7e2ec" />
          <stop offset="55%" stopColor="#a9b8c7" />
          <stop offset="100%" stopColor="#8494a4" />
        </linearGradient>
      </defs>

      <g pointerEvents="none" className="svg-labels">
        <rect x="70" y="40" width="620" height="232" rx="16" fill="#1a2532" stroke="#3c4d61" strokeWidth="2" />
        <rect x="70" y="272" width="620" height="164" rx="16" fill="url(#ps-plug)" stroke="#2f4052" strokeWidth="2" />
        <rect x="336" y="58" width="88" height="214" rx="5" fill="#0c141c" stroke="#3d4e60" strokeWidth="1.5" />
        <rect x="344" y="272" width="72" height="98" rx="4" fill="#182330" stroke="#3b4c5e" strokeWidth="1.2" />
        <text x="94" y="72" fontSize="11.5" letterSpacing="1.8" fill="#9fb0c2">
          HOUSING (THE BODY)
        </text>
        <text x="94" y="302" fontSize="11.5" letterSpacing="1.8" fill="#dfe8f0" fillOpacity="0.78">
          PLUG
        </text>
        {/* leader lines and labels on the right */}
        <g stroke="#f4ead6" strokeOpacity="0.4" strokeWidth="1.4">
          <line x1="462" y1="116" x2="430" y2="116" />
          <line x1="462" y1="215" x2="430" y2="215" />
          <line x1="462" y1="316" x2="430" y2="316" />
        </g>
        <text x="470" y="121" fontSize="14" fill="#f4ead6">
          spring
        </text>
        <text x="470" y="220" fontSize="14" fill="#f4ead6">
          driver pin (top)
        </text>
        <text x="470" y="321" fontSize="14" fill="#f4ead6">
          key pin (bottom)
        </text>
        <text x="380" y="448" textAnchor="middle" fontSize="13" fill="#e6d4ae">
          one key cut lifts this stack; the gap must land on the shear line
        </text>
      </g>

      {/* Spring */}
      <PartGroup id="springs" label="the pin spring" selectedId={selectedId} onSelect={onSelect}>
        <path
          d="M 358 82 L 402 94 L 358 106 L 402 118 L 358 130 L 402 142 L 358 154 L 402 166"
          fill="none"
          stroke="#f0dba6"
          strokeWidth="4.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect className="hit" x="326" y="70" width="108" height="98" rx="12" />
        <rect className="sel-ring" x="322" y="66" width="116" height="106" rx="16" />
      </PartGroup>

      {/* Driver pin */}
      <PartGroup id="driver-pins" label="the driver pin" selectedId={selectedId} onSelect={onSelect}>
        <rect x="342" y="168" width="76" height="104" rx="10" fill="url(#ps-steel)" stroke="#e2ebf3" strokeWidth="1.5" />
        <line x1="362" y1="180" x2="362" y2="260" stroke="#ffffff" strokeOpacity="0.32" strokeWidth="5" strokeLinecap="round" />
        <rect className="hit" x="328" y="158" width="104" height="120" rx="14" />
        <rect className="sel-ring" x="324" y="154" width="112" height="128" rx="18" />
      </PartGroup>

      {/* Key pin */}
      <PartGroup id="key-pins" label="the key pin" selectedId={selectedId} onSelect={onSelect}>
        <rect x="342" y="272" width="76" height="90" rx="12" fill="url(#ps-brass)" stroke="#ffe2a8" strokeWidth="1.5" />
        <line x1="362" y1="282" x2="362" y2="350" stroke="#ffffff" strokeOpacity="0.34" strokeWidth="5" strokeLinecap="round" />
        <rect className="hit" x="328" y="270" width="104" height="94" rx="14" />
        <rect className="sel-ring" x="324" y="264" width="112" height="104" rx="18" />
      </PartGroup>

      {/* Key */}
      <PartGroup id="key" label="the key" selectedId={selectedId} onSelect={onSelect}>
        <path d={blade} fill="url(#ps-blade)" stroke="#26323f" strokeWidth="2.2" strokeLinejoin="round" />
        <path className="hit" d={blade} />
        <path className="sel-ring" d={ringBlade} fill="none" />
      </PartGroup>

      {/* Shear line */}
      <PartGroup id="shear-line" label="the shear line" selectedId={selectedId} onSelect={onSelect}>
        <line x1="110" y1="272" x2="650" y2="272" stroke="#ffd98a" strokeWidth="2.6" strokeDasharray="8 7" />
        <text x="108" y="262" fontSize="13" fontWeight="700" fill="#ffd98a" letterSpacing="1.2">
          SHEAR LINE
        </text>
        <rect className="hit" x="98" y="250" width="220" height="42" rx="8" />
        <rect className="hit" x="450" y="250" width="212" height="42" rx="8" />
        <rect className="sel-ring" x="96" y="246" width="570" height="40" rx="12" />
      </PartGroup>
    </svg>
  );
}
