import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/utils";
import { baileysEngine } from "@/lib/whatsapp/baileys-engine";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const runtime = "nodejs";

const MAX_PDF_BYTES = 8 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const shopId = user.id;
    const formData = await req.formData();
    const phone = String(formData.get("phone") || "").trim();
    const message = String(formData.get("message") || "").trim();
    const filename = String(formData.get("filename") || "invoice.pdf").trim() || "invoice.pdf";
    const file = formData.get("file");

    if (!phone) {
      return NextResponse.json({ error: "A valid recipient phone number is required" }, { status: 400 });
    }
    if (!message) {
      return NextResponse.json({ error: "Message text cannot be empty" }, { status: 400 });
    }
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Invoice PDF is required" }, { status: 400 });
    }
    if (file.size <= 0 || file.size > MAX_PDF_BYTES) {
      return NextResponse.json({ error: "Invoice PDF is missing or too large" }, { status: 400 });
    }

    const pdfBuffer = Buffer.from(await file.arrayBuffer());
    if (pdfBuffer.subarray(0, 4).toString() !== "%PDF") {
      return NextResponse.json({ error: "Invoice attachment must be a PDF file" }, { status: 400 });
    }

    const hasSession = await baileysEngine.hasSavedSession(shopId);
    if (!hasSession) {
      return NextResponse.json(
        {
          success: false,
          code: "NOT_CONNECTED",
          error: "WhatsApp is not connected for this shop.",
        },
        { status: 409 },
      );
    }

    const safeFileName = filename.toLowerCase().endsWith(".pdf") ? filename : `${filename}.pdf`;
    const result = await baileysEngine.sendInvoicePdf(shopId, phone, message, pdfBuffer, safeFileName);

    if (result.success) {
      return NextResponse.json({
        success: true,
        messageId: result.messageId,
      });
    }

    return NextResponse.json(
      {
        success: false,
        code: result.code,
        error: result.error || "Failed to send invoice on WhatsApp",
      },
      { status: result.code === "NOT_CONNECTED" ? 409 : 400 },
    );
  } catch (error: any) {
    console.error("Error sending invoice on WhatsApp:", error);
    return NextResponse.json({ error: error?.message || "Server Error" }, { status: 500 });
  }
}
