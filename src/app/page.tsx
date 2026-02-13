"use client";

import { useState, useRef, useCallback, useEffect } from "react";

interface HttpLog {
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

interface TransactionEvent {
  id: string;
  timestamp: string;
  type: "info" | "success" | "error" | "warning";
  title: string;
  data?: unknown;
}

export default function Home() {
  // Config
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [useSandbox, setUseSandbox] = useState(true);
  const [showSecret, setShowSecret] = useState(false);

  // Order config
  const [amount, setAmount] = useState("10.00");
  const [currency, setCurrency] = useState("USD");
  const [intent, setIntent] = useState<"CAPTURE" | "AUTHORIZE">("CAPTURE");
  const [description, setDescription] = useState("");

  // State
  const [sdkLoaded, setSdkLoaded] = useState(false);
  const [sdkLoading, setSdkLoading] = useState(false);
  const [cardFieldsReady, setCardFieldsReady] = useState(false);
  const [buttonsReady, setButtonsReady] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [currentOrderId, setCurrentOrderId] = useState<string | null>(null);

  // Logs
  const [httpLogs, setHttpLogs] = useState<HttpLog[]>([]);
  const [events, setEvents] = useState<TransactionEvent[]>([]);
  const [expandedLogs, setExpandedLogs] = useState<Set<number>>(new Set());
  const [activeTab, setActiveTab] = useState<"events" | "http">("events");

  // Refs
  const cardFieldRef = useRef<unknown>(null);
  const sdkScriptRef = useRef<HTMLScriptElement | null>(null);

  const addEvent = useCallback(
    (type: TransactionEvent["type"], title: string, data?: unknown) => {
      setEvents((prev) => [
        {
          id: crypto.randomUUID(),
          timestamp: new Date().toISOString(),
          type,
          title,
          data,
        },
        ...prev,
      ]);
    },
    []
  );

  const addHttpLogs = useCallback((logs: HttpLog[]) => {
    setHttpLogs((prev) => [...logs, ...prev]);
  }, []);

  // Load PayPal SDK
  const loadSdk = useCallback(() => {
    if (!clientId) {
      addEvent("error", "Client ID is required to load SDK");
      return;
    }

    // Remove existing script
    if (sdkScriptRef.current) {
      sdkScriptRef.current.remove();
      sdkScriptRef.current = null;
    }

    // Remove any existing paypal SDK scripts
    document.querySelectorAll('script[src*="paypal.com/sdk"]').forEach((s) => s.remove());

    // Clean up card field containers
    ["card-number-field-container", "card-expiry-field-container", "card-cvv-field-container", "card-name-field-container", "paypal-button-container"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = "";
    });

    // Reset window.paypal
    if ((window as unknown as Record<string, unknown>).paypal) {
      delete (window as unknown as Record<string, unknown>).paypal;
    }

    setSdkLoading(true);
    setSdkLoaded(false);
    setCardFieldsReady(false);
    setButtonsReady(false);
    cardFieldRef.current = null;

    const script = document.createElement("script");
    const baseUrl = "https://www.paypal.com/sdk/js";
    script.src = `${baseUrl}?client-id=${clientId}&components=buttons,card-fields&currency=${currency}`;
    script.async = true;

    script.onload = () => {
      setSdkLoading(false);
      setSdkLoaded(true);
      addEvent("success", "PayPal SDK loaded successfully", {
        clientId: `${clientId.slice(0, 12)}...`,
        components: "buttons,card-fields",
        currency,
      });
    };

    script.onerror = () => {
      setSdkLoading(false);
      addEvent("error", "Failed to load PayPal SDK. Check your Client ID.");
    };

    sdkScriptRef.current = script;
    document.body.appendChild(script);
  }, [clientId, currency, addEvent]);

  // Initialize card fields after SDK loads
  useEffect(() => {
    if (!sdkLoaded) return;

    const paypal = (window as unknown as Record<string, unknown>).paypal as Record<string, unknown> | undefined;
    if (!paypal || !paypal.CardFields) {
      addEvent("error", "CardFields component not available in SDK");
      return;
    }

    const CardFields = paypal.CardFields as (opts: unknown) => unknown;

    try {
      const cardFieldInstance = CardFields({
        createOrder: async () => {
          addEvent("info", "Creating order...", { amount, currency, intent });
          setProcessing(true);

          try {
            const res = await fetch("/api/paypal/orders", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                clientId,
                clientSecret,
                useSandbox,
                amount,
                currency,
                intent,
                description: description || undefined,
              }),
            });

            const json = await res.json();

            if (json.httpLogs) addHttpLogs(json.httpLogs);

            if (!res.ok || json.error) {
              addEvent("error", "Order creation failed", json.error || json);
              setProcessing(false);
              throw new Error(json.error || "Order creation failed");
            }

            const orderId = json.order?.id;
            setCurrentOrderId(orderId);
            addEvent("success", `Order created: ${orderId}`, json.order);
            return orderId;
          } catch (err) {
            setProcessing(false);
            throw err;
          }
        },

        onApprove: async (data: { orderID: string }) => {
          addEvent("info", `Payment approved, processing ${intent.toLowerCase()}...`, data);

          try {
            const endpoint =
              intent === "AUTHORIZE"
                ? `/api/paypal/orders/${data.orderID}/authorize`
                : `/api/paypal/orders/${data.orderID}/capture`;

            const res = await fetch(endpoint, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ clientId, clientSecret, useSandbox }),
            });

            const json = await res.json();

            if (json.httpLogs) addHttpLogs(json.httpLogs);

            if (!res.ok || json.error) {
              addEvent("error", `${intent} failed`, json.error || json);
            } else {
              const result = json.capture || json.authorization;
              addEvent("success", `${intent} completed successfully`, result);
            }
          } catch (err) {
            addEvent("error", `${intent} error`, { message: String(err) });
          } finally {
            setProcessing(false);
          }
        },

        onError: (err: unknown) => {
          addEvent("error", "Card Fields error", err);
          setProcessing(false);
        },

        onCancel: () => {
          addEvent("warning", "Payment cancelled by user / 3DS modal closed");
          setProcessing(false);
        },

        style: {
          input: {
            "font-size": "14px",
            "font-family": "'JetBrains Mono', monospace",
            color: "#e4e4e7",
            "font-weight": "400",
          },
          ".invalid": {
            color: "#ff4d6a",
          },
        },
      });

      cardFieldRef.current = cardFieldInstance;

      const cf = cardFieldInstance as {
        isEligible: () => boolean;
        NumberField: (opts?: unknown) => { render: (el: string | HTMLElement) => Promise<void> };
        ExpiryField: (opts?: unknown) => { render: (el: string | HTMLElement) => Promise<void> };
        CVVField: (opts?: unknown) => { render: (el: string | HTMLElement) => Promise<void> };
        NameField: (opts?: unknown) => { render: (el: string | HTMLElement) => Promise<void> };
      };

      if (cf.isEligible()) {
        cf.NumberField().render("#card-number-field-container");
        cf.ExpiryField().render("#card-expiry-field-container");
        cf.CVVField().render("#card-cvv-field-container");
        cf.NameField().render("#card-name-field-container");

        setCardFieldsReady(true);
        addEvent("success", "Card Fields rendered and ready");
      } else {
        addEvent("error", "Card Fields not eligible for this configuration");
      }
    } catch (err) {
      addEvent("error", "Failed to initialize Card Fields", { message: String(err) });
    }
  }, [sdkLoaded, clientId, clientSecret, useSandbox, amount, currency, intent, description, addEvent, addHttpLogs]);

  // Initialize PayPal Buttons after SDK loads
  useEffect(() => {
    if (!sdkLoaded) return;

    const paypal = (window as unknown as Record<string, unknown>).paypal as Record<string, unknown> | undefined;
    if (!paypal || !paypal.Buttons) {
      addEvent("warning", "Buttons component not available in SDK");
      return;
    }

    const container = document.getElementById("paypal-button-container");
    if (!container) return;
    container.innerHTML = "";

    const Buttons = paypal.Buttons as (opts: unknown) => {
      isEligible: () => boolean;
      render: (el: string | HTMLElement) => Promise<void>;
    };

    try {
      const buttonsInstance = Buttons({
        style: {
          layout: "vertical",
          color: "gold",
          shape: "rect",
          label: "paypal",
        },

        createOrder: async () => {
          addEvent("info", "Creating order (PayPal Button)...", { amount, currency, intent });
          setProcessing(true);

          try {
            const res = await fetch("/api/paypal/orders", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                clientId,
                clientSecret,
                useSandbox,
                amount,
                currency,
                intent,
                description: description || undefined,
              }),
            });

            const json = await res.json();
            if (json.httpLogs) addHttpLogs(json.httpLogs);

            if (!res.ok || json.error) {
              addEvent("error", "Order creation failed (PayPal Button)", json.error || json);
              setProcessing(false);
              throw new Error(json.error || "Order creation failed");
            }

            const orderId = json.order?.id;
            setCurrentOrderId(orderId);
            addEvent("success", `Order created (PayPal Button): ${orderId}`, json.order);
            return orderId;
          } catch (err) {
            setProcessing(false);
            throw err;
          }
        },

        onApprove: async (data: { orderID: string }) => {
          addEvent("info", `PayPal payment approved, processing ${intent.toLowerCase()}...`, data);

          try {
            const endpoint =
              intent === "AUTHORIZE"
                ? `/api/paypal/orders/${data.orderID}/authorize`
                : `/api/paypal/orders/${data.orderID}/capture`;

            const res = await fetch(endpoint, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ clientId, clientSecret, useSandbox }),
            });

            const json = await res.json();
            if (json.httpLogs) addHttpLogs(json.httpLogs);

            if (!res.ok || json.error) {
              addEvent("error", `${intent} failed (PayPal Button)`, json.error || json);
            } else {
              const result = json.capture || json.authorization;
              addEvent("success", `${intent} completed via PayPal Button`, result);
            }
          } catch (err) {
            addEvent("error", `${intent} error (PayPal Button)`, { message: String(err) });
          } finally {
            setProcessing(false);
          }
        },

        onCancel: (data: { orderID: string }) => {
          addEvent("warning", "PayPal payment cancelled by buyer", data);
          setProcessing(false);
        },

        onError: (err: unknown) => {
          addEvent("error", "PayPal Button error", err);
          setProcessing(false);
        },
      });

      if (buttonsInstance.isEligible()) {
        buttonsInstance.render("#paypal-button-container");
        setButtonsReady(true);
        addEvent("success", "PayPal Buttons rendered and ready");
      } else {
        addEvent("warning", "PayPal Buttons not eligible for this configuration");
      }
    } catch (err) {
      addEvent("error", "Failed to initialize PayPal Buttons", { message: String(err) });
    }
  }, [sdkLoaded, clientId, clientSecret, useSandbox, amount, currency, intent, description, addEvent, addHttpLogs]);

  // Submit card fields
  const handleSubmit = async () => {
    if (!cardFieldRef.current) {
      addEvent("error", "Card fields not initialized");
      return;
    }

    const cf = cardFieldRef.current as {
      submit: () => Promise<void>;
      getState: () => Promise<{ isFormValid: boolean; errors: string[] }>;
    };

    try {
      const state = await cf.getState();
      addEvent("info", "Form state before submit", state);

      if (!state.isFormValid) {
        addEvent("warning", "Form is not valid", { errors: state.errors });
        return;
      }

      setProcessing(true);
      await cf.submit();
    } catch (err) {
      addEvent("error", "Submit error", { message: String(err) });
      setProcessing(false);
    }
  };

  // Fetch order details
  const fetchOrderDetails = async () => {
    if (!currentOrderId) return;

    addEvent("info", `Fetching order details for ${currentOrderId}...`);

    const res = await fetch(`/api/paypal/orders/${currentOrderId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId, clientSecret, useSandbox }),
    });

    const json = await res.json();
    if (json.httpLogs) addHttpLogs(json.httpLogs);

    if (json.error) {
      addEvent("error", "Failed to fetch order", json.error);
    } else {
      addEvent("info", `Order ${currentOrderId} details`, json.order);
    }
  };

  const toggleLog = (idx: number) => {
    setExpandedLogs((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const formatJson = (str: string) => {
    try {
      return JSON.stringify(JSON.parse(str), null, 2);
    } catch {
      return str;
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950">
      {/* Header */}
      <header className="border-b border-zinc-800 bg-zinc-950/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="max-w-[1600px] mx-auto px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-2 h-2 rounded-full bg-[var(--accent)]" />
            <h1
              className="text-sm font-semibold tracking-wide uppercase"
              style={{ fontFamily: "var(--font-mono)" }}
            >
              PayPal Card Fields Tester
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <span className={`badge ${useSandbox ? "badge-warning" : "badge-error"}`}>
              {useSandbox ? "SANDBOX" : "LIVE"}
            </span>
            {sdkLoaded && <span className="badge badge-success">SDK Ready</span>}
            {processing && (
              <span className="badge badge-info flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-blue-400 pulse-dot" />
                Processing
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-[1600px] mx-auto px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column - Configuration & Card Fields */}
          <div className="lg:col-span-5 space-y-5">
            {/* API Credentials */}
            <section className="bg-zinc-900/50 border border-zinc-800 rounded-lg p-5">
              <h2
                className="text-xs font-semibold tracking-widest uppercase text-zinc-500 mb-4"
                style={{ fontFamily: "var(--font-mono)" }}
              >
                API Credentials
              </h2>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs text-zinc-500 mb-1" style={{ fontFamily: "var(--font-mono)" }}>
                    Client ID
                  </label>
                  <input
                    type="text"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    placeholder="Enter PayPal Client ID"
                    spellCheck={false}
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1" style={{ fontFamily: "var(--font-mono)" }}>
                    Client Secret
                  </label>
                  <div className="relative">
                    <input
                      type={showSecret ? "text" : "password"}
                      value={clientSecret}
                      onChange={(e) => setClientSecret(e.target.value)}
                      placeholder="Enter PayPal Client Secret"
                      spellCheck={false}
                    />
                    <button
                      onClick={() => setShowSecret(!showSecret)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
                      style={{ fontFamily: "var(--font-mono)" }}
                    >
                      {showSecret ? "HIDE" : "SHOW"}
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useSandbox}
                      onChange={(e) => setUseSandbox(e.target.checked)}
                      className="rounded border-zinc-600 bg-zinc-800 text-[var(--accent)] focus:ring-[var(--accent)]"
                    />
                    <span className="text-xs text-zinc-400" style={{ fontFamily: "var(--font-mono)" }}>
                      Sandbox Mode
                    </span>
                  </label>
                </div>
              </div>
            </section>

            {/* Order Settings */}
            <section className="bg-zinc-900/50 border border-zinc-800 rounded-lg p-5">
              <h2
                className="text-xs font-semibold tracking-widest uppercase text-zinc-500 mb-4"
                style={{ fontFamily: "var(--font-mono)" }}
              >
                Order Settings
              </h2>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-500 mb-1" style={{ fontFamily: "var(--font-mono)" }}>
                    Amount
                  </label>
                  <input
                    type="text"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="10.00"
                  />
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1" style={{ fontFamily: "var(--font-mono)" }}>
                    Currency
                  </label>
                  <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                    <option value="CAD">CAD</option>
                    <option value="AUD">AUD</option>
                    <option value="JPY">JPY</option>
                    <option value="BRL">BRL</option>
                    <option value="MXN">MXN</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1" style={{ fontFamily: "var(--font-mono)" }}>
                    Intent
                  </label>
                  <select
                    value={intent}
                    onChange={(e) => setIntent(e.target.value as "CAPTURE" | "AUTHORIZE")}
                  >
                    <option value="CAPTURE">CAPTURE</option>
                    <option value="AUTHORIZE">AUTHORIZE</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-zinc-500 mb-1" style={{ fontFamily: "var(--font-mono)" }}>
                    Description
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Optional"
                  />
                </div>
              </div>
            </section>

            {/* Load SDK Button */}
            <button
              onClick={loadSdk}
              disabled={!clientId || sdkLoading}
              className="btn btn-primary w-full"
            >
              {sdkLoading ? "Loading SDK..." : sdkLoaded ? "Reload SDK" : "Load PayPal SDK"}
            </button>

            {/* Card Fields */}
            <section className="bg-zinc-900/50 border border-zinc-800 rounded-lg p-5">
              <div className="flex items-center justify-between mb-4">
                <h2
                  className="text-xs font-semibold tracking-widest uppercase text-zinc-500"
                  style={{ fontFamily: "var(--font-mono)" }}
                >
                  Card Fields
                </h2>
                {cardFieldsReady && (
                  <span className="badge badge-success">Ready</span>
                )}
              </div>

              {!sdkLoaded ? (
                <div className="text-center py-8 text-zinc-600 text-sm" style={{ fontFamily: "var(--font-mono)" }}>
                  Load SDK to render card fields
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs text-zinc-500 mb-1.5" style={{ fontFamily: "var(--font-mono)" }}>
                      Cardholder Name
                    </label>
                    <div id="card-name-field-container" className="card-field-container" />
                  </div>

                  <div>
                    <label className="block text-xs text-zinc-500 mb-1.5" style={{ fontFamily: "var(--font-mono)" }}>
                      Card Number
                    </label>
                    <div id="card-number-field-container" className="card-field-container" />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-zinc-500 mb-1.5" style={{ fontFamily: "var(--font-mono)" }}>
                        Expiry
                      </label>
                      <div id="card-expiry-field-container" className="card-field-container" />
                    </div>
                    <div>
                      <label className="block text-xs text-zinc-500 mb-1.5" style={{ fontFamily: "var(--font-mono)" }}>
                        CVV
                      </label>
                      <div id="card-cvv-field-container" className="card-field-container" />
                    </div>
                  </div>

                  <button
                    onClick={handleSubmit}
                    disabled={!cardFieldsReady || processing}
                    className="btn btn-primary w-full mt-2"
                  >
                    {processing ? "Processing..." : `Pay ${currency} ${amount}`}
                  </button>
                </div>
              )}
            </section>

            {/* PayPal Button */}
            <section className="bg-zinc-900/50 border border-zinc-800 rounded-lg p-5">
              <div className="flex items-center justify-between mb-4">
                <h2
                  className="text-xs font-semibold tracking-widest uppercase text-zinc-500"
                  style={{ fontFamily: "var(--font-mono)" }}
                >
                  Pay with PayPal
                </h2>
                {buttonsReady && (
                  <span className="badge badge-success">Ready</span>
                )}
              </div>

              {!sdkLoaded ? (
                <div className="text-center py-8 text-zinc-600 text-sm" style={{ fontFamily: "var(--font-mono)" }}>
                  Load SDK to render PayPal button
                </div>
              ) : (
                <div>
                  <div className="text-xs text-zinc-500 mb-3" style={{ fontFamily: "var(--font-mono)" }}>
                    {currency} {amount} · {intent}
                  </div>
                  <div id="paypal-button-container" />
                </div>
              )}
            </section>

            {/* Quick Actions */}
            {currentOrderId && (
              <section className="bg-zinc-900/50 border border-zinc-800 rounded-lg p-5">
                <h2
                  className="text-xs font-semibold tracking-widest uppercase text-zinc-500 mb-3"
                  style={{ fontFamily: "var(--font-mono)" }}
                >
                  Quick Actions
                </h2>
                <div className="flex items-center gap-2 text-xs mb-3" style={{ fontFamily: "var(--font-mono)" }}>
                  <span className="text-zinc-500">Order:</span>
                  <span className="text-[var(--accent)]">{currentOrderId}</span>
                </div>
                <div className="flex gap-2">
                  <button onClick={fetchOrderDetails} className="btn text-xs flex-1">
                    Get Order Details
                  </button>
                </div>
              </section>
            )}
          </div>

          {/* Right Column - Logs */}
          <div className="lg:col-span-7">
            <div className="bg-zinc-900/50 border border-zinc-800 rounded-lg overflow-hidden sticky top-16">
              {/* Tabs */}
              <div className="flex border-b border-zinc-800">
                <button
                  onClick={() => setActiveTab("events")}
                  className={`flex-1 px-4 py-2.5 text-xs font-semibold tracking-widest uppercase transition-colors ${
                    activeTab === "events"
                      ? "text-[var(--accent)] border-b-2 border-[var(--accent)] bg-zinc-900/50"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                  style={{ fontFamily: "var(--font-mono)" }}
                >
                  Events ({events.length})
                </button>
                <button
                  onClick={() => setActiveTab("http")}
                  className={`flex-1 px-4 py-2.5 text-xs font-semibold tracking-widest uppercase transition-colors ${
                    activeTab === "http"
                      ? "text-[var(--accent)] border-b-2 border-[var(--accent)] bg-zinc-900/50"
                      : "text-zinc-500 hover:text-zinc-300"
                  }`}
                  style={{ fontFamily: "var(--font-mono)" }}
                >
                  HTTP Logs ({httpLogs.length})
                </button>
                <button
                  onClick={() => {
                    if (activeTab === "events") setEvents([]);
                    else {
                      setHttpLogs([]);
                      setExpandedLogs(new Set());
                    }
                  }}
                  className="px-4 py-2.5 text-xs text-zinc-600 hover:text-[var(--danger)] transition-colors"
                  style={{ fontFamily: "var(--font-mono)" }}
                >
                  Clear
                </button>
              </div>

              {/* Content */}
              <div className="h-[calc(100vh-140px)] overflow-y-auto">
                {activeTab === "events" ? (
                  <div className="divide-y divide-zinc-800/50">
                    {events.length === 0 ? (
                      <div className="text-center py-16 text-zinc-600 text-sm" style={{ fontFamily: "var(--font-mono)" }}>
                        No events yet. Load the SDK to get started.
                      </div>
                    ) : (
                      events.map((event) => (
                        <div key={event.id} className="px-4 py-3 hover:bg-zinc-800/20 transition-colors">
                          <div className="flex items-start gap-3">
                            <div
                              className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${
                                event.type === "success"
                                  ? "bg-[var(--accent)]"
                                  : event.type === "error"
                                  ? "bg-[var(--danger)]"
                                  : event.type === "warning"
                                  ? "bg-[var(--warning)]"
                                  : "bg-blue-400"
                              }`}
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-0.5">
                                <span
                                  className="text-xs text-zinc-500"
                                  style={{ fontFamily: "var(--font-mono)" }}
                                >
                                  {new Date(event.timestamp).toLocaleTimeString()}
                                </span>
                                <span
                                  className={`badge ${
                                    event.type === "success"
                                      ? "badge-success"
                                      : event.type === "error"
                                      ? "badge-error"
                                      : event.type === "warning"
                                      ? "badge-warning"
                                      : "badge-info"
                                  }`}
                                >
                                  {event.type}
                                </span>
                              </div>
                              <div className="text-sm text-zinc-300">{event.title}</div>
                              {event.data !== undefined && event.data !== null && (
                                <pre
                                  className="mt-2 text-xs text-zinc-500 overflow-x-auto max-h-60 overflow-y-auto bg-zinc-900/50 rounded p-2 border border-zinc-800/50"
                                  style={{ fontFamily: "var(--font-mono)" }}
                                >
                                  {JSON.stringify(event.data as object, null, 2)}
                                </pre>
                              )}
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-800/50">
                    {httpLogs.length === 0 ? (
                      <div className="text-center py-16 text-zinc-600 text-sm" style={{ fontFamily: "var(--font-mono)" }}>
                        No HTTP logs yet. Perform an action to see requests.
                      </div>
                    ) : (
                      httpLogs.map((log, idx) => (
                        <div key={idx} className="http-log">
                          <button
                            onClick={() => toggleLog(idx)}
                            className="w-full text-left px-4 py-3 hover:bg-zinc-800/20 transition-colors"
                          >
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="method">{log.method}</span>
                              <span className="url truncate max-w-md">{log.url}</span>
                              <span
                                className={
                                  log.responseStatus < 400 ? "status-ok" : "status-err"
                                }
                              >
                                {log.responseStatus}
                              </span>
                              <span className="duration">{log.durationMs}ms</span>
                              <span className="text-zinc-600 text-[10px]">
                                {new Date(log.timestamp).toLocaleTimeString()}
                              </span>
                              <span className="text-zinc-600 ml-auto">
                                {expandedLogs.has(idx) ? "▼" : "▶"}
                              </span>
                            </div>
                          </button>

                          {expandedLogs.has(idx) && (
                            <div className="px-4 pb-4 space-y-3">
                              {/* Request Headers */}
                              <div>
                                <div className="text-[10px] uppercase tracking-widest text-zinc-600 mb-1">
                                  Request Headers
                                </div>
                                <div className="bg-zinc-900/50 rounded p-2 border border-zinc-800/50">
                                  {Object.entries(log.requestHeaders).map(([k, v]) => (
                                    <div key={k} className="truncate">
                                      <span className="header-key">{k}:</span>{" "}
                                      <span className="header-val">{v}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              {/* Request Body */}
                              {log.requestBody && (
                                <div>
                                  <div className="text-[10px] uppercase tracking-widest text-zinc-600 mb-1">
                                    Request Body
                                  </div>
                                  <pre className="bg-zinc-900/50 rounded p-2 border border-zinc-800/50 overflow-x-auto max-h-48 overflow-y-auto text-zinc-400">
                                    {formatJson(log.requestBody)}
                                  </pre>
                                </div>
                              )}

                              {/* Response Headers */}
                              <div>
                                <div className="text-[10px] uppercase tracking-widest text-zinc-600 mb-1">
                                  Response Headers
                                </div>
                                <div className="bg-zinc-900/50 rounded p-2 border border-zinc-800/50 max-h-32 overflow-y-auto">
                                  {Object.entries(log.responseHeaders).map(([k, v]) => (
                                    <div key={k} className="truncate">
                                      <span className="header-key">{k}:</span>{" "}
                                      <span className="header-val">{v}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>

                              {/* Response Body */}
                              <div>
                                <div className="text-[10px] uppercase tracking-widest text-zinc-600 mb-1">
                                  Response Body
                                </div>
                                <pre className="bg-zinc-900/50 rounded p-2 border border-zinc-800/50 overflow-x-auto max-h-80 overflow-y-auto text-zinc-400">
                                  {formatJson(log.responseBody)}
                                </pre>
                              </div>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
