import React from "react";

interface ArcGaugeProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  strokeClass?: string;
  label?: string;
  sublabel?: string;
}

export const ArcGauge: React.FC<ArcGaugeProps> = ({
  percent,
  size = 112,
  strokeWidth = 9,
  strokeClass = "stroke-teal-600 dark:stroke-teal-400",
  label,
  sublabel,
}) => {
  const clamped = Math.max(0, Math.min(100, percent));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  // Use a 260-degree open arc for the signature "Study Arc" look
  const arcFraction = 260 / 360;
  const arcLength = circumference * arcFraction;
  const dashOffset = arcLength * (1 - clamped / 100);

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
        <g transform={`rotate(140 ${size / 2} ${size / 2})`}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={`${arcLength} ${circumference}`}
            className="stroke-slate-200 dark:stroke-slate-800"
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
            className={`${strokeClass} transition-[stroke-dashoffset] duration-300 ease-out`}
          />
        </g>
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
        <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 text-lg leading-none">
          {label ?? `${clamped}%`}
        </span>
        {sublabel ? (
          <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-none">
            {sublabel}
          </span>
        ) : null}
      </div>
    </div>
  );
};
