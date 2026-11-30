"""Release episodes, ESG report, alerts and equipment-level investigation."""

from __future__ import annotations

import datetime as dt

from emissiq.releases import classify_pattern, generate_history


def test_history_is_deterministic_and_never_in_the_future():
    a = generate_history()
    b = generate_history()
    assert [(x["tag"], x["start"]) for x in a] == [(x["tag"], x["start"]) for x in b]
    now = dt.datetime.now(dt.timezone.utc)
    assert a and all(x["end"] <= now and x["end"] >= x["start"] for x in a)
    assert {x["tag"] for x in a} >= {"T-02", "PIG-01", "C-02"}


def test_t02_is_classified_intermittent(client):
    r = client.get("/api/releases?days=30").json()
    by = {s["tag"]: s for s in r["sources"]}
    assert by["T-02"]["pattern"] == "Intermittent"
    assert by["T-02"]["releases"] >= 3 * 25  # 3-5 a day for 30 days
    assert by["V-14"]["pattern"] in ("Episodic", "None")


def test_classify_pattern_edges():
    assert classify_pattern([], 30) == "None"


def test_release_analytics_totals_are_consistent(client):
    a = client.get("/api/releases/analytics?days=30").json()
    assert a["episodes"] > 0
    assert abs(sum(p["mass_kg"] for p in a["pareto"]) - a["total_mass_kg"]) < 1.0
    assert abs(sum(a["pattern_mix_kg"].values()) - a["total_mass_kg"]) < 1.0
    assert len(a["hour_of_day_kg"]) == 24
    assert a["pareto"][-1]["cum_pct"] == 100.0


def test_open_t02_event_exists_and_survives_reset(client):
    def open_t02():
        return [e for e in client.get("/api/events?limit=100").json() if e["equipment_tag"] == "T-02" and e["status"] != "Closed"]

    assert len(open_t02()) == 1
    client.post("/api/demo/reset")
    assert len(open_t02()) == 1


def test_ogi_verified_repair_closes_event_without_sensor_series(client):
    ev = next(e for e in client.get("/api/events?limit=100").json() if e["equipment_tag"] == "T-02" and e["status"] != "Closed")
    wo = next(w for w in client.get("/api/workorders").json() if w["event_id"] == ev["id"])
    out = client.post(f"/api/workorders/{wo['id']}/complete-repair").json()
    assert out["work_order"]["status"] == "Closed"
    assert out["verification_result"]["outcome"] == "REPAIR VERIFIED"
    assert client.get(f"/api/events/{ev['id']}").json()["status"] == "Closed"
    client.post("/api/demo/reset")  # restore the standing scenario for later tests


def test_esg_report_shape_and_math(client):
    r = client.get("/api/esg/report?period=ytd").json()
    assert r["repairs_verified"] == len(r["repairs"])
    assert abs(r["baseline_kg"] - (r["methane_released_kg"] + r["methane_avoided_kg"])) < 1.0
    assert 0 <= r["reduction_pct"] <= 100
    assert len(r["monthly"]) == 6
    assert all(c["priority"] in (1, 2, 3) for c in r["checks"])
    assert [c["priority"] for c in r["checks"]] == sorted(c["priority"] for c in r["checks"])


def test_economics_comes_from_settings(client):
    e = client.get("/api/economics").json()
    assert e["omr_per_kg_ch4"] == round(1.5 * 0.05226, 5)
    assert e["gwp100"] == 29.8


def test_alerts_feed_is_newest_first(client):
    rows = client.get("/api/alerts?limit=20").json()
    assert rows and [r["t"] for r in rows] == sorted((r["t"] for r in rows), reverse=True)


def test_equipment_investigation_uses_stored_facts(client):
    j = client.post("/api/investigate/equipment/C-03").json()
    assert j["provider"] == "scripted"
    assert {s["tool"] for s in j["trace"]} >= {"get_equipment", "get_release_history", "get_wind", "get_sensors"}
    rep = j["report"]
    assert rep["headline"] and rep["hypotheses"] and rep["work_order"]["task"]
    assert any("overdue" in e["finding"].lower() for e in rep["evidence"]), "C-03 has an overdue dry gas seal inspection"
    assert client.post("/api/investigate/equipment/NOPE-1").status_code == 404
