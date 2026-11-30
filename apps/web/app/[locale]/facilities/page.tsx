"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { api, AnalyticsSummary, Facility } from "@/lib/api";
import { useDemo } from "@/components/DemoProvider";
import { toast } from "@/lib/twin/store";
import { PageHead, Spark } from "@/components/ui";

const TWIN: Record<string, [string, string]> = {
  "FAC-FAHUD-DEMO": ["Live digital twin", "Continuous"], "FAC-NIMR": ["Onboarding · Q1 2027", "Quarterly survey"],
  "FAC-YIBAL": ["Onboarding · Q2 2027", "Quarterly survey"], "FAC-MARMUL": ["Planned", "Semi-annual survey"],
};
const SENS: Record<string, number> = { "FAC-FAHUD-DEMO": 6 };

export default function FacilitiesPage() {
  const t = useTranslations();
  const locale = useLocale();
  const demo = useDemo();
  const [fac, setFac] = useState<Facility[]>([]);
  const [sum, setSum] = useState<AnalyticsSummary | null>(null);
  useEffect(() => { api.get<Facility[]>("/api/facilities").then(setFac).catch(() => {}); api.get<AnalyticsSummary>("/api/analytics/summary?days=90").then(setSum).catch(() => {}); }, [demo.version]);
  const days = sum?.daily_methane_detected_kg ?? [];
  return (
    <div>
      <PageHead title={t("facilities.title")} sub={t("facilities.subtitle")} />
      <div className="grid g2">
        {fac.map((x) => {
          const attn = x.open_events > 0, cmp = sum?.facility_comparison.find((c) => c.facility_id === x.id);
          const [twin, ldar] = TWIN[x.id] ?? ["Planned", "Survey"];
          return (
            <div className="card fc" key={x.id}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}><b style={{ fontSize: 15.5 }}>{x.name}</b><span className={`tag ${attn ? "t-Critical" : "t-Normal"}`} style={{ marginInlineStart: "auto" }}>{attn ? "Attention" : "Normal"}</span></div>
              <div className="muted" style={{ fontSize: 12.5 }}>{x.region} · {x.block}</div>
              <div className="meta">
                <div><small>{t("facilities.equipment")}</small><b>{x.equipment_count}</b></div>
                <div><small>{t("facilities.openEvents")}</small><b style={{ color: attn ? "var(--cr)" : "inherit" }}>{x.open_events}</b></div>
                <div><small>Sensors</small><b>{SENS[x.id] ?? 0}</b></div>
                <div><small>Events 90 d</small><b>{cmp?.events ?? 0}</b></div>
              </div>
              <div style={{ height: 40 }}><Spark d={x.id === "FAC-FAHUD-DEMO" ? days.map((d) => d.methane_kg) : []} c={attn ? "#c62828" : "#2a6049"} w={300} h={40} /></div>
              <dl className="dr" style={{ margin: "10px 0 12px" }}><dt>Digital twin</dt><dd>{twin}</dd><dt>Leak detection</dt><dd>{ldar}</dd></dl>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                {x.is_simulated && <span className="simt">SIMULATED DEMONSTRATION DATA</span>}
                {x.id === "FAC-FAHUD-DEMO" ? <Link className="btn sm gr" style={{ marginInlineStart: "auto" }} href={`/${locale}/live-monitoring`}>Open live twin</Link>
                  : <button className="btn sm" style={{ marginInlineStart: "auto" }} onClick={() => toast(`Onboarding request logged for ${x.name}. Sensor layout study will be shared within 5 days.`)}>Request twin onboarding</button>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
