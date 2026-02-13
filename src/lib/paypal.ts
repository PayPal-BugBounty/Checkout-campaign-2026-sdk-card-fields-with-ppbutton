export interface HttpLog {
  timestamp: string;
  method: string;
  url: string;
  requestHeaders: Record<string, string>;
  requestBody: string | null;
  responseStatus: number;
  responseHeaders: Record<string, string>;
  responseBody: string;
  durationMs: number;
}

export async function getAccessToken(
  clientId: string,
  clientSecret: string,
  useSandbox: boolean = true
): Promise<{ token: string; httpLog: HttpLog }> {
  const baseUrl = useSandbox
    ? "https://api-m.sandbox.paypal.com"
    : "https://api-m.paypal.com";

  const url = `${baseUrl}/v1/oauth2/token`;
  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");

  const requestHeaders: Record<string, string> = {
    Authorization: `Basic ${auth}`,
    "Content-Type": "application/x-www-form-urlencoded",
  };

  const requestBody = "grant_type=client_credentials";
  const start = Date.now();

  const response = await fetch(url, {
    method: "POST",
    headers: requestHeaders,
    body: requestBody,
  });

  const durationMs = Date.now() - start;
  const responseText = await response.text();
  const responseHeaders: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    responseHeaders[key] = value;
  });

  const httpLog: HttpLog = {
    timestamp: new Date().toISOString(),
    method: "POST",
    url,
    requestHeaders: { ...requestHeaders, Authorization: `Basic ${clientId.slice(0, 8)}...:****` },
    requestBody,
    responseStatus: response.status,
    responseHeaders,
    responseBody: responseText,
    durationMs,
  };

  if (!response.ok) {
    throw { message: `Token request failed: ${response.status}`, httpLog };
  }

  const data = JSON.parse(responseText);
  return { token: data.access_token, httpLog };
}

export async function paypalRequest(
  method: string,
  path: string,
  token: string,
  body: object | null,
  useSandbox: boolean = true,
  extraHeaders: Record<string, string> = {}
): Promise<{ data: unknown; httpLog: HttpLog }> {
  const baseUrl = useSandbox
    ? "https://api-m.sandbox.paypal.com"
    : "https://api-m.paypal.com";

  const url = `${baseUrl}${path}`;
  const requestHeaders: Record<string, string> = {
    Authorization: `Bearer ${token.slice(0, 12)}...`,
    "Content-Type": "application/json",
    ...extraHeaders,
  };

  const actualHeaders: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    ...extraHeaders,
  };

  const requestBody = body ? JSON.stringify(body, null, 2) : null;
  const start = Date.now();

  const fetchOptions: RequestInit = {
    method,
    headers: actualHeaders,
  };
  if (requestBody && method !== "GET") {
    fetchOptions.body = requestBody;
  }

  const response = await fetch(url, fetchOptions);
  const durationMs = Date.now() - start;
  const responseText = await response.text();
  const responseHeaders: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    responseHeaders[key] = value;
  });

  const httpLog: HttpLog = {
    timestamp: new Date().toISOString(),
    method,
    url,
    requestHeaders,
    requestBody,
    responseStatus: response.status,
    responseHeaders,
    responseBody: responseText,
    durationMs,
  };

  let data: unknown;
  try {
    data = JSON.parse(responseText);
  } catch {
    data = responseText;
  }

  return { data, httpLog };
}
