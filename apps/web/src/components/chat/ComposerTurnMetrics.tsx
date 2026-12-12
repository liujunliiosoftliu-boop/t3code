import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import { latestProviderTurnForAttempt } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { useGT } from "gt-react";
import { GaugeIcon, TimerIcon } from "lucide-react";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";

export function turnMetrics(projection: ThreadStructure) {
  const run = projection.runs.findLast((row) => row.startedAt && row.status !== "rolled_back");
  if (!run) return null;
  const attempt = projection.attempts.findLast((row) => row.runId === run.id);
  if (!attempt) return null;
  const turn = latestProviderTurnForAttempt(projection.providerTurns, attempt.id);
  if (!turn?.startedAt || turn.turnTokenUsage?.localCommand) return null;
  const started = DateTime.toEpochMillis(turn.startedAt);
  let first = Infinity;
  for (const item of projection.turnItems) {
    if (
      item.providerTurnId !== turn.id ||
      !item.startedAt ||
      (item.type !== "assistant_message" && item.type !== "reasoning")
    )
      continue;
    const time = DateTime.toEpochMillis(item.startedAt);
    if (time >= started) first = Math.min(first, time);
  }
  const output =
    turn.turnTokenUsage?.usageStatus === "complete" ? turn.turnTokenUsage.outputTokens : undefined;
  const elapsed = turn.completedAt
    ? (DateTime.toEpochMillis(turn.completedAt) - started) / 1000
    : 0;
  return {
    tps: output !== undefined && output > 0 && elapsed > 0 ? output / elapsed : null,
    firstSeconds: Number.isFinite(first) ? (first - started) / 1000 : null,
  };
}

export function ComposerTurnMetrics({
  metrics,
}: {
  metrics: NonNullable<ReturnType<typeof turnMetrics>>;
}) {
  const gt = useGT();
  const rate = gt`Average output tokens per second, including tool time`;
  const latency = gt`Estimated time to first reasoning or reply token`;
  return (
    <div className="me-2 hidden shrink-0 items-center gap-3 whitespace-nowrap text-xs tabular-nums text-muted-foreground @min-[36rem]/turn:flex">
      <Tooltip>
        <TooltipTrigger render={<span className="inline-flex items-center gap-1" />}>
          <GaugeIcon aria-label={rate} className="size-3.5" />
          {metrics.tps?.toFixed(1) ?? "–"}
        </TooltipTrigger>
        <TooltipPopup>{rate}</TooltipPopup>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger render={<span className="inline-flex items-center gap-1" />}>
          <TimerIcon aria-label={latency} className="size-3.5" />
          {metrics.firstSeconds === null ? "–" : `${metrics.firstSeconds.toFixed(2)}s`}
        </TooltipTrigger>
        <TooltipPopup>{latency}</TooltipPopup>
      </Tooltip>
    </div>
  );
}
