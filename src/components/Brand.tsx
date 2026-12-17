import type { SVGProps } from 'react';
import type { CoverArt } from '../lib/backgrounds';

export function LogoMark({ size = 34, ...props }: { size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      {...props}
    >
      <rect width="32" height="32" rx="10" fill="#1C231F" />
      <path
        d="M10.5 9.5v13"
        stroke="#F8F4EC"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path
        d="M21 9.8 12.8 16l8.2 6.2"
        stroke="#F8F4EC"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="22.6" cy="10.2" r="2.5" fill="#E0653E" />
    </svg>
  );
}

export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark />
      <span className="font-display text-[26px] font-bold leading-none tracking-[-0.04em] text-ink">
        Kando
      </span>
    </span>
  );
}

/** Abstract, ownable cover art used on board covers and faintly on the canvas. */
export function BoardArt({ art, className = '' }: { art: CoverArt; className?: string }) {
  const svgProps: SVGProps<SVGSVGElement> = {
    viewBox: '0 0 480 300',
    preserveAspectRatio: 'xMidYMid slice',
    'aria-hidden': true,
    className,
  };

  switch (art) {
    case 'sun':
      return (
        <svg {...svgProps}>
          <circle cx="358" cy="82" r="54" fill="currentColor" opacity="0.28" />
          <circle cx="358" cy="82" r="86" stroke="currentColor" strokeWidth="1.6" opacity="0.34" />
          <circle cx="358" cy="82" r="122" stroke="currentColor" strokeWidth="1.4" opacity="0.2" />
          <path
            d="M-20 242C90 208 172 212 262 238S432 278 520 228"
            stroke="currentColor"
            strokeWidth="2"
            opacity="0.3"
            fill="none"
          />
          <path
            d="M-20 268C118 236 212 252 302 268S452 288 520 260"
            stroke="currentColor"
            strokeWidth="1.6"
            opacity="0.2"
            fill="none"
          />
          <circle cx="82" cy="72" r="4" fill="currentColor" opacity="0.5" />
          <circle cx="108" cy="48" r="2.5" fill="currentColor" opacity="0.4" />
          <path d="M52 118h34M69 101v34" stroke="currentColor" strokeWidth="1.5" opacity="0.3" />
        </svg>
      );
    case 'peaks':
      return (
        <svg {...svgProps}>
          <path
            d="M-20 282 108 128l72 78L276 84l114 148 130-92v180H-20Z"
            fill="currentColor"
            opacity="0.13"
          />
          <path
            d="M-20 290 100 178l76 60 104-110 120 132 120-82"
            stroke="currentColor"
            strokeWidth="2"
            opacity="0.4"
            fill="none"
            strokeLinejoin="round"
          />
          <path
            d="M-20 305 120 232l90 40 110-84 100 94 100-46"
            stroke="currentColor"
            strokeWidth="1.5"
            opacity="0.24"
            fill="none"
            strokeLinejoin="round"
          />
          <circle cx="366" cy="70" r="26" fill="currentColor" opacity="0.24" />
          <path
            d="M58 86c14-12 30-12 44 0M78 102c7-6 16-6 23 0"
            stroke="currentColor"
            strokeWidth="1.6"
            opacity="0.35"
            fill="none"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'orbit':
      return (
        <svg {...svgProps}>
          <circle cx="352" cy="112" r="98" stroke="currentColor" strokeWidth="1.5" opacity="0.28" fill="none" />
          <circle cx="352" cy="112" r="60" fill="currentColor" opacity="0.16" />
          <ellipse
            cx="352"
            cy="112"
            rx="154"
            ry="46"
            stroke="currentColor"
            strokeWidth="1.5"
            opacity="0.34"
            fill="none"
            transform="rotate(-24 352 112)"
          />
          <circle cx="236" cy="176" r="13" fill="currentColor" opacity="0.42" />
          <circle cx="448" cy="52" r="8" fill="currentColor" opacity="0.38" />
          <circle cx="74" cy="68" r="3.5" fill="currentColor" opacity="0.5" />
          <circle cx="112" cy="42" r="2.2" fill="currentColor" opacity="0.4" />
          <circle cx="96" cy="236" r="2.4" fill="currentColor" opacity="0.3" />
        </svg>
      );
    case 'arch':
      return (
        <svg {...svgProps}>
          <path
            d="M56 310V196a102 102 0 0 1 204 0v114"
            stroke="currentColor"
            strokeWidth="2"
            opacity="0.34"
            fill="none"
          />
          <path d="M90 310V202a68 68 0 0 1 136 0v108Z" fill="currentColor" opacity="0.14" />
          <path
            d="M124 310V206a34 34 0 0 1 68 0v104"
            stroke="currentColor"
            strokeWidth="1.6"
            opacity="0.4"
            fill="none"
          />
          <path
            d="M322 310V166a62 62 0 0 1 124 0v144"
            stroke="currentColor"
            strokeWidth="1.6"
            opacity="0.24"
            fill="none"
          />
          <circle cx="392" cy="82" r="11" fill="currentColor" opacity="0.42" />
          <path d="M54 76h28M68 62v28" stroke="currentColor" strokeWidth="1.5" opacity="0.3" />
        </svg>
      );
    case 'tide':
      return (
        <svg {...svgProps}>
          <path
            d="M-20 126C80 72 164 162 262 110S432 62 520 120v200H-20Z"
            fill="currentColor"
            opacity="0.13"
          />
          <path
            d="M-20 152C80 100 164 190 262 138S432 90 520 148"
            stroke="currentColor"
            strokeWidth="2"
            opacity="0.38"
            fill="none"
          />
          <path
            d="M-20 192C80 140 164 230 262 178S432 130 520 188"
            stroke="currentColor"
            strokeWidth="1.5"
            opacity="0.26"
            fill="none"
          />
          <path
            d="M-20 232C80 180 164 270 262 218S432 170 520 228"
            stroke="currentColor"
            strokeWidth="1.3"
            opacity="0.18"
            fill="none"
          />
          <circle cx="386" cy="70" r="24" fill="currentColor" opacity="0.26" />
          <path
            d="M62 80c18-10 36-8 52 4"
            stroke="currentColor"
            strokeWidth="1.8"
            opacity="0.36"
            fill="none"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'bloom':
      return (
        <svg {...svgProps}>
          <g transform="translate(356 132)">
            {[0, 45, 90, 135].map((angle) => (
              <ellipse
                key={angle}
                cx="0"
                cy="0"
                rx="24"
                ry="72"
                transform={`rotate(${angle})`}
                fill="currentColor"
                opacity="0.12"
                stroke="currentColor"
                strokeOpacity="0.28"
                strokeWidth="1.3"
              />
            ))}
            <circle r="17" fill="currentColor" opacity="0.34" />
          </g>
          <circle cx="86" cy="74" r="5" fill="currentColor" opacity="0.46" />
          <circle cx="122" cy="52" r="3" fill="currentColor" opacity="0.38" />
          <path
            d="M56 150c22-14 24-34 14-50M218 226c10-18 28-24 46-20"
            stroke="currentColor"
            strokeWidth="1.6"
            opacity="0.28"
            fill="none"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'grid': {
      const dots: Array<{ x: number; y: number; o: number }> = [];
      for (let row = 0; row < 7; row += 1) {
        for (let col = 0; col < 12; col += 1) {
          dots.push({
            x: 34 + col * 38 + (row % 2 ? 19 : 0),
            y: 30 + row * 36,
            o: Math.max(0.1, 0.46 - col * 0.028),
          });
        }
      }
      return (
        <svg {...svgProps}>
          <g fill="currentColor">
            {dots.map((dot) => (
              <circle key={`${dot.x}-${dot.y}`} cx={dot.x} cy={dot.y} r="1.8" opacity={dot.o} />
            ))}
          </g>
          <circle cx="378" cy="142" r="84" stroke="currentColor" strokeWidth="1.5" opacity="0.24" fill="none" />
          <circle cx="378" cy="142" r="48" fill="currentColor" opacity="0.12" />
          <path d="M306 214 448 60" stroke="currentColor" strokeWidth="1.5" opacity="0.22" />
        </svg>
      );
    }
    case 'dunes':
    default:
      return (
        <svg {...svgProps}>
          <path
            d="M-20 210C70 146 152 148 242 204S422 254 520 176v144H-20Z"
            fill="currentColor"
            opacity="0.16"
          />
          <path
            d="M-20 210C70 146 152 148 242 204S422 254 520 176"
            stroke="currentColor"
            strokeWidth="2"
            opacity="0.36"
            fill="none"
          />
          <path
            d="M-20 252C80 202 170 212 260 250S430 292 520 232"
            stroke="currentColor"
            strokeWidth="1.5"
            opacity="0.26"
            fill="none"
          />
          <path
            d="M-20 282C90 244 190 256 284 282S438 306 520 274"
            stroke="currentColor"
            strokeWidth="1.3"
            opacity="0.18"
            fill="none"
          />
          <circle cx="356" cy="80" r="36" fill="currentColor" opacity="0.23" />
          <circle cx="356" cy="80" r="56" stroke="currentColor" strokeWidth="1.4" opacity="0.24" fill="none" />
        </svg>
      );
  }
}

export function EmptyWorkspaceIllustration({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 360 220" className={className} aria-hidden="true" fill="none">
      <ellipse cx="180" cy="199" rx="130" ry="11" fill="#1C231F" opacity="0.07" />
      <circle cx="288" cy="54" r="36" fill="#E0653E" opacity="0.92" />
      <circle
        cx="288"
        cy="54"
        r="52"
        stroke="#D4522D"
        strokeOpacity="0.28"
        strokeWidth="2"
        strokeDasharray="4 8"
      />
      <g transform="rotate(-8 118 118)">
        <rect x="54" y="62" width="128" height="112" rx="18" fill="#FBFAF6" stroke="#D8D1C4" strokeWidth="2" />
        <rect x="70" y="80" width="44" height="10" rx="5" fill="#D4522D" opacity="0.88" />
        <rect x="70" y="103" width="92" height="9" rx="4.5" fill="#1C231F" opacity="0.76" />
        <rect x="70" y="121" width="68" height="9" rx="4.5" fill="#1C231F" opacity="0.2" />
        <rect x="70" y="148" width="34" height="10" rx="5" fill="#2F8061" opacity="0.72" />
      </g>
      <g transform="rotate(6 228 126)">
        <rect x="168" y="76" width="120" height="102" rx="18" fill="#FBF4EC" stroke="#D8D1C4" strokeWidth="2" />
        <rect x="184" y="94" width="38" height="9" rx="4.5" fill="#7462C9" />
        <rect x="184" y="115" width="82" height="9" rx="4.5" fill="#1C231F" opacity="0.72" />
        <rect x="184" y="133" width="54" height="9" rx="4.5" fill="#1C231F" opacity="0.2" />
        <circle cx="266" cy="160" r="15" fill="#2F6B55" />
        <path
          d="m259.5 160 4.5 4.5 8.5-9"
          stroke="#FBFAF6"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <path d="m32 62 9 9m0-9-9 9" stroke="#D4522D" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="324" cy="172" r="5" fill="#2F6B55" opacity="0.7" />
      <path d="m176 32 4 10 10 4-10 4-4 10-4-10-10-4 10-4 4-10Z" fill="#D99A1C" opacity="0.82" />
    </svg>
  );
}

export function EmptyBoardIllustration({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 176" className={className} aria-hidden="true" fill="none">
      <ellipse cx="160" cy="162" rx="110" ry="10" fill="#1C231F" opacity="0.07" />
      <rect
        x="46"
        y="34"
        width="88"
        height="108"
        rx="16"
        fill="#FBF4EC"
        stroke="#CFC8BA"
        strokeWidth="2"
        strokeDasharray="5 6"
      />
      <rect x="61" y="50" width="34" height="7" rx="3.5" fill="#1C231F" opacity="0.32" />
      <rect x="61" y="69" width="58" height="24" rx="8" fill="#E0653E" opacity="0.25" />
      <rect x="61" y="101" width="44" height="24" rx="8" fill="#2F8061" opacity="0.22" />
      <rect x="152" y="34" width="88" height="108" rx="16" fill="#FBFAF6" stroke="#D8D1C4" strokeWidth="2" />
      <rect x="167" y="50" width="40" height="7" rx="3.5" fill="#1C231F" opacity="0.32" />
      <circle cx="196" cy="96" r="19" fill="#1C231F" />
      <path d="M196 87.5v17M187.5 96h17" stroke="#FBFAF6" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="282" cy="42" r="16" fill="#D99A1C" opacity="0.78" />
      <path d="m28 116 10 12m0-12-10 12" stroke="#D4522D" strokeWidth="2.3" strokeLinecap="round" />
      <path d="m272 112 3.5 8.5 8.5 3.5-8.5 3.5-3.5 8.5-3.5-8.5-8.5-3.5 8.5-3.5 3.5-8.5Z" fill="#2F6B55" opacity="0.7" />
    </svg>
  );
}
