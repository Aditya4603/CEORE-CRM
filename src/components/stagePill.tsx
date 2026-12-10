// Deal stage shown with its real label from the deal's own pipeline
// (stages are set per company in Settings → Pipelines).
import { Tag } from "antd";
import { usePipelines } from "./fieldForm";
import { stageColor } from "../pages/options";

export const kindColor = (kind?: string, value?: string) =>
  kind === "won" ? "green" : kind === "lost" ? "red" : stageColor(value) === "default" ? "blue" : stageColor(value);

export function StagePill({ pipelineId, value }: { pipelineId?: string; value?: string }) {
  const { stages } = usePipelines();
  const s = stages.find((x) => x.pipeline_id === pipelineId && x.value === value);
  return (
    <Tag
      color={kindColor(s?.kind, value)}
      style={{ borderRadius: 999, paddingInline: 10, fontWeight: 500, border: "none" }}
    >
      {s?.label ?? value ?? "—"}
    </Tag>
  );
}

export function useStageLabel() {
  const { stages } = usePipelines();
  return (pipelineId?: string, value?: string) =>
    stages.find((x) => x.pipeline_id === pipelineId && x.value === value)?.label ?? value ?? "";
}
