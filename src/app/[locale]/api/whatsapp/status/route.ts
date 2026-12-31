import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/utils";
import { baileysEngine } from "@/lib/whatsapp/baileys-engine";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const connected = await baileysEngine.hasSavedSession(user.id);
    return NextResponse.json({ connected });
  } catch (error: any) {
    console.error("WhatsApp status GET error:", error);
    return NextResponse.json({ connected: false, error: error?.message || "Server Error" }, { status: 500 });
  }
}
