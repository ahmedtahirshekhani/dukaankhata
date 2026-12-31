import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/auth/rbac";
import { COLLECTIONS, getCollection } from "@/lib/db/mongodb";
import { getAppUrl } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_PDF_BYTES = 8 * 1024 * 1024;
const SHARE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ locale: string }> | { locale: string } },
) {
  try {
    const authCheck = await requirePermission("sales.view_invoice");
    if (!authCheck.allowed) return authCheck.response!;

    const { locale } = await params;
    const formData = await req.formData();
    const filename =
      String(formData.get("filename") || "invoice.pdf").trim() || "invoice.pdf";
    const invoiceNo = String(formData.get("invoice_no") || "").trim();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Invoice PDF is required" }, { status: 400 });
    }
    if (file.size <= 0 || file.size > MAX_PDF_BYTES) {
      return NextResponse.json(
        { error: "Invoice PDF is missing or too large" },
        { status: 400 },
      );
    }

    const pdfBuffer = Buffer.from(await file.arrayBuffer());
    if (pdfBuffer.subarray(0, 4).toString() !== "%PDF") {
      return NextResponse.json(
        { error: "Invoice attachment must be a PDF file" },
        { status: 400 },
      );
    }

    const token = randomBytes(24).toString("hex");
    const safeFileName = filename.toLowerCase().endsWith(".pdf")
      ? filename
      : `${filename}.pdf`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SHARE_TTL_MS);

    const shares = await getCollection(COLLECTIONS.INVOICE_SHARE_PDFS);
    await shares.insertOne({
      token,
      user_id: authCheck.user?.id || null,
      invoice_no: invoiceNo || null,
      filename: safeFileName,
      content_type: "application/pdf",
      pdf: pdfBuffer,
      created_at: now,
      expires_at: expiresAt,
    });

    const safeLocale = locale || "en";
    const url = `${getAppUrl(req)}/${safeLocale}/api/invoices/share-pdf/${token}`;

    return NextResponse.json({
      success: true,
      token,
      url,
      filename: safeFileName,
      expires_at: expiresAt.toISOString(),
    });
  } catch (error: any) {
    console.error("Invoice PDF share upload error:", error);
    return NextResponse.json(
      { error: error?.message || "Server Error" },
      { status: 500 },
    );
  }
}
