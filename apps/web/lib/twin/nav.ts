"use client";

import { useRouter } from "next/navigation";
import { useLocale } from "next-intl";
import { useTwin } from "./store";

/** Navigation helpers shared by panels, alerts and the assistant. */
export function useGo() {
  const router = useRouter();
  const locale = useLocale();
  const { act } = useTwin();
  const href = (p: string) => `/${locale}${p}`;
  return {
    href,
    push: (p: string) => router.push(href(p)),
    openEvent: (id: string) => router.push(href(`/events/${id}`)),
    openLive: (tag?: string, sn?: string) => {
      router.push(href("/live-monitoring"));
      setTimeout(() => (sn ? act.selectSn(sn) : tag && act.selectEq(tag)), 120);
    },
    investigate: (tag: string) => router.push(href(`/ai-investigator?tag=${encodeURIComponent(tag)}`)),
    alertRef: (ref?: { ev?: string; eq?: string; sn?: string }) => {
      if (!ref) return;
      if (ref.ev) { router.push(href(`/events/${ref.ev}`)); return; }
      router.push(href("/live-monitoring"));
      setTimeout(() => (ref.sn ? act.selectSn(ref.sn) : ref.eq && act.selectEq(ref.eq)), 120);
    },
  };
}
