export type SendInvoiceWhatsAppResult = "sent" | "shared" | "ready";

export function downloadPdf(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function getWhatsAppApiConnected(locale: string): Promise<boolean> {
  try {
    const res = await fetch(`/${locale}/api/whatsapp/status`);
    if (!res.ok) return false;
    const data = await res.json().catch(() => ({}));
    return Boolean(data?.connected);
  } catch {
    return false;
  }
}

export async function uploadInvoiceSharePdf(options: {
  locale: string;
  pdfBlob: Blob;
  filename: string;
  invoiceNo?: string;
}): Promise<string> {
  const formData = new FormData();
  formData.append("filename", options.filename);
  formData.append("invoice_no", options.invoiceNo || "");
  formData.append(
    "file",
    new File([options.pdfBlob], options.filename, { type: "application/pdf" }),
  );

  const res = await fetch(`/${options.locale}/api/invoices/share-pdf`, {
    method: "POST",
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.url) {
    throw new Error(data?.error || "Failed to create invoice PDF link");
  }
  return String(data.url);
}

export function appendInvoicePdfLink(message: string, pdfUrl: string, label: string) {
  const trimmedMessage = message.trim();
  const trimmedUrl = pdfUrl.trim();
  if (!trimmedUrl) return trimmedMessage;
  return `${trimmedMessage}\n\n*${label}*\n${trimmedUrl}`;
}

export function isPublicInvoiceShareUrl(pdfUrl: string) {
  try {
    const host = new URL(pdfUrl).hostname;
    return host !== "localhost" && host !== "127.0.0.1";
  } catch {
    return false;
  }
}

export async function shareInvoicePdfFile(options: {
  pdfBlob: Blob;
  filename: string;
  message: string;
}) {
  const pdfFile = new File([options.pdfBlob], options.filename, {
    type: "application/pdf",
  });
  if (
    typeof navigator === "undefined" ||
    typeof navigator.share !== "function" ||
    typeof navigator.canShare !== "function" ||
    !navigator.canShare({ files: [pdfFile] })
  ) {
    return false;
  }

  await navigator.share({
    files: [pdfFile],
    title: options.filename,
    text: options.message,
  });
  return true;
}

export async function sendInvoiceViaConnectedWhatsApp(options: {
  locale: string;
  phone: string;
  message: string;
  pdfBlob: Blob;
  filename: string;
}) {
  const formData = new FormData();
  formData.append("phone", options.phone);
  formData.append("message", options.message);
  formData.append("filename", options.filename);
  formData.append(
    "file",
    new File([options.pdfBlob], options.filename, { type: "application/pdf" }),
  );

  const res = await fetch(`/${options.locale}/api/whatsapp/send-invoice`, {
    method: "POST",
    body: formData,
  });

  if (res.ok) return { sent: true as const };

  const data = await res.json().catch(() => ({}));
  if (data?.code === "NOT_CONNECTED") {
    return { sent: false as const, notConnected: true as const };
  }

  throw new Error(data?.error || "Failed to send invoice on WhatsApp");
}

export async function copyInvoiceImageToClipboard(element: HTMLElement) {
  try {
    const html2canvas = (await import("html2canvas")).default;
    const canvas = await html2canvas(element, {
      scale: 2,
      useCORS: true,
      backgroundColor: "#ffffff",
    });
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!blob || typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) {
      return false;
    }
    await navigator.clipboard.write([
      new ClipboardItem({
        "image/png": blob,
      }),
    ]);
    return true;
  } catch (error) {
    console.error("Failed to copy invoice image:", error);
    return false;
  }
}

export async function deliverInvoiceOnWhatsApp(options: {
  locale: string;
  phone: string;
  message: string;
  pdfBlob: Blob;
  filename: string;
  invoiceElement?: HTMLElement | null;
  preferApiSend?: boolean;
}): Promise<SendInvoiceWhatsAppResult> {
  const pdfFile = new File([options.pdfBlob], options.filename, {
    type: "application/pdf",
  });

  if (options.preferApiSend !== false) {
    try {
      const apiResult = await sendInvoiceViaConnectedWhatsApp(options);
      if (apiResult.sent) return "sent";
    } catch (error) {
      console.error("Connected WhatsApp invoice send failed:", error);
    }
  }

  if (
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [pdfFile] })
  ) {
    try {
      await navigator.share({
        files: [pdfFile],
        title: options.filename,
        text: options.message,
      });
      return "shared";
    } catch (error: any) {
      if (error?.name === "AbortError") {
        throw error;
      }
    }
  }

  downloadPdf(options.pdfBlob, options.filename);

  let copiedImage = false;
  if (options.invoiceElement) {
    copiedImage = await copyInvoiceImageToClipboard(options.invoiceElement);
  }
  if (!copiedImage) {
    try {
      await navigator.clipboard.writeText(options.message);
    } catch {
      // Clipboard access can fail without a focused document.
    }
  }
  return "ready";
}
