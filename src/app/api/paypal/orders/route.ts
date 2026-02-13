import { NextRequest, NextResponse } from "next/server";
import { getAccessToken, paypalRequest } from "@/lib/paypal";

export async function POST(req: NextRequest) {
  try {
    const { clientId, clientSecret, useSandbox, amount, currency, intent, description } = await req.json();

    if (!clientId || !clientSecret) {
      return NextResponse.json({ error: "clientId and clientSecret required" }, { status: 400 });
    }

    const { token, httpLog: tokenLog } = await getAccessToken(clientId, clientSecret, useSandbox !== false);

    const orderBody = {
      intent: intent || "CAPTURE",
      purchase_units: [
        {
          amount: {
            currency_code: currency || "USD",
            value: amount || "10.00",
          },
          ...(description ? { description } : {}),
        },
      ],
    };

    const { data, httpLog: orderLog } = await paypalRequest(
      "POST",
      "/v2/checkout/orders",
      token,
      orderBody,
      useSandbox !== false
    );

    return NextResponse.json({
      order: data,
      httpLogs: [tokenLog, orderLog],
    });
  } catch (err: unknown) {
    const error = err as { message?: string; httpLog?: unknown };
    return NextResponse.json(
      { error: error.message || "Failed to create order", httpLog: error.httpLog },
      { status: 500 }
    );
  }
}
