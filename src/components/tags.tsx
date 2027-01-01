// Tags on leads, contacts, companies and deals (crm_tags.sql). A tag is just a word on
// the record: typing a new one creates it. Its color comes from the word itself.
import { useState } from "react";
import { useUpdate } from "@refinedev/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Select, Tag } from "antd";
import { PlusOutlined } from "@ant-design/icons";
import { supabaseClient } from "../supabaseClient";
import type { FieldDef } from "./fieldForm";

const COLORS = ["blue", "green", "gold", "purple", "magenta", "cyan", "volcano", "geekblue", "orange", "lime"];
const colorOf = (tag: string) => {
  let h = 0;
  for (const ch of tag.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
};

// Lets the lists filter, show and export tags like any other field.
export const TAG_FIELD: FieldDef = {
  id: "__tags", api_name: "tags", label: "Tags", field_type: "tags", is_system: true, required: false,
  options: [], section: "", col: 1, position: 999, is_unused: false,
};

export const TagList = ({ tags }: { tags?: string[] | null }) => (
  <>{(tags ?? []).map((t) => <Tag key={t} color={colorOf(t)}>{t}</Tag>)}</>
);

const OPTIONS_KEY = ["crm-tag-options"];
// Tags already in use, most used first.
const useTagOptions = () =>
  useQuery({
    queryKey: OPTIONS_KEY,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabaseClient.rpc("crm_tag_options");
      if (error) throw error;
      return (data as { tag: string }[]).map((t) => ({ label: t.tag, value: t.tag }));
    },
  });

export const TagFilterSelect = ({ value, onChange, allowNew }: { value?: string[]; onChange: (v: string[]) => void; allowNew?: boolean }) => {
  const { data, isLoading } = useTagOptions();
  return (
    <Select mode={allowNew ? "tags" : "multiple"} style={{ width: "100%" }} placeholder={allowNew ? "Pick or type a tag" : "Pick tags"} optionFilterProp="label" loading={isLoading}
      options={data ?? []} value={value ?? []} onChange={(v) => onChange(v)} />
  );
};

const AddTags = ({ tags, onSave, onCancel, saving }: {
  tags: string[]; onSave: (tags: string[]) => void; onCancel: () => void; saving: boolean;
}) => {
  const { data = [] } = useTagOptions();
  const [picked, setPicked] = useState<string[]>([]);
  const has = new Set(tags.map((t) => t.toLowerCase()));
  // "hot" typed when "Hot" already exists uses "Hot", so filters find both.
  const known = new Map(data.map((o) => [o.value.toLowerCase(), o.value]));
  const pick = (v: string[]) =>
    setPicked([...new Set(v.map((t) => t.trim()).filter(Boolean).map((t) => known.get(t.toLowerCase()) ?? t))]);
  return (
    <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
      <Select mode="tags" size="small" autoFocus defaultOpen style={{ minWidth: 220 }} placeholder="Pick or type a tag" aria-label="Add tags"
        tokenSeparators={[",", ";"]} optionFilterProp="label" value={picked} onChange={pick}
        options={data.filter((o) => !has.has(o.value.toLowerCase()))} />
      <Button size="small" type="primary" loading={saving} disabled={!picked.length} onClick={() => onSave([...tags, ...picked])}>Save</Button>
      <Button size="small" onClick={onCancel}>Cancel</Button>
    </span>
  );
};

// Tags on a record page: remove with ×, add with the button.
export const TagEditor = ({ resource, record }: { resource: string; record?: any }) => {
  const [adding, setAdding] = useState(false);
  const queryClient = useQueryClient();
  const { mutateAsync, mutation } = useUpdate();
  if (!record) return null;
  const tags: string[] = record.tags ?? [];
  const save = async (next: string[]) => {
    try {
      await mutateAsync({ resource, id: record.id, values: { tags: next }, mutationMode: "pessimistic", successNotification: false });
      setAdding(false);
      queryClient.invalidateQueries({ queryKey: OPTIONS_KEY });
    } catch { /* the app shows the error */ }
  };
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginTop: 12 }}>
      {tags.map((t) => (
        <Tag key={t} color={colorOf(t)} closable={!mutation.isPending} style={{ marginInlineEnd: 0 }}
          onClose={(e) => { e.preventDefault(); save(tags.filter((x) => x !== t)); }}>
          {t}
        </Tag>
      ))}
      {adding ? (
        <AddTags tags={tags} saving={mutation.isPending} onSave={save} onCancel={() => setAdding(false)} />
      ) : (
        <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => setAdding(true)}>Add tag</Button>
      )}
    </div>
  );
};
