import { NextRequest, NextResponse } from "next/server";
import { getAccessToken, paypalRequest } from "@/lib/paypal";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  try {
    const { orderId } = await params;
    const { clientId, clientSecret, useSandbox } = await req.json();

    if (!clientId || !clientSecret) {
      return NextResponse.json({ error: "clientId and clientSecret required" }, { status: 400 });
    }

    const { token, httpLog: tokenLog } = await getAccessToken(clientId, clientSecret, useSandbox !== false);

    const { data, httpLog: authLog } = await paypalRequest(
      "POST",
      `/v2/checkout/orders/${orderId}/authorize`,
      token,
      {},
      useSandbox !== false
    );

    return NextResponse.json({
      authorization: data,
      httpLogs: [tokenLog, authLog],
    });
  } catch (err: unknown) {
    const error = err as { message?: string; httpLog?: unknown };
    return NextResponse.json(
      { error: error.message || "Failed to authorize order", httpLog: error.httpLog },
      { status: 500 }
    );
  }
}
