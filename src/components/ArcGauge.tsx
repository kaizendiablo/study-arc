import React, { useId } from "react";

interface ArcGaugeProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  strokeClass?: string;
  accentHex?: string;
  secondaryHex?: string;
  showTicks?: boolean;
  label?: string;
  sublabel?: string;
  valueClassName?: string;
}

export const ArcGauge: React.FC<ArcGaugeProps> = ({
  percent,
  size = 112,
  strokeWidth = 9,
  strokeClass = "stroke-sky-500 dark:stroke-sky-400",
  accentHex,
  secondaryHex,
  showTicks = false,
  label,
  sublabel,
  valueClassName,
}) => {
  const gradId = useId().replace(/:/g, "");
  const clamped = Math.max(0, Math.min(100, percent));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = 260 / 360;
  const arcLength = circumference * arcFraction;
  const dashOffset = arcLength * (1 - clamped / 100);
  const useGradient = Boolean(accentHex);

  const tickRadius = radius - strokeWidth * 0.95;
  const tickCount = 13;

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="overflow-visible"
        aria-label={`${clamped}% mastery`}
      >
        {useGradient ? (
          <defs>
            <linearGradient id={`arc-grad-${gradId}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={accentHex} />
              <stop offset="100%" stopColor={secondaryHex ?? accentHex} />
            </linearGradient>
          </defs>
        ) : null}

        {showTicks && tickRadius > 14 ? (
          <g className="text-slate-300 dark:text-slate-700/80">
            {Array.from({ length: tickCount }).map((_, idx) => {
              const angleDeg = 140 + (260 / (tickCount - 1)) * idx;
              const angleRad = (angleDeg * Math.PI) / 180;
              const r1 = tickRadius;
              const r2 = tickRadius - (idx % 3 === 0 ? 5 : 3);
              const x1 = size / 2 + r1 * Math.cos(angleRad);
              const y1 = size / 2 + r1 * Math.sin(angleRad);
              const x2 = size / 2 + r2 * Math.cos(angleRad);
              const y2 = size / 2 + r2 * Math.sin(angleRad);
              return (
                <line
                  key={idx}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="currentColor"
                  strokeWidth={idx % 3 === 0 ? 1.5 : 1}
                  strokeLinecap="round"
                />
              );
            })}
          </g>
        ) : null}

        <g transform={`rotate(140 ${size / 2} ${size / 2})`}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${arcLength} ${circumference}`}
            className="stroke-slate-200/90 dark:stroke-slate-800/90"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${arcLength} ${circumference}`}
            strokeDashoffset={dashOffset}
            stroke={useGradient ? `url(#arc-grad-${gradId})` : undefined}
            className={`${useGradient ? "" : strokeClass} transition-[stroke-dashoffset] duration-500 ease-out`}
          />
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
        <span
          className={
            valueClassName ??
            "font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 text-lg leading-none"
          }
        >
          {label ?? `${clamped}%`}
        </span>
        {sublabel ? (
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-1 leading-none">
            {sublabel}
          </span>
        ) : null}
      </div>
    </div>
  );
};
