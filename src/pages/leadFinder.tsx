// Lead Finder: describe the customer you want, get people from public LinkedIn
// results in Google (edge function crm-lead-finder), pick, save as leads.
import { useState } from "react";
import { useNavigate } from "react-router";
import { useInvalidate } from "@refinedev/core";
import { Alert, App, Button, Card, Col, Form, Input, Row, Select, Space, Table, Tag, Tooltip, Typography } from "antd";
import { ArrowLeftOutlined, LinkedinOutlined, MailOutlined, SearchOutlined } from "@ant-design/icons";
import { supabaseClient } from "../supabaseClient";

const { Text, Title } = Typography;

type Contact = { website: string; email: string; emailKind: "" | "person" | "company"; guess: string; phone: string };
type Person = {
  external_id: string; linkedin_url: string; first_name: string; last_name: string; title: string;
  company_name: string; city: string; score: number | null; reason: string; known: boolean; contact?: Contact;
};

const call = async (body: Record<string, unknown>) => {
  const { data, error } = await supabaseClient.functions.invoke("crm-lead-finder", { body });
  if (error) {
    // The function's own message is in the response body.
    const detail = await (error as any).context?.json?.().catch(() => null);
    throw new Error(detail?.error || "Lead Finder did not answer. Please try again.");
  }
  return data;
};

const nameOf = (p: Person) => [p.first_name, p.last_name].filter(Boolean).join(" ");

const notesFor = (p: Person) =>
  [
    p.score != null ? `Lead Finder score: ${p.score}/100${p.reason ? `. ${p.reason}` : ""}` : "",
    p.contact?.emailKind === "company" ? "The email is the company's general address, from its website." : "",
    p.contact?.phone ? "The phone number is from the company's website." : "",
    p.contact?.guess ? `Guessed email, NOT verified: ${p.contact.guess}` : "",
  ].filter(Boolean).join("\n");

export const LeadFinder = () => {
  const [form] = Form.useForm();
  const navigate = useNavigate();
  const invalidate = useInvalidate();
  const { message } = App.useApp();
  const [people, setPeople] = useState<Person[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState<"" | "suggest" | "search" | "more" | "contact" | "save">("");
  const [info, setInfo] = useState({ left: null as number | null, more: false, page: 1, scored: true });
  const [query, setQuery] = useState<any>(null);
  const [industries, setIndustries] = useState<string[]>([]);

  const run = async (kind: typeof busy, work: () => Promise<void>) => {
    setBusy(kind);
    try { await work(); } catch (e: any) { message.error(e?.message || "Something went wrong"); } finally { setBusy(""); }
  };

  const suggest = () =>
    run("suggest", async () => {
      const r = await call({ action: "suggest", website: form.getFieldValue("website") });
      setIndustries(r.industries);
      form.setFieldsValue({ offer: r.offer, jobTitles: r.jobTitles, industry: r.industries[0] });
      message.success("Filled in from your website. Check it, then search.");
    });

  const search = (values: any, page = 1) =>
    run(page > 1 ? "more" : "search", async () => {
      const r = await call({ action: "search", ...values, page });
      const old = page > 1 ? people ?? [] : [];
      const seen = new Set(old.map((p) => p.external_id));
      setPeople([...old, ...r.people.filter((p: Person) => !seen.has(p.external_id))]);
      if (page === 1) setPicked([]);
      setQuery(values);
      setInfo({ left: r.left, more: r.more, page, scored: r.scored || !r.people.length });
    });

  const chosen = (people ?? []).filter((p) => picked.includes(p.external_id) && !p.known);

  const findContacts = () =>
    run("contact", async () => {
      for (const p of chosen.filter((x) => !x.contact && x.company_name)) {
        const { left, ...contact } = await call({
          action: "contact", company: p.company_name, location: query?.location, firstName: p.first_name, lastName: p.last_name,
        });
        setPeople((all) => all!.map((x) => (x.external_id === p.external_id ? { ...x, contact } : x)));
        setInfo((i) => ({ ...i, left }));
      }
    });

  const save = () =>
    run("save", async () => {
      const { data, error } = await supabaseClient.rpc("crm_lead_finder_save", {
        p_rows: chosen.slice(0, 100).map((p) => ({
          external_id: p.external_id, linkedin_url: p.linkedin_url, first_name: p.first_name || null, last_name: p.last_name,
          title: p.title || null, company_name: p.company_name || null, city: p.city || null,
          email: p.contact?.email || null, phone: p.contact?.phone || null, website: p.contact?.website || null,
          notes: notesFor(p) || null,
        })),
      });
      if (error) throw new Error(error.message);
      const saved = new Set(chosen.slice(0, 100).map((p) => p.external_id));
      setPeople((all) => all!.map((p) => (saved.has(p.external_id) ? { ...p, known: true } : p)));
      setPicked([]);
      invalidate({ resource: "crm_leads", invalidates: ["list"] });
      message.success(`${data.inserted} lead${data.inserted === 1 ? "" : "s"} saved${data.skipped ? `, ${data.skipped} already in your CRM` : ""}`);
    });

  return (
    <div>
      <Space align="center" style={{ marginBottom: 12 }}>
        <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate("/leads")} aria-label="Back to leads" />
        <Title level={4} style={{ margin: 0 }}>Find leads</Title>
      </Space>

      <Card style={{ marginBottom: 16 }}>
        <Form form={form} layout="vertical" onFinish={(v) => search(v)} requiredMark={false}>
          <Form.Item label="Your website (optional)" extra="AI reads it and suggests who to look for.">
            <Space.Compact block>
              <Form.Item name="website" noStyle>
                <Input placeholder="yourcompany.com" onPressEnter={(e) => { e.preventDefault(); suggest(); }} />
              </Form.Item>
              <Button onClick={suggest} loading={busy === "suggest"} disabled={!!busy}>Suggest for me</Button>
            </Space.Compact>
          </Form.Item>
          <Row gutter={16}>
            <Col xs={24} md={9}>
              <Form.Item label="Job titles" name="jobTitles" rules={[{ required: true, message: "Add at least one job title" }]}>
                <Select mode="tags" open={false} suffixIcon={null} tokenSeparators={[","]} maxCount={5} placeholder="Founder, Owner, Director" />
              </Form.Item>
            </Col>
            <Col xs={24} md={8}>
              <Form.Item label="Type of business" name="industry" rules={[{ required: true, whitespace: true, message: "Enter a type of business" }]}
                extra={industries.length > 1 ? (
                  <Space wrap size={4} style={{ marginTop: 4 }}>
                    {industries.map((i) => <Tag key={i} style={{ cursor: "pointer" }} onClick={() => form.setFieldsValue({ industry: i })}>{i}</Tag>)}
                  </Space>
                ) : null}>
                <Input placeholder="Real estate" maxLength={100} />
              </Form.Item>
            </Col>
            <Col xs={24} md={7}>
              <Form.Item label="City or area" name="location"><Input placeholder="Pune" maxLength={100} /></Form.Item>
            </Col>
          </Row>
          <Form.Item label="What you sell (optional, for better scores)" name="offer"><Input maxLength={300} /></Form.Item>
          <Space wrap>
            <Button type="primary" htmlType="submit" icon={<SearchOutlined />} loading={busy === "search"} disabled={!!busy}>Find people</Button>
            {busy === "search" ? <Text type="secondary">Searching and scoring. This can take up to a minute.</Text>
              : info.left != null ? <Text type="secondary">{info.left} of 60 credits left today. A search uses 2, contact details use 1 per person.</Text> : null}
          </Space>
        </Form>
      </Card>

      {people ? (
        <Card
          title={`${people.length} ${people.length === 1 ? "person" : "people"} found`}
          extra={
            <Space wrap>
              <Tooltip title="Looks on the company's own website for a published email and phone">
                <Button icon={<MailOutlined />} onClick={findContacts} loading={busy === "contact"}
                  disabled={!!busy || !chosen.some((p) => !p.contact && p.company_name)}>Find email and phone</Button>
              </Tooltip>
              <Button type="primary" onClick={save} loading={busy === "save"} disabled={!!busy || !chosen.length}>
                Save {chosen.length || ""} as lead{chosen.length === 1 ? "" : "s"}
              </Button>
            </Space>
          }
        >
          {!info.scored ? (
            <Alert type="warning" showIcon style={{ marginBottom: 12 }} title="The AI was busy, so these people have no score. You can still pick and save them." />
          ) : null}
          <Table<Person>
            rowKey="external_id"
            dataSource={people}
            pagination={false}
            scroll={{ x: 800 }}
            locale={{ emptyText: "No one found. Try fewer words, a bigger city or another job title." }}
            rowSelection={{
              selectedRowKeys: picked,
              onChange: (k) => setPicked(k as string[]),
              getCheckboxProps: (p) => ({ disabled: p.known }),
            }}
            columns={[
              { title: "Person", render: (_, p) => (
                <div>
                  <Space size={6}>
                    <Text strong>{nameOf(p)}</Text>
                    <a href={p.linkedin_url} target="_blank" rel="noopener noreferrer" aria-label={`LinkedIn profile of ${nameOf(p)}`}><LinkedinOutlined /></a>
                    {p.known ? <Tag color="green">In your CRM</Tag> : null}
                  </Space>
                  <div style={{ fontSize: 12.5, color: "#55596b" }}>{p.title || "—"}</div>
                </div>
              ) },
              { title: "Company", render: (_, p) => (
                <div>{p.company_name || "—"}{p.city ? <div style={{ fontSize: 12.5, color: "#868e96" }}>{p.city}</div> : null}</div>
              ) },
              { title: "Fit", width: 260, render: (_, p) => p.score == null ? "—" : (
                <div>
                  <Tag color={p.score >= 70 ? "green" : p.score >= 40 ? "orange" : "default"}>{p.score}</Tag>
                  <span style={{ fontSize: 12.5, color: "#55596b" }}>{p.reason}</span>
                </div>
              ) },
              { title: "Contact", width: 250, render: (_, { contact: c }) => !c ? "—" : (
                <div style={{ fontSize: 12.5 }}>
                  {c.email ? <div>{c.email} {c.emailKind === "company" ? <Tag>company</Tag> : <Tag color="green">published</Tag>}</div> : null}
                  {c.phone ? <div>{c.phone}</div> : null}
                  {c.guess ? <div><Text type="secondary">{c.guess}</Text> <Tag color="orange">guess, not verified</Tag></div> : null}
                  {!c.website ? <Text type="secondary">Company website not found</Text> : !c.email && !c.phone && !c.guess ? <Text type="secondary">Nothing published</Text> : null}
                </div>
              ) },
            ]}
          />
          {info.more ? (
            <div style={{ textAlign: "center", marginTop: 16 }}>
              <Button onClick={() => search(query, info.page + 1)} loading={busy === "more"} disabled={!!busy}>Find more people</Button>
            </div>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
};
