import { RegistryContext } from "@effect/atom-react";
import { secondTick, toServerClock } from "@t3tools/client-runtime/clock";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import {
  latestProviderTurnForAttempt,
  type OrchestrationV2TurnItem,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { useGT } from "gt-react";
import { GaugeIcon, TimerIcon } from "lucide-react";
import { useContext, useSyncExternalStore } from "react";
import { environmentThreadDetails } from "../../state/threads";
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
  const completed = turn.completedAt ?? run.completedAt;
  return {
    turnId: turn.id,
    started,
    completed: completed ? DateTime.toEpochMillis(completed) : null,
    running: turn.status === "running" && !completed,
    output: turn.turnTokenUsage?.outputTokens ?? turn.tokenUsage?.outputTokens ?? 0,
    estimated:
      turn.turnTokenUsage?.outputTokens === undefined ||
      (turn.status !== "running" && turn.turnTokenUsage.usageStatus !== "complete"),
    firstSeconds: Number.isFinite(first) ? (first - started) / 1000 : null,
  };
}

type Metrics = NonNullable<ReturnType<typeof turnMetrics>>;

function estimateOutput(items: readonly OrchestrationV2TurnItem[], turnId: Metrics["turnId"]) {
  let bytes = 0;
  const encoder = new TextEncoder();
  for (const item of items) {
    if (item.providerTurnId !== turnId) continue;
    // Count generated arguments, never the command's stdout or a tool's response.
    if (item.type === "assistant_message" || item.type === "reasoning") {
      bytes += encoder.encode(item.text).length;
    } else if (item.type === "command_execution") {
      bytes += encoder.encode(item.input).length;
    } else if (item.type === "dynamic_tool") {
      bytes += encoder.encode(item.toolName ?? "").length;
      bytes += encoder.encode(JSON.stringify(item.input)).length;
    }
  }
  return Math.ceil(bytes / 4);
}

function rateText(metrics: Metrics, end: number | null, output = metrics.output) {
  if (end === null || end <= metrics.started || output <= 0) return "–";
  const rate = (output * 1000) / (end - metrics.started);
  return `${metrics.estimated || !metrics.output ? "≈" : ""}${rate.toFixed(1)}`;
}

function LiveRate({ metrics, threadRef }: { metrics: Metrics; threadRef: ScopedThreadRef }) {
  const registry = useContext(RegistryContext);
  // The composer subscribes only to structural updates. Sample streamed text at most
  // once per clock tick while waiting for the provider's first nonzero counter.
  const read = () => {
    const now = toServerClock(threadRef.environmentId, secondTick.getSnapshot());
    const output =
      metrics.output ||
      estimateOutput(
        registry.get(environmentThreadDetails.threadAtom(threadRef))?.projection.turnItems ?? [],
        metrics.turnId,
      );
    return rateText(metrics, now, output);
  };
  return useSyncExternalStore(secondTick.subscribe, read, read);
}

export function ComposerTurnMetrics({
  metrics,
  threadRef,
}: {
  metrics: Metrics;
  threadRef: ScopedThreadRef;
}) {
  const gt = useGT();
  const rate = gt`Average output tokens per second, including tool time`;
  const latency = gt`Estimated time to first reasoning or reply token`;
  return (
    <div className="me-2 hidden shrink-0 items-center gap-3 whitespace-nowrap text-xs tabular-nums text-muted-foreground @min-[36rem]/turn:flex">
      <Tooltip>
        <TooltipTrigger render={<span className="inline-flex items-center gap-1" />}>
          <GaugeIcon aria-label={rate} className="size-3.5" />
          {metrics.running ? (
            <LiveRate metrics={metrics} threadRef={threadRef} />
          ) : (
            rateText(metrics, metrics.completed)
          )}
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
