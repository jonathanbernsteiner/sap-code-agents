"use client";

import { useEffect, useState } from "react";
import Card from "../../../components/ui/Card";
import { profileChanged, useProfile } from "../../../components/useProfile";
import { supabaseBrowser } from "../../../lib/auth/client";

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

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 13,
  color: "#6E6660",
  marginBottom: 6,
};

const buttonStyle: React.CSSProperties = {
  fontSize: 14,
  fontWeight: 600,
  padding: "9px 20px",
  borderRadius: 8,
  border: "none",
  cursor: "pointer",
  backgroundColor: "#F04E0D",
  color: "#FFFFFF",
  fontFamily: "inherit",
};

/** Profile settings (Change Order 03): server-backed, per-account. */
export default function SettingsPage() {
  const profile = useProfile();
  const [name, setName] = useState("");
  const [saved, setSaved] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwMessage, setPwMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  useEffect(() => {
    if (profile.loaded) setName(profile.name);
  }, [profile.loaded, profile.name]);

  async function saveName() {
    const res = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ display_name: name }),
    });
    if (res.ok) {
      profileChanged();
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMessage(null);
    if (newPassword.length < 8) {
      setPwMessage({ ok: false, text: "New password must be at least 8 characters." });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwMessage({ ok: false, text: "New passwords do not match." });
      return;
    }
    setPwBusy(true);
    const supabase = supabaseBrowser();
    // Verify the current password first (updateUser alone doesn't ask for it).
    const { error: reauthError } = await supabase.auth.signInWithPassword({
      email: profile.email,
      password: currentPassword,
    });
    if (reauthError) {
      setPwMessage({ ok: false, text: "Current password is incorrect." });
      setPwBusy(false);
      return;
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      setPwMessage({ ok: false, text: error.message });
    } else {
      setPwMessage({ ok: true, text: "Password changed." });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    }
    setPwBusy(false);
  }

  return (
    <div style={{ padding: 24, maxWidth: 560, display: "flex", flexDirection: "column", gap: 16 }}>
      <Card>
        <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Profile</h2>
        <p style={{ fontSize: 13, color: "#6E6660", marginBottom: 18 }}>
          Your name is shown to colleagues (e.g. on shared company chats).
        </p>
        <label style={labelStyle}>Display name</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Joni Bernsteiner"
          style={{ ...inputStyle, marginBottom: 14 }}
        />
        <label style={labelStyle}>Email</label>
        <input value={profile.email} disabled style={{ ...inputStyle, marginBottom: 14, color: "#6E6660" }} />
        <label style={labelStyle}>Company</label>
        <input
          value={profile.company}
          disabled
          style={{ ...inputStyle, marginBottom: 18, color: "#6E6660" }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button onClick={saveName} style={buttonStyle}>
            Save
          </button>
          {saved && <span style={{ fontSize: 13, color: "#CC420B" }}>Saved.</span>}
        </div>
      </Card>

      <Card>
        <form onSubmit={changePassword}>
          <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 18 }}>Change password</h2>
          {pwMessage && (
            <div
              role="alert"
              style={{
                fontSize: 13,
                color: pwMessage.ok ? "#1B1817" : "#CC420B",
                backgroundColor: pwMessage.ok ? "#F3EFEA" : "#FCEDE4",
                borderRadius: 8,
                padding: "8px 12px",
                marginBottom: 14,
              }}
            >
              {pwMessage.text}
            </div>
          )}
          <label style={labelStyle}>Current password</label>
          <input
            type="password"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            style={{ ...inputStyle, marginBottom: 14 }}
          />
          <label style={labelStyle}>New password</label>
          <input
            type="password"
            required
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            style={{ ...inputStyle, marginBottom: 14 }}
          />
          <label style={labelStyle}>Repeat new password</label>
          <input
            type="password"
            required
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            style={{ ...inputStyle, marginBottom: 18 }}
          />
          <button type="submit" disabled={pwBusy} style={{ ...buttonStyle, opacity: pwBusy ? 0.6 : 1 }}>
            {pwBusy ? "Changing…" : "Change password"}
          </button>
        </form>
      </Card>
    </div>
  );
}
