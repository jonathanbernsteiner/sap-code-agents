"use client";

import { useEffect, useState } from "react";

export interface Profile {
  name: string;
  company: string;
}

const EVENT = "profile-changed";

export function loadProfile(): Profile {
  if (typeof window === "undefined") return { name: "", company: "" };
  return {
    name: localStorage.getItem("profile_name") ?? "",
    company: localStorage.getItem("profile_company") ?? "",
  };
}

export function saveProfile(p: Profile) {
  localStorage.setItem("profile_name", p.name.trim());
  localStorage.setItem("profile_company", p.company.trim());
  window.dispatchEvent(new Event(EVENT));
}

/** Profile (display name + company) stored locally in this browser. */
export function useProfile(): Profile {
  const [profile, setProfile] = useState<Profile>({ name: "", company: "" });
  useEffect(() => {
    const sync = () => setProfile(loadProfile());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return profile;
}
