// Settings → Pipelines (Zoho-style): create pipelines, edit their stages
// (name, Open/Won/Lost, probability, order), pick the default, delete safely.
// Every change goes through one database function, which re-checks all rules.
import { useCallback, useEffect, useState } from "react";
import { useInvalidate } from "@refinedev/core";
import { useNavigate } from "react-router";
import {
  Alert, Button, Card, Checkbox, Empty, Input, InputNumber, Modal, Popconfirm, Select, Space, Spin, Tag,
  Tooltip, Typography, message,
} from "antd";
import {
  ApartmentOutlined, ArrowDownOutlined, ArrowLeftOutlined, ArrowUpOutlined, DeleteOutlined, EditOutlined,
  PlusOutlined, StarFilled, StarOutlined,
} from "@ant-design/icons";
import { supabaseClient } from "../supabaseClient";
import { usePipelines } from "../components/fieldForm";
import { AdminOnly } from "./settings";

const { Text, Title } = Typography;

type Stage = { id?: string; value?: string; label: string; kind: "open" | "won" | "lost"; probability: number };
const KINDS = [
  { value: "open", label: "Open" },
  { value: "won", label: "Closed Won" },
  { value: "lost", label: "Closed Lost" },
];
const KIND_COLOR: Record<string, string> = { open: "blue", won: "green", lost: "red" };
const TEMPLATE: Stage[] = [
  { label: "New", kind: "open", probability: 10 },
  { label: "Qualified", kind: "open", probability: 25 },
  { label: "Proposal", kind: "open", probability: 50 },
  { label: "Negotiation", kind: "open", probability: 75 },
  { label: "Won", kind: "won", probability: 100 },
  { label: "Lost", kind: "lost", probability: 0 },
];

// Deal counts per pipeline + stage.
function useStageCounts() {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const load = useCallback(async () => {
    const { data } = await supabaseClient.rpc("crm_pipeline_stage_counts");
    const m: Record<string, number> = {};
    ((data as any[]) || []).forEach((r) => (m[`${r.pipeline_id}|${r.stage}`] = Number(r.deals)));
    setCounts(m);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const of = (pipelineId?: string, stage?: string) => (pipelineId && stage ? counts[`${pipelineId}|${stage}`] ?? 0 : 0);
  const ofPipeline = (pipelineId: string) =>
    Object.entries(counts).reduce((s, [k, n]) => (k.startsWith(pipelineId + "|") ? s + n : s), 0);
  return { of, ofPipeline, reload: load };
}

// Same rules as the database, checked first so the user sees them right away.
function validateStages(name: string, stages: Stage[]): string | null {
  if (!name.trim()) return "Give the pipeline a name";
  if (!stages.length) return "A pipeline needs stages";
  if (stages.some((s) => !s.label.trim())) return "Every stage needs a name";
  const seen = new Set<string>();
  for (const s of stages) {
    const k = s.label.trim().toLowerCase();
    if (seen.has(k)) return `Two stages are called "${s.label.trim()}"`;
    seen.add(k);
  }
  if (!stages.some((s) => s.kind === "open")) return "Add at least one Open stage";
  if (!stages.some((s) => s.kind === "won")) return "Add a Closed Won stage";
  if (!stages.some((s) => s.kind === "lost")) return "Add a Closed Lost stage";
  if (stages.some((s) => s.probability == null || s.probability < 0 || s.probability > 100))
    return "Probability must be between 0 and 100";
  return null;
}

export const PipelinesSettings = () => (
  <AdminOnly>
    <PipelinesInner />
  </AdminOnly>
);

const PipelinesInner = () => {
  const navigate = useNavigate();
  const { pipelines, stages } = usePipelines();
  const counts = useStageCounts();
  const invalidate = useInvalidate();
  const [editing, setEditing] = useState<any | null>(null); // pipeline, or {} for new
  const [deleting, setDeleting] = useState<any | null>(null);

  const refresh = async () => {
    await Promise.all([
      invalidate({ resource: "crm_pipelines", invalidates: ["list"] }),
      invalidate({ resource: "crm_pipeline_stages", invalidates: ["list"] }),
      invalidate({ resource: "crm_deals", invalidates: ["list", "detail"] }),
    ]);
    counts.reload();
  };

  const makeDefault = async (p: any) => {
    const { error } = await supabaseClient.rpc("crm_set_default_pipeline", { p_id: p.id });
    if (error) return message.error(error.message);
    message.success(`"${p.name}" is now the default pipeline`);
    refresh();
  };

  return (
    <Card>
      <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 8 }} wrap>
        <Space>
          <Button icon={<ArrowLeftOutlined />} onClick={() => navigate("/settings")} />
          <Title level={4} style={{ margin: 0 }}><ApartmentOutlined /> Pipelines</Title>
        </Space>
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing({})}>New pipeline</Button>
      </Space>
      <Text type="secondary">
        Each pipeline has its own stages. New deals go into the default pipeline unless you pick another.
      </Text>

      {!pipelines.length ? <Spin style={{ display: "block", margin: 40 }} /> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 16 }}>
          {pipelines.map((p) => {
            const st = stages.filter((s) => s.pipeline_id === p.id);
            const n = counts.ofPipeline(p.id);
            return (
              <Card key={p.id} size="small"
                title={<Space>{p.name}{p.is_default ? <Tag color="gold">Default</Tag> : null}
                  <Text type="secondary" style={{ fontWeight: 400 }}>{n.toLocaleString("en-IN")} deals</Text></Space>}
                extra={
                  <Space>
                    {p.is_default ? (
                      <Tooltip title="Default pipeline"><StarFilled style={{ color: "#f5a623" }} /></Tooltip>
                    ) : (
                      <Button size="small" icon={<StarOutlined />} onClick={() => makeDefault(p)}>Make default</Button>
                    )}
                    <Button size="small" icon={<EditOutlined />} onClick={() => setEditing(p)}>Edit</Button>
                    <Tooltip title={p.is_default ? "Make another pipeline the default first" : ""}>
                      <Button size="small" danger icon={<DeleteOutlined />} disabled={p.is_default}
                        onClick={() => setDeleting(p)}>Delete</Button>
                    </Tooltip>
                  </Space>
                }>
                <Space wrap size={[6, 6]}>
                  {st.map((s) => (
                    <Tag key={s.id} color={KIND_COLOR[s.kind]} style={{ borderRadius: 999 }}>
                      {s.label} · {s.probability}% · {counts.of(p.id, s.value)}
                    </Tag>
                  ))}
                </Space>
              </Card>
            );
          })}
        </div>
      )}

      {editing ? (
        <PipelineEditor
          pipeline={editing.id ? editing : null}
          stages={editing.id ? stages.filter((s) => s.pipeline_id === editing.id) : TEMPLATE}
          dealsIn={(v) => counts.of(editing.id, v)}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); refresh(); }}
        />
      ) : null}
      {deleting ? (
        <DeletePipeline
          pipeline={deleting}
          pipelines={pipelines}
          stages={stages}
          dealsIn={(v) => counts.of(deleting.id, v)}
          total={counts.ofPipeline(deleting.id)}
          onClose={() => setDeleting(null)}
          onDone={() => { setDeleting(null); refresh(); }}
        />
      ) : null}
    </Card>
  );
};

// ---- Create / edit one pipeline ----------------------------------------------
const PipelineEditor = ({
  pipeline, stages: initial, dealsIn, onClose, onSaved,
}: {
  pipeline: any | null; stages: any[]; dealsIn: (value?: string) => number;
  onClose: () => void; onSaved: () => void;
}) => {
  const [name, setName] = useState(pipeline?.name ?? "");
  const [rows, setRows] = useState<Stage[]>(() =>
    initial.map((s) => ({ id: s.id, value: s.value, label: s.label, kind: s.kind, probability: s.probability })));
  const [makeDefault, setMakeDefault] = useState(false);
  const [moves, setMoves] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Saved stages that were removed but still have deals: user picks where they go.
  const removedWithDeals = initial
    .filter((s) => !rows.some((r) => r.id === s.id) && dealsIn(s.value) > 0)
    .map((s) => ({ value: s.value as string, label: s.label as string, n: dealsIn(s.value) }));
  const targets = rows.filter((r) => r.label.trim()).map((r) => r.label.trim());

  const set = (i: number, patch: Partial<Stage>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const move = (i: number, d: number) =>
    setRows((rs) => {
      const j = i + d;
      if (j < 0 || j >= rs.length) return rs;
      const c = [...rs];
      [c[i], c[j]] = [c[j], c[i]];
      return c;
    });
  const add = () =>
    setRows((rs) => {
      const at = rs.findIndex((r) => r.kind !== "open");
      const c = [...rs];
      c.splice(at < 0 ? c.length : at, 0, { label: "", kind: "open", probability: 50 });
      return c;
    });

  const save = async () => {
    const problem = validateStages(name, rows);
    if (problem) return message.error(problem);
    const missing = removedWithDeals.find((s) => !moves[s.value] || !targets.some((t) => t.toLowerCase() === moves[s.value].toLowerCase()));
    if (missing) return message.error(`Choose where the ${missing.n} deal(s) in "${missing.label}" should go`);
    setSaving(true);
    const p_moves: Record<string, string> = {};
    removedWithDeals.forEach((s) => (p_moves[s.value] = moves[s.value]));
    const { error } = await supabaseClient.rpc("crm_save_pipeline", {
      p_id: pipeline?.id ?? null,
      p_name: name.trim(),
      p_stages: rows.map((r) => ({ id: r.id ?? null, label: r.label.trim(), kind: r.kind, probability: r.probability })),
      p_make_default: makeDefault,
      p_moves,
    });
    setSaving(false);
    if (error) return message.error(error.message);
    message.success(pipeline ? "Pipeline saved" : "Pipeline created");
    onSaved();
  };

  return (
    <Modal open title={pipeline ? `Edit pipeline` : "New pipeline"} width={760} onCancel={onClose}
      onOk={save} okText="Save" confirmLoading={saving} destroyOnHidden maskClosable={false}>
      <Space direction="vertical" style={{ width: "100%" }} size={12}>
        <div>
          <Text strong>Pipeline name</Text>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Retail Sales" maxLength={80} />
        </div>

        <div>
          <div style={{ display: "grid", gridTemplateColumns: "56px 1fr 150px 110px 70px 32px", gap: 8, padding: "0 4px 6px" }}>
            <span /><Text type="secondary">Stage</Text><Text type="secondary">Type</Text>
            <Text type="secondary">Probability</Text><Text type="secondary">Deals</Text><span />
          </div>
          {rows.map((r, i) => {
            const n = r.id ? dealsIn(r.value) : 0;
            return (
              <div key={r.id ?? `new-${i}`}
                style={{ display: "grid", gridTemplateColumns: "56px 1fr 150px 110px 70px 32px", gap: 8, alignItems: "center", marginBottom: 6 }}>
                <Space size={0}>
                  <Button size="small" type="text" icon={<ArrowUpOutlined />} disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up" />
                  <Button size="small" type="text" icon={<ArrowDownOutlined />} disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label="Move down" />
                </Space>
                <Input value={r.label} placeholder="Stage name" maxLength={60} status={!r.label.trim() ? "error" : undefined}
                  onChange={(e) => set(i, { label: e.target.value })} />
                <Select value={r.kind} options={KINDS}
                  onChange={(kind) => set(i, { kind, probability: kind === "won" ? 100 : kind === "lost" ? 0 : r.probability })} />
                <InputNumber value={r.probability} min={0} max={100} addonAfter="%" style={{ width: "100%" }}
                  onChange={(v) => set(i, { probability: Number(v ?? 0) })} />
                <Text type="secondary">{n.toLocaleString("en-IN")}</Text>
                <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="Remove stage"
                  disabled={rows.length <= 1}
                  onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} />
              </div>
            );
          })}
          <Button type="dashed" icon={<PlusOutlined />} onClick={add} style={{ marginTop: 4 }}>Add stage</Button>
        </div>

        {removedWithDeals.length ? (
          <Alert type="warning" showIcon
            message="Some removed stages still have deals"
            description={
              <Space direction="vertical" style={{ width: "100%" }}>
                {removedWithDeals.map((s) => (
                  <Space key={s.value} wrap>
                    <Text>Move the {s.n} deal(s) in <b>{s.label}</b> to</Text>
                    <Select style={{ minWidth: 200 }} placeholder="Choose a stage" value={moves[s.value]}
                      options={targets.map((t) => ({ value: t, label: t }))}
                      onChange={(v) => setMoves((m) => ({ ...m, [s.value]: v }))} />
                  </Space>
                ))}
              </Space>
            } />
        ) : null}

        {!pipeline?.is_default ? (
          <Checkbox checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)}>
            Make this the default pipeline
          </Checkbox>
        ) : null}
        <Text type="secondary" style={{ fontSize: 12 }}>
          Every pipeline needs at least one Open stage, one Closed Won and one Closed Lost stage. A deal's status
          (open / won / lost) always follows its stage.
        </Text>
      </Space>
    </Modal>
  );
};

// ---- Delete a pipeline, moving its deals -------------------------------------------
const DeletePipeline = ({
  pipeline, pipelines, stages, dealsIn, total, onClose, onDone,
}: {
  pipeline: any; pipelines: any[]; stages: any[]; dealsIn: (v?: string) => number; total: number;
  onClose: () => void; onDone: () => void;
}) => {
  const others = pipelines.filter((p) => p.id !== pipeline.id);
  const [target, setTarget] = useState<string | undefined>((others.find((p) => p.is_default) ?? others[0])?.id);
  const [map, setMap] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const used = stages.filter((s) => s.pipeline_id === pipeline.id && dealsIn(s.value) > 0);
  const targetStages = stages.filter((s) => s.pipeline_id === target);

  // Default each stage to the same-named stage (or same type) in the target pipeline.
  useEffect(() => {
    const m: Record<string, string> = {};
    used.forEach((s) => {
      const same = targetStages.find((t) => t.label.toLowerCase() === s.label.toLowerCase())
        ?? targetStages.find((t) => t.kind === s.kind);
      if (same) m[s.value] = same.value;
    });
    setMap(m);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const run = async () => {
    if (total > 0 && used.some((s) => !map[s.value])) return message.error("Choose a stage for every group of deals");
    setBusy(true);
    const { error } = await supabaseClient.rpc("crm_delete_pipeline", {
      p_id: pipeline.id, p_target: total > 0 ? target : null, p_map: total > 0 ? map : {},
    });
    setBusy(false);
    if (error) return message.error(error.message);
    message.success(`Pipeline "${pipeline.name}" deleted${total ? `; ${total} deal(s) moved` : ""}`);
    onDone();
  };

  return (
    <Modal open title={`Delete "${pipeline.name}"?`} onCancel={onClose} footer={null} destroyOnHidden>
      {total === 0 ? (
        <Text>This pipeline has no deals. Deleting it can't be undone.</Text>
      ) : (
        <Space direction="vertical" style={{ width: "100%" }}>
          <Text>It has {total.toLocaleString("en-IN")} deal(s). They will move to another pipeline first.</Text>
          <Space wrap>
            <Text>Move deals to</Text>
            <Select style={{ minWidth: 220 }} value={target} onChange={setTarget}
              options={others.map((p) => ({ value: p.id, label: p.name }))} />
          </Space>
          {used.map((s) => (
            <Space key={s.id} wrap>
              <Text>{dealsIn(s.value)} in <b>{s.label}</b> →</Text>
              <Select style={{ minWidth: 200 }} value={map[s.value]} placeholder="Choose a stage"
                options={targetStages.map((t) => ({ value: t.value, label: t.label }))}
                onChange={(v) => setMap((m) => ({ ...m, [s.value]: v }))} />
            </Space>
          ))}
          {!others.length ? <Empty description="Create another pipeline first" /> : null}
        </Space>
      )}
      <div style={{ textAlign: "right", marginTop: 16 }}>
        <Space>
          <Button onClick={onClose}>Cancel</Button>
          <Popconfirm title="Delete this pipeline for good?" onConfirm={run} okButtonProps={{ danger: true }}>
            <Button danger type="primary" loading={busy} disabled={total > 0 && !others.length}>Delete pipeline</Button>
          </Popconfirm>
        </Space>
      </div>
    </Modal>
  );
};
