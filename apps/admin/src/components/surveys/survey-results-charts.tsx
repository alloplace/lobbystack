"use client";

import { Bar, BarChart, BarStack, CartesianGrid, Rectangle, XAxis, YAxis, type BarShapeProps } from "recharts";

import { ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";

// The chart of a survey's responses over time, kept in a file of its own so
// that the page loads the chart library only when it draws one. Each bar is
// one step of the period, spoken responses below typed ones. The two keep
// their colours whatever is in view: the darker one is spoken in both themes.

export type SurveyTrendChartPoint = { start: string; label: string; title: string; spoken: number; typed: number };

/** How much of the card shows between the two parts of a bar, in pixels. */
const PART_GAP = 2;

/**
 * The upper part of a bar, which stops short of the part under it, so the
 * card shows through and keeps the two apart. A part too thin to give the
 * whole gap gives what it can and stays in sight.
 */
function UpperPart(props: BarShapeProps) {
  const under = (props.payload as SurveyTrendChartPoint | undefined)?.spoken ?? 0;
  const gap = under > 0 ? Math.min(PART_GAP, Math.max(0, props.height - 1)) : 0;
  return <Rectangle {...props} height={props.height - gap} />;
}

export function SurveyTrendChart({ points, spoken, typed }: { points: SurveyTrendChartPoint[]; spoken: string; typed: string }) {
  return (
    <ChartContainer
      className="aspect-auto h-64 w-full"
      config={{
        spoken: { label: spoken, theme: { light: "var(--chart-5)", dark: "var(--chart-2)" } },
        typed: { label: typed, theme: { light: "var(--chart-2)", dark: "var(--chart-1)" } },
      }}
    >
      <BarChart accessibilityLayer data={points} margin={{ left: 0, right: 4, top: 8 }} maxBarSize={24}>
        <CartesianGrid vertical={false} />
        <ChartTooltip content={<ChartTooltipContent indicator="dot" labelFormatter={(_, payload) => (payload?.[0]?.payload as SurveyTrendChartPoint | undefined)?.title ?? ""} />} />
        <XAxis axisLine={false} dataKey="label" fontSize={12} interval="preserveStartEnd" minTickGap={24} tickLine={false} tickMargin={8} />
        <YAxis allowDecimals={false} axisLine={false} fontSize={12} tickLine={false} width={36} />
        {/* The two parts are rounded as one bar, at its top. */}
        <BarStack radius={[4, 4, 0, 0]}>
          <Bar dataKey="spoken" fill="var(--color-spoken)" />
          <Bar dataKey="typed" fill="var(--color-typed)" shape={UpperPart} />
        </BarStack>
        <ChartLegend content={<ChartLegendContent />} verticalAlign="bottom" />
      </BarChart>
    </ChartContainer>
  );
}
