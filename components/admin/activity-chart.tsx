"use client";

import { useState } from "react";
import type { AdminOverview } from "@/lib/contracts";

type Day = AdminOverview["daily"][number];
const dateLabel = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const number = new Intl.NumberFormat("en", { notation: "compact" });
const width = 600,
  height = 156,
  inset = 4;
const graphY = (value: number, max: number) =>
  height - inset - (value / max) * (height - 2 * inset);

export function ActivityChart({ days }: { days: Day[] }) {
  const [selected, setSelected] = useState<number | null>(null);
  if (!days.length)
    return (
      <p className="ops-empty">Activity will appear here when available.</p>
    );
  const index = Math.min(selected ?? days.length - 1, days.length - 1);
  const day = days[index];
  const peak = Math.max(
    1,
    ...days.map((d) => Math.max(d.projectsCreated, d.completedExports)),
  );
  const step = Math.max(1, 10 ** Math.floor(Math.log10(peak / 2)));
  const max = Math.ceil(peak / (2 * step)) * 2 * step;
  const x = (i: number) =>
    inset + (i / Math.max(1, days.length - 1)) * (width - 2 * inset);
  function line(field: "projectsCreated" | "completedExports") {
    return days
      .map((item, i) => (i ? "L" : "M") + x(i) + "," + graphY(item[field], max))
      .join(" ");
  }
  const projects = line("projectsCreated");
  const getLabel = (value: string) =>
    dateLabel.format(new Date(value + "T00:00:00Z"));
  return (
    <>
      <div className="ops-legend">
        <span>Projects</span>
        <span>Exports</span>
      </div>
      <div className="ops-plot">
        <div className="ops-plot-scale" aria-hidden="true">
          {[max, max / 2, 0].map((n) => (
            <span key={n}>{number.format(n)}</span>
          ))}
        </div>
        <div className="ops-plot-surface">
          <svg
            viewBox={"0 0 " + width + " " + height}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {[max, max / 2, 0].map((n) => (
              <line
                className="ops-grid-line"
                key={n}
                x1="0"
                x2={width}
                y1={graphY(n, max)}
                y2={graphY(n, max)}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            <path
              className="ops-project-area"
              d={
                projects +
                " L" +
                x(days.length - 1) +
                "," +
                (height - inset) +
                " L" +
                x(0) +
                "," +
                (height - inset) +
                " Z"
              }
            />
            <path
              className="ops-project-line"
              d={projects}
              vectorEffect="non-scaling-stroke"
            />
            <path
              className="ops-export-line"
              d={line("completedExports")}
              vectorEffect="non-scaling-stroke"
            />
            <line
              className="ops-cursor-line"
              x1={x(index)}
              x2={x(index)}
              y1={inset}
              y2={height - inset}
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          <input
            type="range"
            min="0"
            max={days.length - 1}
            value={index}
            aria-label="Activity by date"
            aria-valuetext={
              getLabel(day.date) +
              ", " +
              day.projectsCreated +
              " projects, " +
              day.completedExports +
              " exports"
            }
            onPointerMove={(e) => {
              if (e.pointerType === "mouse") {
                const rect = e.currentTarget.getBoundingClientRect();
                setSelected(
                  Math.max(
                    0,
                    Math.min(
                      days.length - 1,
                      Math.round(
                        ((e.clientX - rect.left) / rect.width) *
                          (days.length - 1),
                      ),
                    ),
                  ),
                );
              }
            }}
            onChange={(e) => setSelected(Number(e.currentTarget.value))}
          />
        </div>
      </div>
      <div className="ops-date-axis" aria-hidden="true">
        {[0, Math.floor((days.length - 1) / 2), days.length - 1]
          .filter((v, i, a) => a.indexOf(v) === i)
          .map((i) => (
            <span key={i}>{getLabel(days[i].date)}</span>
          ))}
      </div>
      <div className="ops-day-summary">
        <strong>{getLabel(day.date)}</strong>
        <span>{day.projectsCreated.toLocaleString()} projects</span>
        <span>{day.completedExports.toLocaleString()} exports</span>
      </div>
    </>
  );
}
