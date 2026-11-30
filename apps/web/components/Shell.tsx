"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useDemo } from "./DemoProvider";
import { Assistant } from "./Assistant";
import { DEMO_STAGES, DEMO_STAGES_AR } from "@/lib/demoStages";
import { useTwin } from "@/lib/twin/store";
import { useGo } from "@/lib/twin/nav";
import { hm } from "@/lib/twin/model";

const NAV: { key: string; href: string; icon: string; group?: string }[] = [
  { key: "dashboard", href: "/dashboard", icon: "M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z", group: "OPERATIONS" },
  { key: "liveMonitoring", href: "/live-monitoring", icon: "M12 12m-3 0a3 3 0 1 0 6 0 3 3 0 1 0-6 0M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14" },
  { key: "releaseTimeline", href: "/release-timeline", icon: "M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18" },
  { key: "aiInvestigator", href: "/ai-investigator", icon: "M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2zM19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" },
  { key: "methaneEvents", href: "/events", icon: "M12 3L2 20h20zM12 10v4M12 17v.5" },
  { key: "priorityCenter", href: "/priority-center", icon: "M12 3l2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.4 2.8 1-6L3.3 9.4l6-.9z" },
  { key: "analytics", href: "/analytics", icon: "M4 20h16M6 16l4-6 4 3 5-8", group: "INSIGHTS" },
  { key: "esgReport", href: "/esg-report", icon: "M12 22c5-3 8-7 8-12V5l-8-3-8 3v5c0 5 3 9 8 12zM9 12l2 2 4-4" },
  { key: "workOrders", href: "/work-orders", icon: "M9 3h6v3H9zM5 5h14v16H5zM9 12l2 2 4-4", group: "MANAGE" },
  { key: "facilities", href: "/facilities", icon: "M3 21V9l6-4v4l6-4v4l6-4v16zM7 17h2M12 17h2M17 17h2" },
  { key: "dataSources", href: "/data-sources", icon: "M4 7h16M4 7l3-3M4 7l3 3M20 17H4M20 17l-3-3M20 17l-3 3" },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const t = useTranslations();
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const demo = useDemo();
  const { twin: T, events, act } = useTwin();
  const go = useGo();
  const [bell, setBell] = useState(false);
  const [ring, setRing] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; msg: string; cr: boolean }[]>([]);

  useEffect(() => {
    let n = 0;
    const onToast = (e: Event) => {
      const { msg, cr } = (e as CustomEvent).detail;
      const id = ++n;
      setToasts((x) => [...x.slice(-3), { id, msg, cr }]);
      setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), 5000);
    };
    const onRing = () => { setRing(false); requestAnimationFrame(() => setRing(true)); };
    const onBell = () => { setBell(true); act.markRead(); };
    window.addEventListener("emissiq:toast", onToast);
    window.addEventListener("emissiq:ring", onRing);
    window.addEventListener("emissiq:bell", onBell);
    const away = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest(".bellp,.bell,[data-allalerts]")) setBell(false); };
    document.addEventListener("click", away);
    return () => { window.removeEventListener("emissiq:toast", onToast); window.removeEventListener("emissiq:ring", onRing); window.removeEventListener("emissiq:bell", onBell); document.removeEventListener("click", away); };
  }, [act]);

  const stripped = pathname.replace(`/${locale}`, "") || "/dashboard";
  const active = events.filter((e) => e.status !== "Closed").length;
  const stageIdx = demo.currentStageKey ? DEMO_STAGES.findIndex((s) => s.key === demo.currentStageKey) : -1;
  const switchLocale = (next: string) => router.push(`/${next}${pathname.replace(`/${locale}`, "") || "/dashboard"}`);
  const streaming = demo.connected;

  return (
    <div>
      <header className="hdr">
        <div className="hrow">
          <Link className="logo" href={`/${locale}/dashboard`}>
            <span className="mk"><svg width="22" height="22" viewBox="0 0 24 24"><path d="M12 2c3 4 7 7 7 12a7 7 0 0 1-14 0c0-3 2-5 3-6 0 3 2 4 3 4-1-4 0-7 1-10z" fill="#e8f2ec" /><path d="M12 13c1.5 1.5 3 2.5 3 4.5a3 3 0 0 1-6 0c0-1.5 1.5-3 3-4.5z" fill="#4caf7d" /></svg></span>
            <span><b>{t("brand.name")}</b><small>{t("brand.tagline")}</small></span>
          </Link>
          <div className="hr">
            <button className={`bell ${ring ? "ring" : ""}`} aria-label="Alerts" onClick={(e) => { e.stopPropagation(); setBell((v) => !v); act.markRead(); }}>
              <svg viewBox="0 0 24 24"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0" /></svg>
              <span>{T.unread > 0 ? (T.unread > 99 ? "99+" : T.unread) : ""}</span>
            </button>
            <div className={`bellp ${bell ? "on" : ""}`}>
              <h4>Alerts <a href="#" data-allalerts onClick={(e) => { e.preventDefault(); act.markRead(); }} style={{ fontWeight: 600, color: "var(--gr2)" }}>Mark all read</a></h4>
              {T.alerts.slice(0, 30).map((a) => (
                <div className="fe" key={a.id} onClick={() => { setBell(false); go.alertRef(a.ref); }}>
                  <i className={{ crit: "c", warn: "w", info: "i", ok: "o" }[a.sev]} /><span>{a.msg}</span><time>{hm(a.t)}</time>
                </div>
              ))}
              {!T.alerts.length && <div className="empty">No alerts</div>}
            </div>
            <span className={`pill ${streaming ? "live" : "off"}`} title={streaming ? "WebSocket connected" : "Live stream offline: using the local plume model"}><i />{streaming ? "LIVE" : "OFFLINE"}</span>
            <span className="pill sim"><i /><span>{t("demo.badge")}</span></span>
            <button className="btn pe" onClick={() => demo.runDemo()} disabled={demo.running}>
              <svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z" /></svg><span>{demo.running ? t("demo.running") : t("demo.run")}</span>
            </button>
            <button className="btn" onClick={() => demo.resetDemo()}>{t("demo.reset")}</button>
            <div className="lang"><button className={locale === "en" ? "on" : ""} onClick={() => switchLocale("en")}>EN</button>/<button className={locale === "ar" ? "on" : ""} onClick={() => switchLocale("ar")}>عربي</button></div>
          </div>
        </div>
        <div className="stg">
          <b>{t("demo.stageLabel")}:</b>
          {DEMO_STAGES.map((s, i) => (
            <span key={s.key} className={i < stageIdx ? "done" : i === stageIdx ? (demo.running ? "cur" : "done") : ""}>{locale === "ar" ? DEMO_STAGES_AR[s.key] : s.label}{i < DEMO_STAGES.length - 1 ? <em style={{ marginInlineStart: 6 }}>→</em> : null}</span>
          ))}
        </div>
      </header>
      <div className="app">
        <aside className="side">
          <nav className="nav">
            {NAV.map((n) => {
              const on = stripped.startsWith(n.href);
              return (
                <div key={n.key}>
                  {n.group && <div className="ng">{n.group}</div>}
                  <Link href={`/${locale}${n.href}`} className={on ? "on" : ""}>
                    <svg viewBox="0 0 24 24"><path d={n.icon} /></svg>{t(`nav.${n.key}`)}
                    {n.key === "methaneEvents" && <span className="bd">{active}</span>}
                  </Link>
                </div>
              );
            })}
          </nav>
          <div className="vcard">
            <div className="t"><svg width="40" height="48" viewBox="0 0 24 28"><path d="M12 1c3.5 5 8 8 8 14a8 8 0 0 1-16 0c0-3.5 2.4-6 3.5-7 0 3.5 2.3 4.7 3.5 4.7-1.2-4.7 0-8.2 1-11.7z" fill="#1f4b39" /><path d="M12 15c1.8 1.8 3.5 3 3.5 5.3a3.5 3.5 0 0 1-7 0c0-1.8 1.8-3.5 3.5-5.3z" fill="#7bc49c" /></svg></div>
            <div className="b"><b>{t("brand.name")}</b><span>{t("footer.tagline")}</span>
              <div className="fl"><svg width="18" height="12" viewBox="0 0 18 12"><rect width="18" height="4" fill="#fff" /><rect width="18" height="4" y="4" fill="#db161b" /><rect width="18" height="4" y="8" fill="#008000" /><rect width="5" height="12" fill="#db161b" /></svg>{t("footer.vision")}</div>
            </div>
          </div>
        </aside>
        <main className="mn">{children}</main>
      </div>
      <Assistant />
      <div className="toasts">{toasts.map((x) => <div key={x.id} className={`toast ${x.cr ? "cr" : ""}`}>{x.msg}</div>)}</div>
    </div>
  );
}
