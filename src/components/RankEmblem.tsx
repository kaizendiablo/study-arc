import React from "react";

interface RankEmblemProps {
  level: number;
  size?: number;
}

export const RankEmblem: React.FC<RankEmblemProps> = ({ level, size = 44 }) => {
  const clampedLevel = Math.max(1, Math.min(5, level));

  const ringColor =
    clampedLevel >= 5
      ? "#EAB308"
      : clampedLevel >= 4
        ? "#F59E0B"
        : clampedLevel >= 3
          ? "#8B5CF6"
          : clampedLevel >= 2
            ? "#38BDF8"
            : "#64748B";

  const coreColor =
    clampedLevel >= 4
      ? "#FACC15"
      : clampedLevel >= 2
        ? "#38BDF8"
        : "#94A3B8";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {/* Outer faceted hex frame */}
      <polygon
        points="24,3 42,13.5 42,34.5 24,45 6,34.5 6,13.5"
        className="fill-slate-100 dark:fill-[#0B1224]"
        stroke={ringColor}
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Inner tactical ring */}
      <polygon
        points="24,8 37.5,16 37.5,32 24,40 10.5,32 10.5,16"
        stroke={ringColor}
        strokeOpacity="0.38"
        strokeWidth="1"
        strokeLinejoin="round"
      />
      {/* Core crest geometry scales cleanly by rank tier */}
      {clampedLevel === 1 ? (
        <path
          d="M24 15L31 24L24 33L17 24L24 15Z"
          stroke={coreColor}
          strokeWidth="1.75"
          fill={coreColor}
          fillOpacity="0.16"
        />
      ) : clampedLevel === 2 ? (
        <path
          d="M24 13L32 26H16L24 13ZM18 30H30"
          stroke={coreColor}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ) : clampedLevel === 3 ? (
        <>
          <path
            d="M24 12L33 24L24 36L15 24L24 12Z"
            stroke={coreColor}
            strokeWidth="1.75"
            fill={ringColor}
            fillOpacity="0.18"
          />
          <circle cx="24" cy="24" r="3" fill="#EAB308" />
        </>
      ) : clampedLevel === 4 ? (
        <>
          <path
            d="M24 11L28 20L37 24L28 28L24 37L20 28L11 24L20 20L24 11Z"
            stroke={coreColor}
            strokeWidth="1.6"
            fill={coreColor}
            fillOpacity="0.22"
            strokeLinejoin="round"
          />
          <circle cx="24" cy="24" r="2.5" fill="#FEF08A" />
        </>
      ) : (
        <>
          <path
            d="M14 29L16.5 17L24 22.5L31.5 17L34 29H14Z"
            stroke="#EAB308"
            strokeWidth="1.75"
            fill="#EAB308"
            fillOpacity="0.24"
            strokeLinejoin="round"
          />
          <path d="M16 33H32" stroke="#38BDF8" strokeWidth="1.75" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
};
