import { toast } from "sonner";

export interface WhatsAppCustomer {
  name: string;
  phone?: string;
  balance?: number;
}

export function formatWhatsAppPhone(phone: string): string {
  const cleanPhone = (phone || "").replace(/\D/g, "");
  if (!cleanPhone) return "";
  if (cleanPhone.startsWith("0")) return `92${cleanPhone.slice(1)}`;
  if (cleanPhone.startsWith("92")) return cleanPhone;
  if (cleanPhone.length === 10) return `92${cleanPhone}`;
  return cleanPhone;
}

export function sendWhatsAppReminder(
  customer: WhatsAppCustomer,
  options?: {
    locale?: string;
    currencySymbol?: string;
    customMessage?: string;
    onError?: (msg: string) => void;
  }
): boolean {
  const cleanPhone = (customer.phone || "").replace(/\D/g, "");
  const locale = options?.locale || "en";

  if (!cleanPhone || cleanPhone.length < 5) {
    const baseMsg = "No WhatsApp number available for this customer.";
    const instructMsg =
      locale === "ur"
        ? "\n\nبراہ کرم اس گاہک کا فون نمبر درج کریں۔ آپ Customers سیکشن میں جا کر تبدیل کریں (Edit) بٹن پر کلک کر کے نمبر شامل کر سکتے ہیں۔"
        : locale === "ru"
        ? "\n\nIs customer ka phone number add karain. Aap Customers section mein Edit button par click kar ke number add kar sakte hain."
        : "\n\nPlease add a phone number for this customer. You can navigate to the Customers section and edit the customer to add their number.";

    const fullError = baseMsg + instructMsg;
    if (options?.onError) {
      options.onError(fullError);
    } else {
      toast.error(fullError, { duration: 5000 });
    }
    return false;
  }

  const whatsappPhone = formatWhatsAppPhone(cleanPhone);
  const currency = options?.currencySymbol || "Rs.";
  const roundedBalance = Math.round(customer.balance || 0);

  let message = options?.customMessage || "";
  if (!message) {
    if (locale === "ur") {
      message = `السلام علیکم ${customer.name}،\n\nبراہ کرم اپنا بقایا بیلنس ${currency} ${roundedBalance} بھیج دیں۔\n\nشکریہ!`;
    } else if (locale === "ru") {
      message = `Assalam o Alaikum ${customer.name},\n\nFriendly reminder: Please clear your outstanding balance of ${currency} ${roundedBalance}.\n\nShukriya!`;
    } else {
      message = `Dear ${customer.name},\n\nThis is a friendly reminder to please clear your outstanding balance of ${customer.balance !== undefined ? currency + " " + roundedBalance : ""}.\n\nThank you!`;
    }
  }

  openWhatsAppChat(whatsappPhone, message);
  return true;
}

const WHATSAPP_WINDOW_NAME = "dukaanKhataWhatsApp";
const WHATSAPP_OPENED_KEY = "dukaanKhataWhatsAppOpened";
let whatsappWindow: Window | null = null;
let lastWhatsAppOpenReused = false;

function isMacDesktop() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const platform = navigator.platform || "";
  const isMac = /Mac|Macintosh|Mac OS X/i.test(`${platform} ${ua}`);
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  return isMac && !isIos;
}

function isMobileWhatsAppClient() {
  if (typeof navigator === "undefined") return false;
  if (isMacDesktop()) return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

function getWhatsAppChatUrl(phone: string, message: string) {
  const whatsappPhone = formatWhatsAppPhone(phone);
  if (!whatsappPhone) return "";

  const encodedMessage = encodeURIComponent(message);
  return isMobileWhatsAppClient()
    ? `https://wa.me/${whatsappPhone}?text=${encodedMessage}`
    : `https://web.whatsapp.com/send?phone=${whatsappPhone}&text=${encodedMessage}`;
}

function markWhatsAppTabOpened() {
  try {
    sessionStorage.setItem(WHATSAPP_OPENED_KEY, "1");
    localStorage.setItem(WHATSAPP_OPENED_KEY, "1");
  } catch {
    // Ignore storage failures in private browsing modes.
  }
}

function hasOpenedWhatsAppTab() {
  try {
    return (
      sessionStorage.getItem(WHATSAPP_OPENED_KEY) === "1" ||
      localStorage.getItem(WHATSAPP_OPENED_KEY) === "1"
    );
  } catch {
    return false;
  }
}

export function didReuseWhatsAppTab() {
  return lastWhatsAppOpenReused;
}

export function reserveWhatsAppWindow(): Window | null {
  if (typeof window === "undefined") return null;

  if (hasOpenedWhatsAppTab()) {
    lastWhatsAppOpenReused = true;
    return whatsappWindow;
  }

  if (whatsappWindow && !whatsappWindow.closed) {
    return whatsappWindow;
  }

  whatsappWindow = window.open("", WHATSAPP_WINDOW_NAME);
  return whatsappWindow;
}

export function openWhatsAppChat(
  phone: string,
  message: string,
  existingWindow?: Window | null,
  options?: { force?: boolean },
): boolean {
  if (typeof window === "undefined") return false;

  const whatsappUrl = getWhatsAppChatUrl(phone, message);
  if (!whatsappUrl) return false;

  lastWhatsAppOpenReused = false;

  const reusableWindow =
    (existingWindow && !existingWindow.closed && existingWindow) ||
    (whatsappWindow && !whatsappWindow.closed && whatsappWindow) ||
    null;

  if (reusableWindow) {
    try {
      reusableWindow.focus();
    } catch {
      // Focusing can fail after WhatsApp Web becomes cross-origin.
    }
    try {
      reusableWindow.location.href = whatsappUrl;
      whatsappWindow = reusableWindow;
      markWhatsAppTabOpened();
      return true;
    } catch {
      // WhatsApp Web isolates the tab, so keep going with the reuse rules below.
    }
  }

  if (!options?.force && hasOpenedWhatsAppTab()) {
    lastWhatsAppOpenReused = true;
    try {
      void navigator.clipboard?.writeText(message);
    } catch {
      // Clipboard access can fail without a focused document.
    }
    return true;
  }

  const openedWindow = window.open(
    whatsappUrl,
    isMacDesktop() ? "_blank" : WHATSAPP_WINDOW_NAME,
  );
  if (openedWindow) {
    whatsappWindow = openedWindow;
    markWhatsAppTabOpened();
    return true;
  }

  const link = document.createElement("a");
  link.href = whatsappUrl;
  link.target = isMacDesktop() ? "_blank" : WHATSAPP_WINDOW_NAME;
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  link.remove();
  markWhatsAppTabOpened();
  return true;
}

