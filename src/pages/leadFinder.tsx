// Find leads, step by step: enter a website (or one sentence), AI reads it and splits
// the buyers into campaigns, then each campaign searches our own company database
// (Companies) or public LinkedIn results in Google (People).
import { useState } from "react";
import { useNavigate } from "react-router";
import { App, Button, Card, Col, Input, Row, Select, Space, Steps, Tabs, Typography } from "antd";
import { ArrowLeftOutlined, ArrowRightOutlined, PlusOutlined } from "@ant-design/icons";
import { supabaseClient } from "../supabaseClient";
import { CompanyMatches } from "../components/companyMatches";
import { PeopleMatches } from "../components/peopleMatches";
import { callFinder, type Campaign } from "../components/finderApi";

const { Text, Title, Paragraph } = Typography;

const countFor = async (keywords: string[]): Promise<number | null> => {
  if (!keywords.length) return 0;
  const { data, error } = await supabaseClient.rpc("crm_directory_search", { p_keywords: keywords, p_limit: 1 });
  return error ? null : data[0]?.total ?? 0;
};

let nextId = 1;

export const LeadFinder = () => {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const [site, setSite] = useState("");
  const [noSite, setNoSite] = useState(false); // describing the customer instead of giving a website
  const [phase, setPhase] = useState<"start" | "reading" | "counting" | "ready">("start");
  const [profile, setProfile] = useState({ company: "", offer: "" });
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [openId, setOpenId] = useState(0);

  const edit = (id: number, change: Partial<Campaign>) =>
    setCampaigns((all) => all.map((c) => (c.id === id ? { ...c, ...change } : c)));

  const recount = (list: Campaign[]) =>
    Promise.all(list.map(async (c) => {
      const count = await countFor(c.keywords);
      // Skip the answer if the keywords were changed while we waited.
      setCampaigns((all) => all.map((x) => (x.id === c.id && x.keywords === c.keywords ? { ...x, count } : x)));
    }));

  const start = async () => {
    setPhase("reading");
    try {
      const r = await callFinder({ action: "suggest", website: site });
      const list: Campaign[] = r.campaigns.map((c: any) => ({ ...c, id: nextId++, count: null }));
      setProfile({ company: r.company, offer: r.offer });
      setCampaigns(list);
      setOpenId(list[0].id);
      setPhase("counting");
      await recount(list);
      setPhase("ready");
    } catch (e: any) {
      message.error(e?.message || "Something went wrong");
      setPhase("start");
    }
  };

  const addCampaign = () => {
    const c: Campaign = { id: nextId++, name: "New campaign", why: "", industry: "", keywords: [], jobTitles: [], count: 0 };
    setCampaigns((all) => [...all, c]);
    setOpenId(c.id);
    setPhase("ready");
  };

  const reset = () => { setPhase("start"); setCampaigns([]); setProfile({ company: "", offer: "" }); };

  const setKeywords = (c: Campaign, keywords: string[]) => {
    edit(c.id, { keywords, count: null });
    recount([{ ...c, keywords }]);
  };

  const open = campaigns.find((c) => c.id === openId);
  const reading = phase === "reading";

  return (
    <div>
      <Space align="center" style={{ marginBottom: 12 }}>
        <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate("/leads")} aria-label="Back to leads" />
        <Title level={4} style={{ margin: 0 }}>Find leads</Title>
      </Space>

      <Card style={{ marginBottom: 16 }}>
        <Steps size="small" current={phase === "start" || reading ? 0 : phase === "counting" ? 1 : 2}
          items={[{ title: "Your company" }, { title: "Campaigns" }, { title: "Companies" }]} />
      </Card>

      {!open || phase === "start" || reading ? (
        <Card>
          <div style={{ maxWidth: 620, margin: "32px auto", textAlign: "center" }}>
            <Title level={2} style={{ marginTop: 0 }}>Find new customers</Title>
            <Paragraph type="secondary">
              {noSite ? "Describe your ideal customer in one sentence." : "Enter your company website."} AI finds who buys from you, then searches your company database.
            </Paragraph>
            <Space.Compact block>
              <Input size="large" value={site} onChange={(e) => setSite(e.target.value)} maxLength={300} disabled={reading}
                aria-label={noSite ? "Your ideal customer" : "Your website"}
                placeholder={noSite ? "Food factories in Pune that need packing machines" : "yourcompany.com"}
                onPressEnter={() => { if (site.trim() && !reading) start(); }} />
              <Button size="large" type="primary" icon={<ArrowRightOutlined />} onClick={start} loading={reading} disabled={!site.trim()} aria-label="Start" />
            </Space.Compact>
            <div style={{ marginTop: 12 }}>
              {reading ? <Text type="secondary">Reading and planning your campaigns. This can take up to a minute.</Text> : (
                <Space wrap>
                  <Button type="link" onClick={() => { setNoSite(!noSite); setSite(""); }}>{noSite ? "Use my website" : "I don't have a website"}</Button>
                  <Button type="link" onClick={addCampaign}>Enter keywords myself</Button>
                </Space>
              )}
            </div>
          </div>
        </Card>
      ) : (
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={7}>
            <Card>
              {profile.company ? <Title level={5} style={{ marginTop: 0 }}>{profile.company}</Title> : null}
              {profile.offer ? <Paragraph type="secondary">{profile.offer}</Paragraph> : null}
              <Button block onClick={reset} style={{ marginBottom: 20 }}>{profile.company ? "Wrong company?" : "Start again"}</Button>
              <Text strong>Campaigns</Text>
              <Space orientation="vertical" style={{ width: "100%", marginTop: 8 }}>
                {campaigns.map((c) => (
                  <Button key={c.id} block type={c.id === openId ? "primary" : "default"} onClick={() => setOpenId(c.id)}
                    aria-pressed={c.id === openId} style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{c.name}</span>
                    <span>{c.count == null ? "…" : c.count.toLocaleString("en-IN")}</span>
                  </Button>
                ))}
                <Button block type="dashed" icon={<PlusOutlined />} onClick={addCampaign}>New campaign</Button>
              </Space>
            </Card>
          </Col>
          <Col xs={24} lg={17}>
            <Card>
              <Title level={4} style={{ marginTop: 0 }}
                editable={{ onChange: (v) => { if (v.trim()) edit(open.id, { name: v.trim().slice(0, 60) }); } }}>{open.name}</Title>
              {open.why ? <Paragraph type="secondary">{open.why}</Paragraph> : null}
              <div style={{ marginBottom: 6 }}>Search keywords</div>
              <Select mode="tags" open={false} suffixIcon={null} tokenSeparators={[","]} maxCount={20} style={{ width: "100%" }} aria-label="Search keywords"
                value={open.keywords} onChange={(k) => setKeywords(open, k)} placeholder="food manufacturer, snacks, packaging" />
              <Tabs key={open.id} style={{ marginTop: 12 }} items={[
                { key: "companies", label: "Companies", children: <CompanyMatches campaign={open} onImported={() => recount(campaigns)} /> },
                { key: "people", label: "People", children: <PeopleMatches campaign={open} offer={profile.offer} /> },
              ]} />
            </Card>
          </Col>
        </Row>
      )}
    </div>
  );
};
