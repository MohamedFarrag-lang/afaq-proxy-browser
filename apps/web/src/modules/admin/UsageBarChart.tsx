"use client";

interface UsageBarChartPoint {
  readonly label: string;
  readonly value: number;
  readonly tooltip: string;
}

interface UsageBarChartProps {
  readonly title: string;
  readonly unitLabel: string;
  readonly points: readonly UsageBarChartPoint[];
  readonly emptyLabel: string;
  readonly testId?: string;
}

export function UsageBarChart({
  title,
  unitLabel,
  points,
  emptyLabel,
  testId,
}: UsageBarChartProps) {
  const maxVal = points.reduce((acc, item) => Math.max(acc, item.value), 0);
  const safeMax = maxVal > 0 ? maxVal : 1;
  const chartHeight = 148;
  const chartWidth = Math.max(280, points.length * 36);
  const barWidth = Math.max(12, Math.floor(chartWidth / Math.max(1, points.length) - 10));

  return (
    <div
      data-testid={testId}
      className="flex min-w-0 flex-col gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-[var(--fg-primary)]">{title}</h3>
        <span className="rounded-lg bg-[var(--bg-elevated)] px-2 py-0.5 font-mono-code text-[11px] text-[var(--fg-secondary)]">
          {unitLabel}
        </span>
      </div>

      {points.length === 0 ? (
        <p className="py-10 text-center text-xs text-[var(--fg-muted)]">
          {emptyLabel}
        </p>
      ) : (
        <div className="w-full overflow-x-auto pb-1">
          <svg
            role="img"
            aria-label={title}
            viewBox={`0 0 ${chartWidth} ${chartHeight + 28}`}
            className="h-44 w-full min-w-[260px]"
          >
            {/* Subtle horizontal reference gridlines */}
            {[0, 0.5, 1].map((ratio) => {
              const y = Math.round(chartHeight - ratio * (chartHeight - 16) - 8);
              return (
                <line
                  key={ratio}
                  x1={0}
                  y1={y}
                  x2={chartWidth}
                  y2={y}
                  stroke="currentColor"
                  strokeOpacity={0.12}
                  strokeDasharray={ratio === 0 ? undefined : "3 3"}
                />
              );
            })}

            {points.map((point, idx) => {
              const slotWidth = chartWidth / points.length;
              const x = Math.round(idx * slotWidth + (slotWidth - barWidth) / 2);
              const barHeight =
                point.value > 0
                  ? Math.max(6, Math.round((point.value / safeMax) * (chartHeight - 24)))
                  : 3;
              const y = chartHeight - barHeight - 8;
              const shortLabel = point.label.slice(5); // MM-DD

              return (
                <g key={point.label}>
                  <title>{point.tooltip}</title>
                  <rect
                    x={x}
                    y={y}
                    width={barWidth}
                    height={barHeight}
                    rx={4}
                    fill={
                      point.value > 0
                        ? "var(--accent-primary)"
                        : "var(--border-strong)"
                    }
                    fillOpacity={point.value > 0 ? 0.88 : 0.45}
                  />
                  {(points.length <= 14 || idx % 2 === 0 || idx === points.length - 1) && (
                    <text
                      x={x + barWidth / 2}
                      y={chartHeight + 16}
                      textAnchor="middle"
                      fill="var(--fg-muted)"
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {shortLabel}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}
