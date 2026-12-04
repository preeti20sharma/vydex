import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

function Icon({ children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

export const PlayIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
  </Icon>
);
export const PauseIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="6" y="5" width="4" height="14" rx="1" />
    <rect x="14" y="5" width="4" height="14" rx="1" />
  </Icon>
);
export const ReplayIcon = (p: IconProps) => (
  <Icon {...p} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M4 12a8 8 0 1 0 2.4-5.7" />
    <path d="M4 4v4h4" />
  </Icon>
);
export function SkipIcon({
  seconds,
  forward,
  ...p
}: IconProps & { seconds: number; forward?: boolean }) {
  return (
    <Icon {...p} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
      <g transform={forward ? 'matrix(-1 0 0 1 24 0)' : undefined}>
        <path d="M5 12a7 7 0 1 0 2.1-5" />
        <path d="M5 4.5V8h3.5" />
      </g>
      <text
        x="12"
        y="15.3"
        textAnchor="middle"
        fontSize="7.5"
        fontWeight="700"
        fill="currentColor"
        stroke="none"
      >
        {seconds}
      </text>
    </Icon>
  );
}
export const VolumeIcon = ({ level, ...p }: IconProps & { level: number }) => (
  <Icon {...p}>
    <path d="M4 9.5h3l4.5-4v13L7 14.5H4z" />
    {level > 0 && (
      <path
        d="M15 9a4 4 0 0 1 0 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    )}
    {level > 0.5 && (
      <path
        d="M17.5 6.5a7.5 7.5 0 0 1 0 11"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    )}
    {level === 0 && (
      <path d="m15 9.5 5 5m0-5-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    )}
  </Icon>
);
export const CaptionsIcon = ({ on, ...p }: IconProps & { on?: boolean }) => (
  <Icon {...p} fill="none" stroke="currentColor" strokeWidth="1.8">
    <rect x="3" y="5.5" width="18" height="13" rx="2.5" fill={on ? 'currentColor' : 'none'} />
    <path
      d="M10.5 10.3a2 2 0 1 0 0 3.4M17 10.3a2 2 0 1 0 0 3.4"
      stroke={on ? 'black' : 'currentColor'}
      strokeLinecap="round"
    />
  </Icon>
);
export const SettingsIcon = (p: IconProps) => (
  <Icon {...p} fill="none" stroke="currentColor" strokeWidth="1.8">
    <circle cx="12" cy="12" r="3" />
    <path
      d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"
      strokeLinecap="round"
    />
  </Icon>
);
export const PipIcon = (p: IconProps) => (
  <Icon {...p} fill="none" stroke="currentColor" strokeWidth="1.8">
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <rect x="12" y="11.5" width="6.5" height="5" rx="1" fill="currentColor" stroke="none" />
  </Icon>
);
export const AirPlayIcon = (p: IconProps) => (
  <Icon {...p} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
    <path d="M6 17H4.5A1.5 1.5 0 0 1 3 15.5v-9A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5v9a1.5 1.5 0 0 1-1.5 1.5H18" />
    <path d="m12 14 4.5 6h-9z" fill="currentColor" />
  </Icon>
);
export const FullscreenIcon = ({ exit, ...p }: IconProps & { exit?: boolean }) => (
  <Icon {...p} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    {exit ? (
      <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
    ) : (
      <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
    )}
  </Icon>
);
export const SearchIcon = (p: IconProps) => (
  <Icon {...p} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="11" cy="11" r="6" />
    <path d="m20 20-4.2-4.2" />
  </Icon>
);
export const CloseIcon = (p: IconProps) => (
  <Icon {...p} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d="M6 6l12 12M18 6 6 18" />
  </Icon>
);
export const CheckIcon = (p: IconProps) => (
  <Icon
    {...p}
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Icon>
);
export const ChevronIcon = ({ back, ...p }: IconProps & { back?: boolean }) => (
  <Icon {...p} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <path d={back ? 'm14 6-6 6 6 6' : 'm10 6 6 6-6 6'} />
  </Icon>
);
export const LockIcon = (p: IconProps) => (
  <Icon {...p} fill="none" stroke="currentColor" strokeWidth="1.8">
    <rect x="5" y="10.5" width="14" height="10" rx="2" />
    <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
  </Icon>
);
export const ChatIcon = (p: IconProps) => (
  <Icon {...p} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
    <path d="M5 5h14a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 19 17h-8l-4.5 3.5V17H5a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 5 5Z" />
  </Icon>
);
