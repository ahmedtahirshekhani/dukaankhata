"use client";

import React, { useState, useRef, useEffect } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ChevronDown, Loader2, Printer, Receipt, Download } from "lucide-react";
import {
  InvoicePreview,
  isThermalPrintFormat,
  type InvoiceCharge,
  type InvoiceProduct,
  type PrintFormat,
} from "@/components/invoice/invoice-preview";
import { PaymentDialog } from "@/components/invoice/payment-dialog";
import { Switch } from "../ui/switch";
import { toast } from "sonner";
import { db } from "@/lib/db/offline-db";
import { getTodayHTMLDate, toHTMLDateString } from "@/lib/date-utils";
import { getPaymentSplits } from "@/lib/payment-methods/payment-splits";
import { capitalizeShopName } from "@/lib/utils";
import {
  EMPTY_SOCIAL_PROFILES,
  parseSocialProfiles,
  socialProfilesStorageKey,
  type SocialProfiles,
} from "@/lib/invoice/social-profiles";
import { useOfflinePaymentMethods } from "@/lib/hooks/useOfflineData";
import { calculateLineTotal } from "@/lib/invoice/calculations";
import {
  buildInvoiceWhatsAppMessage,
  formatWhatsAppMoney,
} from "@/lib/invoice/whatsapp-message";
import {
  downloadPdf,
  shareInvoicePdfFile,
} from "@/lib/invoice/send-whatsapp-invoice";
import { didReuseWhatsAppTab, openWhatsAppChat, reserveWhatsAppWindow } from "@/lib/whatsapp";
import { getUomShortcut } from "@/lib/uom";

export const normalizeWhatsAppNumber = (phone?: string) => {
  if (!phone) return "";
  let digits = phone.replace(/\D/g, "");
  if (!digits) return "";

  if (digits.startsWith("0") && digits.length === 11) {
    digits = `92${digits.slice(1)}`;
  } else if (digits.length === 10 && digits.startsWith("3")) {
    digits = `92${digits}`;
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }
  return digits;
};

const PRINT_FORMAT_STORAGE_KEY = "dk_invoice_print_format";

function normalizePrintFormat(value: string | null): PrintFormat {
  if (value === "thermal" || value === "thermal80") return "thermal80";
  if (value === "thermal58" || value === "a4" || value === "letter") return value;
  return "thermal80";
}

function getSavedPrintFormat(): PrintFormat {
  if (typeof window === "undefined") return "thermal80";
  return normalizePrintFormat(localStorage.getItem(PRINT_FORMAT_STORAGE_KEY));
}

function getThermalWidthMm(format: PrintFormat): 58 | 80 {
  return format === "thermal58" ? 58 : 80;
}

function getThermalPreviewPx(format: PrintFormat): number {
  return format === "thermal58" ? 220 : 320;
}

function getInvoicePdfOptions(format: PrintFormat, filename: string) {
  switch (format) {
    case "thermal":
    case "thermal58":
    case "thermal80":
      return getThermalPdfOptions(
        format === "thermal" ? "thermal80" : format,
        filename,
      );
    case "letter":
      return {
        margin: 10,
        filename,
        image: { type: "jpeg" as const, quality: 0.98 },
        html2canvas: { scale: 2 },
        jsPDF: { unit: "mm" as const, format: "letter" as const, orientation: "portrait" as const },
      };
    case "a4":
    default:
      return {
        margin: 10,
        filename,
        image: { type: "jpeg" as const, quality: 0.98 },
        html2canvas: { scale: 2 },
        jsPDF: { unit: "mm" as const, format: "a4" as const, orientation: "portrait" as const },
      };
  }
}

function getThermalPdfOptions(format: PrintFormat, filename: string) {
  const widthMm = getThermalWidthMm(format);
  const windowWidth = format === "thermal58" ? 220 : 320;
  return {
    margin: format === "thermal58" ? 2 : 4,
    filename,
    image: { type: "jpeg" as const, quality: 0.95 },
    html2canvas: { scale: 2, windowWidth },
    jsPDF: { unit: "mm" as const, format: [widthMm, 297], orientation: "portrait" as const },
  };
}

function getPrintPageSetup(format: PrintFormat): {
  size: string;
  width: string;
  padding: string;
} {
  switch (format) {
    case "thermal58":
    case "thermal":
      return { size: "58mm 297mm", width: "58mm", padding: "1mm 1.5mm" };
    case "thermal80":
      return { size: "80mm 297mm", width: "80mm", padding: "2mm 3mm" };
    case "letter":
      return { size: "letter portrait", width: "215.9mm", padding: "10mm" };
    case "a4":
    default:
      return { size: "A4 portrait", width: "210mm", padding: "10mm" };
  }
}

function buildPrintHtml(title: string, invoiceHtml: string, format: PrintFormat) {
  const setup = getPrintPageSetup(format);
  const thermal = isThermalPrintFormat(format);
  const logoH = format === "thermal58" ? "36px" : thermal ? "50px" : "64px";
  const logoW = format === "thermal58" ? "90px" : thermal ? "120px" : "192px";

  return `<!DOCTYPE html>
          <html>
            <head>
              <title>${title}</title>
              <style>
                @page {
                  size: ${setup.size};
                  margin: 0 !important;
                }
                @media print {
                  @page {
                    size: ${setup.size};
                    margin: 0 !important;
                  }
                }
                * {
                  box-sizing: border-box !important;
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                  ${thermal ? "color: #000000 !important; border-color: #000000 !important;" : ""}
                }
                html, body {
                  margin: 0 !important;
                  padding: 0 !important;
                  background: #ffffff !important;
                  width: ${setup.width} !important;
                  max-width: ${setup.width} !important;
                }
                body {
                  padding: ${setup.padding} !important;
                  font-family: Arial, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif !important;
                }
                .invoice-preview-container {
                  border: none !important;
                  box-shadow: none !important;
                  width: 100% !important;
                  max-width: 100% !important;
                  margin: 0 auto !important;
                  padding: 0 !important;
                  background: #ffffff !important;
                }
                .invoice-preview-inner {
                  padding: 0 !important;
                  ${thermal ? "min-height: auto !important;" : ""}
                }
                table {
                  width: 100% !important;
                  border-collapse: collapse !important;
                }
                img.invoice-company-logo {
                  max-height: ${logoH} !important;
                  max-width: ${logoW} !important;
                  height: auto !important;
                  width: auto !important;
                  object-fit: contain !important;
                  display: block !important;
                  margin: 0 auto 8px !important;
                }
                img.invoice-sig-img {
                  max-height: ${logoH} !important;
                  max-width: ${logoW} !important;
                  height: auto !important;
                  width: auto !important;
                  object-fit: contain !important;
                  display: block !important;
                }
                img {
                  max-width: 100% !important;
                  height: auto !important;
                }
              </style>
            </head>
            <body>
              ${invoiceHtml}
            </body>
          </html>`;
}

function printHtmlDocument(html: string, width: string) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("title", "Print");
  iframe.style.position = "fixed";
  iframe.style.left = "0";
  iframe.style.top = "0";
  iframe.style.width = width;
  iframe.style.height = "100vh";
  iframe.style.border = "none";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";
  iframe.style.zIndex = "-1";
  document.body.appendChild(iframe);

  const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!iframeDoc) {
    document.body.removeChild(iframe);
    return;
  }

  iframeDoc.open();
  iframeDoc.write(html);
  iframeDoc.close();

  const cleanup = () => {
    if (document.body.contains(iframe)) {
      document.body.removeChild(iframe);
    }
  };

  const triggerPrint = () => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    iframe.contentWindow?.addEventListener("afterprint", cleanup, { once: true });
    window.setTimeout(cleanup, 60000);
  };

  window.setTimeout(triggerPrint, 400);
}

type BrandingPayload = {
  companyLogo: string | null;
  signatureImage: string | null;
  companyAddress: string;
  companyName: string;
  companyPhone: string;
  companyEmail: string;
  socialProfiles: SocialProfiles;
};

let brandingCache: BrandingPayload | null = null;
let brandingInFlight: Promise<BrandingPayload> | null = null;

// Helper to clear cache if needed
export const clearBrandingCache = () => {
  brandingCache = null;
  brandingInFlight = null;
};

interface InvoicePreviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoiceNo: string;
  customer: {
    name: string;
    email?: string;
    phone?: string;
    company_name?: string;
    company_address?: string;
    address?: string;
  };
  saleDate: string;
  dueDate: string | null;
  products: InvoiceProduct[];
  subtotal: number;
  charges: InvoiceCharge[];
  overallDiscount?: number;
  shippingCharges?: number;
  total: number;
  onMakePayment?: () => void;
  onWhatsApp?: () => Promise<void> | void;
  isSendingWhatsApp?: boolean;
  disableWhatsApp?: boolean;
  isCreatingOrder?: boolean;
  hidePaymentActions?: boolean;
  initialPayment?: {
    method: string;
    paid_amount: number;
    paid_date: string;
    no_payment_at_all: boolean;
    splits?: { method: string; amount: number }[];
  } | null;
  companyName?: string;
  companyAddress?: string;
  companyPhone?: string;
  companyEmail?: string;
  customerNotes?: string;
}

function PrintFormatPicker({
  printFormat,
  onChange,
  compact = false,
}: {
  printFormat: PrintFormat;
  onChange: (format: PrintFormat) => void;
  compact?: boolean;
}) {
  const t = useTranslations("invoice");
  const radioClass = compact ? "w-3 h-3" : "w-4 h-4";
  const labelClass = compact ? "text-xs flex items-center gap-1.5" : "text-xs sm:text-sm";

  return (
    <div className="flex flex-col gap-1.5 sm:gap-2">
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="radio"
          name="printFormat"
          value="a4"
          checked={printFormat === "a4"}
          onChange={() => onChange("a4")}
          className={radioClass}
        />
        <span className={labelClass}>
          {compact ? t("a4Size") : t("a4SizeStandard")}
        </span>
      </label>
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="radio"
          name="printFormat"
          value="thermal58"
          checked={printFormat === "thermal58"}
          onChange={() => onChange("thermal58")}
          className={radioClass}
        />
        <span className={labelClass}>
          {compact && <Receipt className="w-3.5 h-3.5 text-muted-foreground" />}
          {t("thermalReceipt58mm")}
        </span>
      </label>
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="radio"
          name="printFormat"
          value="thermal80"
          checked={printFormat === "thermal80" || printFormat === "thermal"}
          onChange={() => onChange("thermal80")}
          className={radioClass}
        />
        <span className={labelClass}>
          {compact && <Receipt className="w-3.5 h-3.5 text-muted-foreground" />}
          {t("thermalReceipt80mm")}
        </span>
      </label>
      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="radio"
          name="printFormat"
          value="letter"
          checked={printFormat === "letter"}
          onChange={() => onChange("letter")}
          className={radioClass}
        />
        <span className={labelClass}>
          {compact ? t("letterSize") : t("letterSizeUS") || "Letter Size (US)"}
        </span>
      </label>
      <p className="text-[10px] text-muted-foreground leading-snug pt-1">
        {t("printDialogHint")}
      </p>
    </div>
  );
}

export function InvoicePreviewDialog({
  open,
  onOpenChange,
  invoiceNo,
  customer,
  saleDate,
  dueDate,
  products,
  subtotal,
  charges,
  overallDiscount = 0,
  shippingCharges = 0,
  total,
  onMakePayment,
  onWhatsApp,
  isSendingWhatsApp = false,
  disableWhatsApp = false,
  isCreatingOrder = false,
  hidePaymentActions = false,
  initialPayment = null,
  companyName: initialCompanyName,
  companyAddress: initialCompanyAddress,
  companyPhone: initialCompanyPhone,
  companyEmail: initialCompanyEmail,
  customerNotes = "",
}: InvoicePreviewDialogProps) {
  const t = useTranslations("invoice");
  const tCommon = useTranslations("common");
  const locale = useLocale();
  const paymentMethods = useOfflinePaymentMethods() || [];

  const [noPaymentAtAll, setNoPaymentAtAll] = useState(
    initialPayment?.no_payment_at_all || false,
  );
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState(
    initialPayment?.method || "",
  );
  const [paidAmount, setPaidAmount] = useState<number>(
    initialPayment?.paid_amount || 0,
  );
  const [paidDate, setPaidDate] = useState<string | null>(
    initialPayment?.paid_date
      ? toHTMLDateString(initialPayment.paid_date)
      : null,
  );
  const [paymentSplits, setPaymentSplits] = useState(
    getPaymentSplits({ payment: initialPayment }),
  );
  const invoiceRef = useRef<HTMLDivElement | null>(null);
  const isCreatingRef = useRef(false);
  const [companyLogo, setCompanyLogo] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState<string>(capitalizeShopName(initialCompanyName || ""));
  const [companyAddress, setCompanyAddress] = useState<string>(initialCompanyAddress || "");
  const [companyPhone, setCompanyPhone] = useState<string>(initialCompanyPhone || "");
  const [companyEmail, setCompanyEmail] = useState<string>(initialCompanyEmail || "");
  const [socialProfiles, setSocialProfiles] = useState<SocialProfiles>({
    ...EMPTY_SOCIAL_PROFILES,
  });
  const [signatureImage, setSignatureImage] = useState<string | null>(null);
  const [includeSignature, setIncludeSignature] = useState(true);
  const [requestCustomerSignature, setRequestCustomerSignature] =
    useState(false);
  const [printFormat, setPrintFormatState] = useState<PrintFormat>(getSavedPrintFormat);

  const setPrintFormat = (format: PrintFormat) => {
    setPrintFormatState(format);
    try {
      localStorage.setItem(PRINT_FORMAT_STORAGE_KEY, format);
    } catch {
      // Ignore storage errors (private mode)
    }
  };
  const [isPrinting, setIsPrinting] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [internalSendingWhatsApp, setInternalSendingWhatsApp] = useState(false);
  const [pendingWhatsAppPdf, setPendingWhatsAppPdf] = useState<File | null>(null);
  const isSendingWhatsAppFinal = isSendingWhatsApp || internalSendingWhatsApp;
  const [zoomLevel, setZoomLevel] = useState(0.65);

  useEffect(() => {
    const updateZoom = () => {
      if (typeof window !== "undefined") {
        if (window.innerWidth < 768) {
          // On mobile, zoom out based on screen width (subtract padding)
          const targetW = printFormat === 'letter' ? 816 : 794;
          setZoomLevel((window.innerWidth - 24) / targetW);
        } else {
          setZoomLevel(0.65); // standard desktop zoom
        }
      }
    };
    updateZoom();
    window.addEventListener('resize', updateZoom);
    return () => window.removeEventListener('resize', updateZoom);
  }, [printFormat, open]);

  const getToday = () => getTodayHTMLDate();

  const [todayStr, setTodayStr] = useState(getToday());
  const [paymentSeed, setPaymentSeed] = useState<{
    amount: number;
    method: string;
    date: string;
  }>(() => ({
    amount: initialPayment?.paid_amount || total,
    method: initialPayment?.method || "",
    date: initialPayment?.paid_date
      ? toHTMLDateString(initialPayment.paid_date)
      : getToday(),
  }));

  useEffect(() => {
    setPaidAmount(initialPayment?.paid_amount || 0);
    setPaymentMethod(initialPayment?.method || "");
    setPaidDate(initialPayment?.paid_date
      ? toHTMLDateString(initialPayment.paid_date)
      : null);
    setNoPaymentAtAll(initialPayment?.no_payment_at_all || false);
    setPaymentSplits(getPaymentSplits({ payment: initialPayment }));

    // Also update payment seed
    setPaymentSeed({
      amount: initialPayment?.paid_amount || total,
      method: initialPayment?.method || "",
      date: initialPayment?.paid_date
        ? toHTMLDateString(initialPayment.paid_date)
        : getToday(),
    });
  }, [initialPayment, total]);

  const loadBranding = async (force = false) => {
    if (force) {
      brandingCache = null;
      brandingInFlight = null;
    }
    try {
      const tenantInfo = typeof window !== "undefined" ? localStorage.getItem("tenant_info") : null;
      const wsId = tenantInfo ? JSON.parse(tenantInfo).userId : "";

      // Check localStorage first
      const cachedLogo =
        typeof window !== "undefined" ? localStorage.getItem(`companyLogo_${wsId}`) : null;
      const cachedSignature =
        typeof window !== "undefined"
          ? localStorage.getItem(`invoiceSignature_${wsId}`)
          : null;
      const cachedName =
        typeof window !== "undefined" ? localStorage.getItem(`companyName_${wsId}`) : null;
      const cachedAddress =
        typeof window !== "undefined"
          ? localStorage.getItem(`companyAddress_${wsId}`)
          : null;
      const cachedPhone =
        typeof window !== "undefined"
          ? localStorage.getItem(`companyPhone_${wsId}`)
          : null;
      const cachedEmail =
        typeof window !== "undefined"
          ? localStorage.getItem(`companyEmail_${wsId}`)
          : null;
      const cachedSocialProfiles =
        typeof window !== "undefined"
          ? parseSocialProfiles(localStorage.getItem(socialProfilesStorageKey(wsId)))
          : { ...EMPTY_SOCIAL_PROFILES };

      // Set cached values if available
      if (cachedLogo) setCompanyLogo(cachedLogo);
      if (cachedSignature) setSignatureImage(cachedSignature);
      if (cachedAddress) setCompanyAddress(cachedAddress);
      if (cachedName) setCompanyName(capitalizeShopName(cachedName));
      if (cachedPhone) setCompanyPhone(cachedPhone);
      if (cachedEmail) setCompanyEmail(cachedEmail);
      setSocialProfiles(cachedSocialProfiles);

      let data: BrandingPayload;

      if (brandingCache) {
        data = brandingCache;
      } else {
        if (!brandingInFlight) {
          brandingInFlight = (async () => {
            const locale =
              typeof window !== "undefined"
                ? window.location.pathname.split("/")[1]
                : "";
            const res = await fetch(`/${locale || ""}/api/configuration/assets`);
            const payload = await res.json();
            if (!res.ok) {
              throw new Error("Failed to fetch branding assets");
            }

            return {
              companyLogo: payload.companyLogo || null,
              signatureImage: payload.signatureImage || null,
              companyAddress: payload.companyAddress || "",
              companyName: capitalizeShopName(payload.companyName || ""),
              companyPhone: payload.companyPhone || "",
              companyEmail: payload.companyEmail || "",
              socialProfiles: parseSocialProfiles(payload.socialProfiles),
            };
          })().finally(() => {
            brandingInFlight = null;
          });
        }

        data = await brandingInFlight;
        brandingCache = data;
      }

      const logo = data.companyLogo || null;
      const sig = data.signatureImage || null;
      const addr = data.companyAddress || "";
      const name = capitalizeShopName(data.companyName || "");
      const phone = data.companyPhone || "";
      const email = data.companyEmail || "";
      const nextSocialProfiles = parseSocialProfiles(data.socialProfiles);

      // Update state with API data
      setCompanyLogo(logo);
      setSignatureImage(sig);
      setCompanyAddress(addr || initialCompanyAddress || "");
      setCompanyName(name || capitalizeShopName(initialCompanyName || ""));
      setCompanyPhone(phone || initialCompanyPhone || "");
      setCompanyEmail(email || initialCompanyEmail || "");
      setSocialProfiles(nextSocialProfiles);

      // Update localStorage cache
      if (logo) localStorage.setItem(`companyLogo_${wsId}`, logo);
      else localStorage.removeItem(`companyLogo_${wsId}`);

      if (sig) localStorage.setItem(`invoiceSignature_${wsId}`, sig);
      else localStorage.removeItem(`invoiceSignature_${wsId}`);

      if (addr) localStorage.setItem(`companyAddress_${wsId}`, addr);
      else localStorage.removeItem(`companyAddress_${wsId}`);

      if (name) localStorage.setItem(`companyName_${wsId}`, name);
      else localStorage.removeItem(`companyName_${wsId}`);

      if (phone) localStorage.setItem(`companyPhone_${wsId}`, phone);
      else localStorage.removeItem(`companyPhone_${wsId}`);

      if (email) localStorage.setItem(`companyEmail_${wsId}`, email);
      else localStorage.removeItem(`companyEmail_${wsId}`);

      localStorage.setItem(
        socialProfilesStorageKey(wsId),
        JSON.stringify(nextSocialProfiles),
      );
    } catch (err) {
      console.error("branding fetch failed", err);
    }
  };

  useEffect(() => {
    loadBranding(); // Use localStorage for immediate display, then background fetch

    const handleUpdate = () => {
      loadBranding(true);
    };
    window.addEventListener("companyDetailsUpdated", handleUpdate);
    return () => {
      window.removeEventListener("companyDetailsUpdated", handleUpdate);
    };
  }, []);

  const handleDownloadPdf = async () => {
    if (!invoiceRef.current) return;
    setIsDownloading(true);
    // Wait a tick for the DOM to update so zoom is removed
    await new Promise((resolve) => setTimeout(resolve, 200));
    try {
      const mod = await import("html2pdf.js");
      const html2pdf = mod.default || mod;
      const filename =
        printFormat === "letter"
          ? `${invoiceNo || "preview"}_letter.pdf`
          : isThermalPrintFormat(printFormat)
            ? `${invoiceNo || "preview"}_receipt.pdf`
            : `${invoiceNo || "preview"}_a4.pdf`;

      await html2pdf()
        .set(getInvoicePdfOptions(printFormat, filename) as any)
        .from(invoiceRef.current)
        .save();
    } catch (error) {
      console.error("Download error:", error);
    } finally {
      setIsDownloading(false);
    }
  };

  const [resolvedPhone, setResolvedPhone] = useState<string>(() => {
    return customer?.phone || (customer as any)?.phone_number || (customer as any)?.mobile || (customer as any)?.whatsapp || "";
  });

  useEffect(() => {
    let active = true;
    const directPhone = customer?.phone || (customer as any)?.phone_number || (customer as any)?.mobile || (customer as any)?.whatsapp || "";
    if (directPhone) {
      setResolvedPhone(directPhone);
      return;
    }

    const fetchParty = async () => {
      try {
        const partyId = (customer as any)?.id || (customer as any)?._id || (customer as any)?.customer_id;
        if (partyId) {
          const p = await db.parties.get(partyId.toString());
          if (active && p?.phone) {
            setResolvedPhone(p.phone);
            return;
          }
        }
        if (customer?.name) {
          const parties = await db.parties
            .filter((p) => Boolean(p.name && p.name.toLowerCase() === customer.name.toLowerCase() && p.is_delete !== 1))
            .toArray();
          if (active && parties.length > 0 && parties[0].phone) {
            setResolvedPhone(parties[0].phone);
          }
        }
      } catch (err) {
        console.error("Failed to fetch party phone:", err);
      }
    };

    fetchParty();

    return () => {
      active = false;
    };
  }, [customer, open]);

  useEffect(() => {
    if (!open) {
      setPendingWhatsAppPdf(null);
    }
  }, [open]);

  const targetWhatsAppPhone = normalizeWhatsAppNumber(resolvedPhone);

  const handleDefaultWhatsApp = async () => {
    if (!invoiceRef.current) return;

    // 1. Resolve phone number directly and with DB fallback
    let rawPhone = resolvedPhone || customer?.phone || (customer as any)?.phone_number || (customer as any)?.mobile || (customer as any)?.whatsapp || "";
    let normalized = normalizeWhatsAppNumber(rawPhone);
    const reservedWhatsAppWindow = normalized ? null : reserveWhatsAppWindow();

    if (!normalized) {
      try {
        const partyId = (customer as any)?.id || (customer as any)?._id || (customer as any)?.customer_id;
        if (partyId) {
          const p = await db.parties.get(partyId.toString());
          if (p?.phone) {
            rawPhone = p.phone;
            normalized = normalizeWhatsAppNumber(p.phone);
            setResolvedPhone(p.phone);
          }
        }
        if (!normalized && customer?.name) {
          const parties = await db.parties
            .filter((p) => Boolean(p.name && p.name.toLowerCase() === customer.name.toLowerCase() && p.is_delete !== 1))
            .toArray();
          if (parties.length > 0 && parties[0].phone) {
            rawPhone = parties[0].phone;
            normalized = normalizeWhatsAppNumber(parties[0].phone);
            setResolvedPhone(parties[0].phone);
          }
        }
      } catch (err) {
        console.error("Party phone lookup error:", err);
      }
    }

    if (!normalized) {
      reservedWhatsAppWindow?.close();
      toast.error(
        t("whatsappMissingPartyNotice") ||
          "Is customer ka WhatsApp number add nahi hai. Pehle Party page se WhatsApp number add karein."
      );
      return;
    }

    const currency = t("currencySymbol") || "Rs.";
    const remainingBalance = Math.max(0, (total || 0) - (paidAmount || 0));
    const thanks = t("thanksForYourBusiness") || "Thanks for your business";
    const notes = (customerNotes || "").trim();
    const formattedSaleDate = (() => {
      if (!saleDate) return "";
      const parsed = new Date(saleDate);
      if (Number.isNaN(parsed.getTime())) return saleDate;
      return parsed.toLocaleDateString("en-US", {
        timeZone: "Asia/Karachi",
        year: "numeric",
        month: "long",
        day: "2-digit",
      });
    })();
    const message = buildInvoiceWhatsAppMessage({
      greeting:
        locale === "ur"
          ? `السلام علیکم ${customer?.name || t("customer")}،`
          : locale === "ru"
            ? `Assalam o Alaikum ${customer?.name || t("customer")},`
            : `Hello ${customer?.name || t("customer")},`,
      invoiceTitle: t("invoiceTitle") || "SALE INVOICE",
      invoiceNoLabel: t("invoiceNoLabel") || "Sale Invoice No.",
      invoiceNo: invoiceNo || "",
      dateLabel: t("saleDate") || "Sale Date",
      saleDate: formattedSaleDate,
      customerLabel: t("customer") || "Party",
      customerName: customer?.name || "",
      itemsLabel: t("items") || "Items",
      items: (products || []).map((product) => {
        const qty = product.quantity_str || String(product.quantity || 0);
        const uom = getUomShortcut(product.unit_of_measurement);
        return {
          name: product.name,
          quantity: `${t("qty") || "Qty"}: ${qty}${uom ? ` ${uom}` : ""}`,
          amount: formatWhatsAppMoney(currency, calculateLineTotal(product)),
        };
      }),
      subtotalLabel: t("subTotal") || "Subtotal",
      subtotal: formatWhatsAppMoney(currency, subtotal || 0),
      discountLabel: overallDiscount > 0 ? t("overallDiscount") : undefined,
      discount:
        overallDiscount > 0
          ? formatWhatsAppMoney(currency, overallDiscount)
          : undefined,
      shippingLabel: shippingCharges > 0 ? t("shippingCharges") : undefined,
      shipping:
        shippingCharges > 0
          ? formatWhatsAppMoney(currency, shippingCharges)
          : undefined,
      charges: (charges || [])
        .filter((charge) => charge?.item)
        .map((charge) => ({
          label: charge.item,
          amount: formatWhatsAppMoney(currency, charge.value || 0),
        })),
      totalLabel: t("total") || "Total",
      total: formatWhatsAppMoney(currency, total || 0),
      paidLabel: paidAmount > 0 ? t("paidAmount") || "Paid Amount" : undefined,
      paid: paidAmount > 0 ? formatWhatsAppMoney(currency, paidAmount) : undefined,
      balanceLabel:
        remainingBalance > 0 ? t("remainingBalance") || "Remaining Balance" : undefined,
      balance:
        remainingBalance > 0
          ? formatWhatsAppMoney(currency, remainingBalance)
          : undefined,
      notes: notes && notes !== thanks ? notes : undefined,
      thanks,
      shopName: companyName,
    });

    reservedWhatsAppWindow?.close();

    // Open WhatsApp Web during the click so Mac browsers do not block it after PDF work.
    openWhatsAppChat(normalized, message, null, { force: true });

    setInternalSendingWhatsApp(true);
    await new Promise((resolve) => setTimeout(resolve, 200));
    try {
      const mod = await import("html2pdf.js");
      const html2pdf = (mod as any).default || mod;
      const filename = `${invoiceNo || "invoice"}.pdf`;
      const pdfBlob: Blob = await html2pdf()
        .set(getInvoicePdfOptions(printFormat, filename) as any)
        .from(invoiceRef.current)
        .outputPdf("blob");

      const pdfFile = new File([pdfBlob], filename, { type: "application/pdf" });
      setPendingWhatsAppPdf(pdfFile);
      downloadPdf(pdfBlob, filename);

      try {
        const shared = await shareInvoicePdfFile({
          pdfBlob,
          filename,
          message,
        });
        if (shared) {
          toast.success(
            t("whatsappInvoiceShared") ||
              "Choose WhatsApp to send the invoice PDF.",
          );
          return;
        }
      } catch (shareError: any) {
        if (shareError?.name === "AbortError") return;
      }

      const reusedTab = didReuseWhatsAppTab();
      toast.success(
        t("whatsappPdfAttachNotice") ||
          "WhatsApp Web is open with the invoice message. Attach the downloaded PDF in that chat, then send.",
        {
          duration: 14000,
          action: reusedTab
            ? {
                label: t("sendOnWhatsApp") || "Send on WhatsApp",
                onClick: () => {
                  openWhatsAppChat(normalized, message, null, {
                    force: true,
                  });
                },
              }
            : undefined,
        },
      );
    } catch (err: any) {
      if (err?.name === "AbortError") return;
      console.error("WhatsApp invoice send failed:", err);
      toast.error(
        t("whatsappInvoiceSendFailed") ||
          "Could not send the sale invoice on WhatsApp.",
      );
    } finally {
      setInternalSendingWhatsApp(false);
    }
  };

  const handlePrintInvoice = async () => {
    if (!invoiceRef.current || typeof window === "undefined") return;

    setIsPrinting(true);
    await new Promise((resolve) => setTimeout(resolve, 200));
    try {
      const setup = getPrintPageSetup(printFormat);
      const html = buildPrintHtml(
        invoiceNo || "Sale Invoice",
        invoiceRef.current.outerHTML,
        printFormat,
      );
      printHtmlDocument(html, setup.width);
    } catch (error) {
      console.error("Print error:", error);
    } finally {
      setIsPrinting(false);
    }
  };

  const remainingBalance = Math.max(0, total - paidAmount);

  const isPaymentMade = paidAmount > 0;

  const newPaymentSeed = {
    amount: remainingBalance || total,
    method: paymentMethod,
    date: todayStr || saleDate || "",
  };
  const editPaymentSeed = {
    amount: paidAmount || total,
    method: paymentMethod,
    date: paidDate || todayStr || saleDate || "",
  };

  // Common disabled condition for all action buttons
  const isActionDisabled = !(isPaymentMade || noPaymentAtAll) || isCreatingOrder;

  return (
    <React.Fragment>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className={`max-h-[90vh] overflow-y-auto overflow-x-hidden w-[95vw] sm:w-full ${isThermalPrintFormat(printFormat) ? "max-w-3xl" : "max-w-4xl"
            } p-3 sm:p-6 transition-all duration-300`}
        >
          <DialogHeader>
            <DialogTitle className="text-base sm:text-lg">
              {t("invoicePreview")}
            </DialogTitle>
          </DialogHeader>

          <div className="flex flex-col lg:grid lg:grid-cols-3 gap-4 lg:gap-6">
            <div className="lg:col-span-2 overflow-auto pb-4 custom-scrollbar max-w-full flex justify-center w-full">
              <div
                className="transition-all duration-300 origin-top"
                style={{
                  width: isThermalPrintFormat(printFormat) ? '100%' : (printFormat === 'letter' ? '816px' : '794px'),
                  maxWidth: isThermalPrintFormat(printFormat) ? `${getThermalPreviewPx(printFormat)}px` : 'none',
                  minWidth: isThermalPrintFormat(printFormat) ? '0' : (printFormat === 'letter' ? '816px' : '794px'),
                  zoom: (isPrinting || isDownloading || internalSendingWhatsApp) ? 1 : (isThermalPrintFormat(printFormat) ? 1 : zoomLevel),
                }}
              >
                <InvoicePreview
                  ref={invoiceRef}
                  invoiceNo={invoiceNo}
                  customer={{
                    ...customer,
                    phone: resolvedPhone || customer?.phone,
                  }}
                  saleDate={saleDate}
                  dueDate={dueDate}
                  products={products}
                  subtotal={subtotal}
                  charges={charges}
                  overallDiscount={overallDiscount}
                  shippingCharges={shippingCharges}
                  total={total}
                  noPaymentAtAll={noPaymentAtAll}
                  paidAmount={paidAmount}
                  paidDate={paidDate}
                  paymentSplits={paymentSplits.map((split) => {
                    const methodDoc = paymentMethods.find(
                      (method: any) =>
                        String(method.id || method._id) === String(split.method),
                    );
                    const methodName =
                      methodDoc?.name ||
                      methodDoc?.bank_name ||
                      methodDoc?.bankName ||
                      (split.method?.toLowerCase() === "cash"
                        ? "Cash"
                        : split.method?.toLowerCase() === "cheque"
                          ? "Cheque"
                          : split.method);
                    return { ...split, methodName };
                  })}
                  companyLogo={companyLogo}
                  signatureImage={signatureImage}
                  includeSignature={includeSignature}
                  requestCustomerSignature={requestCustomerSignature}
                  companyName={companyName}
                  companyAddress={companyAddress}
                  companyPhone={companyPhone}
                  companyEmail={companyEmail}
                  socialProfiles={socialProfiles}
                  customerNotes={customerNotes}
                  printFormat={printFormat}
                  isScreen={!(isPrinting || isDownloading || internalSendingWhatsApp)}
                />
              </div>
            </div>

            <div className="space-y-4 lg:space-y-6">
              {pendingWhatsAppPdf && (
                <div
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "copy";
                    event.dataTransfer.items.add(pendingWhatsAppPdf);
                    event.dataTransfer.setData(
                      "text/plain",
                      pendingWhatsAppPdf.name,
                    );
                  }}
                  className="rounded-lg border border-dashed border-emerald-400 bg-emerald-50 p-3 text-left"
                >
                  <p className="text-xs font-semibold text-emerald-900">
                    {t("whatsappPdfAttachTitle") || "Attach invoice PDF"}
                  </p>
                  <p className="mt-1 text-[11px] text-emerald-800">
                    {t("whatsappPdfAttachHelp") ||
                      "Drag this PDF into the WhatsApp chat, or download it and attach it with the paperclip."}
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-emerald-950">
                      {pendingWhatsAppPdf.name}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 shrink-0 text-xs"
                      onClick={() =>
                        downloadPdf(pendingWhatsAppPdf, pendingWhatsAppPdf.name)
                      }
                    >
                      {t("downloadInvoice") || "Download"}
                    </Button>
                  </div>
                </div>
              )}
              {hidePaymentActions ? (
                <div className="flex flex-col gap-3 sm:gap-4">
                  <div className="space-y-2 sm:space-y-3">
                    <Label className="text-xs sm:text-sm font-medium">
                      {t("printFormat")}
                    </Label>
                    <PrintFormatPicker
                      printFormat={printFormat}
                      onChange={setPrintFormat}
                    />
                  </div>

                  {/* Party Signature Toggle */}
                  <div className="flex items-center justify-between p-3 bg-slate-50 rounded-lg border border-slate-200 mt-2">
                    <div className="space-y-0.5">
                      <Label className="text-xs sm:text-sm font-bold text-slate-700">Party Signature</Label>
                      <p className="text-[10px] text-muted-foreground italic">Show &quot;Sign Here&quot; box for customer</p>
                    </div>
                    <Switch
                      checked={requestCustomerSignature}
                      onCheckedChange={setRequestCustomerSignature}
                    />
                  </div>

                  {/* UPDATED: Smaller buttons with consistent sizing */}
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      onClick={handlePrintInvoice}
                      variant="outline"
                      size="sm"
                      className="w-full text-xs sm:text-[11px] h-10 sm:h-8"
                      disabled={isPrinting || isCreatingOrder}
                    >
                      {isPrinting ? (
                        <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                      ) : (
                        <Printer className="h-3 w-3 mr-1.5" />
                      )}
                      {tCommon("print")}
                    </Button>
                    <Button
                      onClick={handleDownloadPdf}
                      variant="default"
                      size="sm"
                      className="w-full text-xs sm:text-[11px] h-10 sm:h-8"
                      disabled={isDownloading || isCreatingOrder}
                    >
                      {isDownloading ? (
                        <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                      ) : (
                        <Download className="h-3 w-3 mr-1.5" />
                      )}
                      {t("downloadInvoice")}
                    </Button>
                  </div>
                  <Button
                    onClick={onWhatsApp || handleDefaultWhatsApp}
                    variant="outline"
                    size="sm"
                    className="w-full text-xs sm:text-[11px] h-10 sm:h-8 mt-2"
                    disabled={isSendingWhatsAppFinal || disableWhatsApp}
                  >
                    {isSendingWhatsAppFinal ? (
                      <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                    ) : (
                      <span className="flex items-center">
                        <svg className="w-3 h-3 mr-1.5" viewBox="0 0 24 24" fill="currentColor">
                          <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                        </svg>
                        {t("sendInvoicePdfOnWhatsApp")}
                      </span>
                    )}
                  </Button>
                  {!onWhatsApp && !targetWhatsAppPhone && (
                    <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1 text-center font-medium leading-tight">
                      ⚠️ {t("whatsappMissingPartyNotice") || "Is customer ka WhatsApp number add nahi hai. Pehle Party page se add karein."}
                    </p>
                  )}
                </div>
              ) : (
                <div className="lg:col-span-1">
                  <div className="space-y-3 sm:space-y-4">
                    <div className="flex items-center justify-between px-1 gap-2 sm:gap-3">
                      <Label className="text-xs sm:text-sm">
                        {t("includeSignatureInInvoice")}
                      </Label>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={includeSignature}
                        onClick={() => setIncludeSignature((v) => !v)}
                        className={`relative inline-flex h-5 w-9 sm:h-6 sm:w-11 items-center rounded-full transition-colors ${includeSignature ? "bg-primary" : "bg-gray-300"}`}
                      >
                        <span
                          className={`inline-block h-4 w-4 sm:h-5 sm:w-5 rounded-full bg-white shadow transform transition-transform ${includeSignature ? "translate-x-4 sm:translate-x-5" : "translate-x-1"}`}
                        />
                      </button>
                    </div>

                    <div className="flex items-center justify-between px-1 gap-2 sm:gap-3">
                      <Label className="text-xs sm:text-sm">
                        {t("requestCustomerSignature")}
                      </Label>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={requestCustomerSignature}
                        onClick={() => setRequestCustomerSignature((v) => !v)}
                        className={`relative inline-flex h-5 w-9 sm:h-6 sm:w-11 items-center rounded-full transition-colors ${requestCustomerSignature ? "bg-primary" : "bg-gray-300"}`}
                      >
                        <span
                          className={`inline-block h-4 w-4 sm:h-5 sm:w-5 rounded-full bg-white shadow transform transition-transform ${requestCustomerSignature ? "translate-x-4 sm:translate-x-5" : "translate-x-1"}`}
                        />
                      </button>
                    </div>


                    <div className="pt-2 border-t">
                      <div className="space-y-2 mb-3">
                        <Label className="text-xs font-medium">
                          {t("printFormat")}
                        </Label>
                        <PrintFormatPicker
                          printFormat={printFormat}
                          onChange={setPrintFormat}
                          compact
                        />
                      </div>

                      {/* UPDATED: Smaller buttons with consistent sizing */}
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          onClick={handlePrintInvoice}
                          variant="outline"
                          size="sm"
                          className="w-full text-xs sm:text-[11px] h-10 sm:h-8"
                          disabled={isPrinting}
                        >
                          {isPrinting ? (
                            <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                          ) : (
                            <Printer className="h-3 w-3 mr-1.5" />
                          )}
                          {tCommon("print")}
                        </Button>
                        <Button
                          onClick={handleDownloadPdf}
                          variant="outline"
                          size="sm"
                          className="w-full text-xs sm:text-[11px] h-10 sm:h-8"
                          disabled={isDownloading}
                        >
                          {isDownloading ? (
                            <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                          ) : (
                            <Download className="h-3 w-3 mr-1.5" />
                          )}
                          {t("downloadInvoice")}
                        </Button>
                      </div>
                      <Button
                        onClick={onWhatsApp || handleDefaultWhatsApp}
                        variant="outline"
                        size="sm"
                        className="w-full text-xs sm:text-[11px] h-10 sm:h-8 mt-2"
                        disabled={isSendingWhatsAppFinal || disableWhatsApp}
                      >
                        {isSendingWhatsAppFinal ? (
                          <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                        ) : (
                          <span className="flex items-center">
                            <svg className="w-3 h-3 mr-1.5" viewBox="0 0 24 24" fill="currentColor">
                              <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
                            </svg>
                            {t("sendInvoicePdfOnWhatsApp")}
                          </span>
                        )}
                      </Button>
                      {!onWhatsApp && !targetWhatsAppPhone && (
                        <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1 text-center font-medium leading-tight">
                          ⚠️ {t("whatsappMissingPartyNotice") || "Is customer ka WhatsApp number add nahi hai. Pehle Party page se add karein."}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="mt-4 sm:mt-0 flex justify-end">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="w-full sm:w-auto"
            >
              {tCommon("close") || "Close"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PaymentDialog
        open={paymentDialogOpen}
        onOpenChange={setPaymentDialogOpen}
        total={total}
        defaultAmount={paymentSeed.amount}
        defaultMethod={paymentSeed.method}
        defaultDate={paymentSeed.date}
        onConfirm={({ amount, method, date }) => {
          setPaymentMethod(method);
          setPaidAmount(amount);
          setPaidDate(date);
          setNoPaymentAtAll(false);
          setPaymentSplits([{ method, amount }]);
        }}
      />
    </React.Fragment>
  );
}