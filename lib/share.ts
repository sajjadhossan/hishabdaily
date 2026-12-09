export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

/**
 * টেক্সট শেয়ার করে। Android WebView-এ Web Share API না থাকলে
 * ক্লিপবোর্ডে কপি করে — কোনো নতুন প্লাগইন বা অনুমতি লাগে না।
 */
export async function shareText(text: string, title: string): Promise<ShareResult> {
  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title, text });
      return "shared";
    } catch (error) {
      if ((error as Error)?.name === "AbortError") return "cancelled";
      // শেয়ার ব্যর্থ হলে কপি পথে যাই
    }
  }

  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return "copied";
    }
  } catch {
    /* নিচের fallback চেষ্টা করি */
  }

  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok ? "copied" : "failed";
  } catch {
    return "failed";
  }
}
