"use client";

import { useEffect, useState } from "react";

export interface Profile {
  name: string;
  company: string;
  email: string;
  role: "admin" | "member" | "";
  loaded: boolean;
}

const EMPTY: Profile = { name: "", company: "", email: "", role: "", loaded: false };
const EVENT = "profile-changed";

/** Notify all useProfile() consumers to re-fetch (after saving settings). */
export function profileChanged() {
  window.dispatchEvent(new Event(EVENT));
}

/**
 * The signed-in user's profile — server-backed (Change Order 03): display
 * name and role from the profiles table, company from the companies table.
 */
export function useProfile(): Profile {
  const [profile, setProfile] = useState<Profile>(EMPTY);
  useEffect(() => {
    let cancelled = false;
    const sync = () => {
      fetch("/api/profile")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (cancelled || !d) return;
          setProfile({
            name: d.display_name ?? "",
            company: d.company ?? "",
            email: d.email ?? "",
            role: d.role ?? "",
            loaded: true,
          });
        })
        .catch(() => {});
    };
    sync();
    window.addEventListener(EVENT, sync);
    return () => {
      cancelled = true;
      window.removeEventListener(EVENT, sync);
    };
  }, []);
  return profile;
}
