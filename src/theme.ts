import type { ThemeConfig } from "antd";
import { theme as antdTheme } from "antd";

// C-ORE CRM visual theme — a refined, modern SaaS look layered on antd.
export const coreTheme: ThemeConfig = {
  algorithm: antdTheme.defaultAlgorithm,
  token: {
    colorPrimary: "#3758f9",
    colorInfo: "#3758f9",
    colorLink: "#3758f9",
    borderRadius: 8,
    borderRadiusLG: 12,
    controlHeight: 38,
    fontSize: 14,
    colorBgLayout: "#f4f6fb",
    colorTextHeading: "#101322",
    fontFamily:
      "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  },
  components: {
    Layout: {
      headerBg: "#ffffff",
      siderBg: "#0f1222",
      bodyBg: "#f4f6fb",
    },
    Menu: {
      darkItemBg: "#0f1222",
      darkSubMenuItemBg: "#0f1222",
      darkItemSelectedBg: "#3758f9",
      darkItemHoverBg: "rgba(255,255,255,0.06)",
      itemBorderRadius: 8,
      itemMarginInline: 8,
    },
    Card: {
      borderRadiusLG: 14,
    },
    Table: {
      headerBg: "#f7f8fc",
      headerColor: "#55596b",
      headerSplitColor: "transparent",
      rowHoverBg: "#f5f7ff",
      cellPaddingBlock: 14,
    },
    Button: {
      controlHeight: 38,
      fontWeight: 500,
      primaryShadow: "0 2px 8px rgba(55,88,249,0.25)",
    },
    Input: { controlHeight: 38 },
    Select: { controlHeight: 38 },
    Tag: { borderRadiusSM: 6 },
  },
};
