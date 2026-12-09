"use client";

import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { Button, Modal } from "./ui";
import { APP_VERSION, VERSION_LABEL } from "@/lib/version";

/* ভার্সন-ভিত্তিক “নতুন কী এলো” — ডিভাইসেই মনে রাখা হয়, কোনো সার্ভার লাগে না। */
const SEEN_KEY = "hishab.whatsnew.version";

const HIGHLIGHTS = [
  {
    emoji: "📊",
    title: "মাসের ইনসাইট",
    body: "গত মাসের তুলনা, দৈনিক গড়, মাস-শেষের অনুমান আর কোন খাতে বাড়ল/কমল — ড্যাশবোর্ডেই।",
  },
  {
    emoji: "🔔",
    title: "বাজেট সতর্কতা",
    body: "মাসিক বাজেটের ৮০% হলে হলুদ, ১০০% হলে লাল সতর্কতা; বাকি দিনে প্রতিদিন কত খরচ করা যায় তাও দেখায়।",
  },
  {
    emoji: "🔁",
    title: "পুনরাবৃত্তি ও আজ যোগ করুন",
    body: "প্রতিদিন/সাপ্তাহিক/মাসিক টেমপ্লেট বানান। ড্যাশবোর্ডের “আজ যোগ করুন” থেকে এক ট্যাপে লেনদেন হবে।",
  },
  {
    emoji: "📤",
    title: "মাসিক সারাংশ শেয়ার",
    body: "রিপোর্ট থেকে এক ট্যাপে মাসের হিসাব টেক্সট হিসেবে শেয়ার বা কপি করুন।",
  },
  {
    emoji: "🛡️",
    title: "আপনার ডেটা আগের মতোই",
    body: "CSV ও JSON ব্যাকআপে নতুন তথ্য যোগ হয়েছে, পুরোনো ব্যাকআপও আগের মতোই ফিরে আসবে।",
  },
];

export function WhatsNew() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem(SEEN_KEY) !== APP_VERSION) setOpen(true);
    } catch {
      /* localStorage বন্ধ থাকলেও অ্যাপ চলবে */
    }
  }, []);

  function close() {
    try {
      localStorage.setItem(SEEN_KEY, APP_VERSION);
    } catch {
      /* ignore */
    }
    setOpen(false);
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="নতুন কী এলো"
      subtitle={`হিসাব · ${VERSION_LABEL}`}
      footer={
        <Button block size="lg" onClick={close}>
          বুঝেছি, ব্যবহার শুরু করি
        </Button>
      }
    >
      <div className="space-y-3">
        {HIGHLIGHTS.map((item) => (
          <div key={item.title} className="flex items-start gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-soft text-[17px]">
              {item.emoji}
            </span>
            <div className="min-w-0">
              <p className="text-[12.5px] font-bold text-ink">{item.title}</p>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-muted">{item.body}</p>
            </div>
          </div>
        ))}
        <p className="flex items-center gap-1.5 rounded-xl bg-surface-2 px-3 py-2 text-[10.5px] font-medium text-muted">
          <Sparkles className="size-3.5 shrink-0 text-brand" />
          এই নোটটি প্রতি নতুন ভার্সনে একবার দেখাবে।
        </p>
      </div>
    </Modal>
  );
}
