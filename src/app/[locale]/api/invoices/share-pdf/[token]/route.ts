import { NextRequest, NextResponse } from "next/server";
import { COLLECTIONS, getCollection } from "@/lib/db/mongodb";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function toPdfBuffer(value: unknown): Buffer | null {
  if (!value) return null;
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === "object" && value !== null && "buffer" in value) {
    const maybeBinary = value as { buffer?: ArrayBuffer | Uint8Array };
    if (maybeBinary.buffer) {
      return Buffer.from(new Uint8Array(maybeBinary.buffer as ArrayBuffer));
    }
  }
  return null;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> | { token: string } },
) {
  try {
    const { token } = await params;
    if (!token || !/^[a-f0-9]{48}$/i.test(token)) {
      return NextResponse.json({ error: "Invoice PDF not found" }, { status: 404 });
    }

    const shares = await getCollection(COLLECTIONS.INVOICE_SHARE_PDFS);
    const share = await shares.findOne({ token });
    if (!share) {
      return NextResponse.json({ error: "Invoice PDF not found" }, { status: 404 });
    }

    if (share.expires_at && new Date(share.expires_at).getTime() < Date.now()) {
      return NextResponse.json({ error: "Invoice PDF link has expired" }, { status: 410 });
    }

    const pdfBuffer = toPdfBuffer(share.pdf);
    if (!pdfBuffer || pdfBuffer.subarray(0, 4).toString() !== "%PDF") {
      return NextResponse.json({ error: "Invoice PDF not found" }, { status: 404 });
    }

    const filename = String(share.filename || "invoice.pdf").replace(/"/g, "");

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${filename}"`,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error: any) {
    console.error("Invoice PDF share download error:", error);
    return NextResponse.json(
      { error: error?.message || "Server Error" },
      { status: 500 },
    );
  }
}
