"use client";

import { useEffect, useState } from "react";
import Card from "../../components/ui/Card";
import { loadProfile, saveProfile } from "../../components/useProfile";

export default function SettingsPage() {
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const p = loadProfile();
    setName(p.name);
    setCompany(p.company);
  }, []);

  function save() {
    saveProfile({ name, company });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  const inputStyle: React.CSSProperties = {
    width: "100%",
    fontSize: 14,
    padding: "9px 12px",
    borderRadius: 8,
    border: "1px solid #E8E2DB",
    backgroundColor: "#FAF8F5",
    color: "#1B1817",
    outline: "none",
    fontFamily: "inherit",
  };

  return (
    <div style={{ padding: 24, maxWidth: 560 }}>
      <Card>
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Profile</h2>
        <p style={{ fontSize: 13, color: "#6E6660", marginBottom: 18 }}>
          Shown in the top bar and used to personalize this browser&apos;s session. Stored locally —
          nothing is sent to a server.
        </p>
        <label style={{ display: "block", fontSize: 13, color: "#6E6660", marginBottom: 6 }}>
          Your name
        </label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Joni Bernsteiner"
          style={{ ...inputStyle, marginBottom: 14 }}
        />
        <label style={{ display: "block", fontSize: 13, color: "#6E6660", marginBottom: 6 }}>
          Company
        </label>
        <input
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          placeholder="e.g. Example Manufacturing GmbH"
          style={{ ...inputStyle, marginBottom: 18 }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            onClick={save}
            style={{
              fontSize: 14,
              fontWeight: 600,
              padding: "9px 20px",
              borderRadius: 8,
              border: "none",
              cursor: "pointer",
              backgroundColor: "#F04E0D",
              color: "#FFFFFF",
              fontFamily: "inherit",
            }}
          >
            Save
          </button>
          {saved && <span style={{ fontSize: 13, color: "#CC420B" }}>Saved.</span>}
        </div>
      </Card>
    </div>
  );
}
