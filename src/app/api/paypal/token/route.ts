import { NextRequest, NextResponse } from "next/server";
import { getAccessToken } from "@/lib/paypal";

export async function POST(req: NextRequest) {
  try {
    const { clientId, clientSecret, useSandbox } = await req.json();

    if (!clientId || !clientSecret) {
      return NextResponse.json(
        { error: "clientId and clientSecret are required" },
        { status: 400 }
      );
    }

    const { token, httpLog } = await getAccessToken(clientId, clientSecret, useSandbox !== false);
    return NextResponse.json({ token, httpLog });
  } catch (err: unknown) {
    const error = err as { message?: string; httpLog?: unknown };
    return NextResponse.json(
      { error: error.message || "Failed to get token", httpLog: error.httpLog },
      { status: 500 }
    );
  }
}
