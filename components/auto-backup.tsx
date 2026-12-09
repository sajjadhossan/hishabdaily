"use client";

import { useCallback, useEffect, useRef } from "react";
import { useAuth } from "@/lib/auth";
import { useData } from "@/lib/data";
import { pruneBackups, uploadBackup } from "@/lib/drive";
import { getDriveAccessToken } from "@/lib/google";
import { backupFileName, buildBackup } from "@/lib/backup";
import { useToast } from "./ui";

const INTERVAL = 10 * 60 * 1000; // প্রতি ১০ মিনিটে
const KEEP = 5; // Drive-এ শেষ ৫টি ব্যাকআপ রাখি

/**
 * অটো ব্যাকআপ:
 * - অ্যাপ খোলা/লগইন রেডি হলেই একবার (Drive অনুমতি থাকলে)
 * - প্রতি ১০ মিনিটে, ট্যাব ফোকাসে ফিরলে, অনলাইনে ফিরলে
 * - ডেটা বদলালে ১৫ সেকেন্ড পরে (debounce) — যাতে অনলাইনে আসার পর সিঙ্ক মিস না হয়
 * Drive অনুমতি না থাকলে একবার ইন্টারঅ্যাকটিভ অনুমতি চাই; ব্যর্থ হলে সেটিংস থেকে সংযোগ করতে বলে।
 */
export function AutoBackup() {
  const { user } = useAuth();
  const {
    ready,
    settings,
    transactions,
    templates,
    contacts,
    debts,
    folders,
    trash,
    updateSettings,
  } = useData();
  const toast = useToast();
  const running = useRef(false);
  const warned = useRef(false);
  const prompted = useRef(false);
  const dirty = useRef(false);

  const run = useCallback(async () => {
    if (!ready || !user || user.demo || !settings.autoBackup || !user.google) return;
    if (running.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    running.current = true;
    try {
      let token = await getDriveAccessToken();
      if (!token && !prompted.current) {
        prompted.current = true;
        try {
          token = await getDriveAccessToken({ interactive: true });
        } catch (err) {
          console.warn("drive interactive auth failed", err);
        }
      }
      if (!token) {
        if (!warned.current) {
          warned.current = true;
          toast("Google Drive সংযুক্ত নয় — সেটিংস থেকে একবার ‘Drive সংযোগ পরীক্ষা’ করুন", "error");
        }
        return;
      }

      const payload = buildBackup(
        { transactions, templates, contacts, debts, folders, trash, settings },
        { name: user.name, email: user.email },
      );
      await uploadBackup(
        token,
        backupFileName(user.name),
        JSON.stringify(payload, null, 2),
      );
      await pruneBackups(token, KEEP);
      await updateSettings({ lastBackupAt: Date.now() });
      warned.current = false;
      dirty.current = false;
    } catch (err) {
      console.warn("auto backup skipped", err);
    } finally {
      running.current = false;
    }
  }, [
    ready,
    user,
    settings,
    transactions,
    templates,
    contacts,
    debts,
    folders,
    trash,
    updateSettings,
    toast,
  ]);

  const runRef = useRef(run);
  runRef.current = run;

  // ডেটা বদলালে dirty মার্ক করি — অনলাইনে ফিরলে/ডিবাউন্সে ব্যাকআপ হবে
  // biome-ignore lint/correctness/useExhaustiveDependencies: ডেটা বদলালে dirty মার্ক করা ইচ্ছাকৃত, তাই সব ডেটা deps-এ আছে
  useEffect(() => {
    if (!ready || !user || user.demo || !settings.autoBackup || !user.google) return;
    dirty.current = true;
  }, [ready, user, settings, transactions, templates, contacts, debts, folders, trash]);

  useEffect(() => {
    if (!ready || !user || user.demo || !settings.autoBackup || !user.google) return;

    void runRef.current();

    const timer = window.setInterval(() => void runRef.current(), INTERVAL);
    const debounce = window.setInterval(() => {
      if (dirty.current && navigator.onLine) void runRef.current();
    }, 15000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void runRef.current();
    };
    const onOnline = () => {
      void runRef.current();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);

    return () => {
      window.clearInterval(timer);
      window.clearInterval(debounce);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [ready, user, settings.autoBackup, user?.google]);

  return null;
}
