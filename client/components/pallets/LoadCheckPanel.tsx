import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type Counts = Record<string, number>;
type Override = { by: string; reason: string; at: string; counts: Counts };
interface LoadCheck {
  ordered: Counts;
  gate_out?: Counts | null;
  gate_out_at?: string | null;
  gate_out_override?: Override | null;
  delivered?: Counts | null;
  delivery_override?: Override | null;
}
type Stage = "gate_out" | "delivery";

const sameCounts = (a: Counts, b: Counts) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) => (a[key] ?? 0) === (b[key] ?? 0));

/**
 * Zero-trust load check for one order (server/routes/load-check.ts): staff type the units actually loaded
 * at gate-out, and an admin approves any mismatch (gate-out or driver delivery count) with a reason.
 */
export function LoadCheckPanel({ orderId, token, isAdmin, getProductName }: {
  orderId: string;
  token: string | null;
  isAdmin: boolean;
  getProductName: (productId: string) => string;
}) {
  const [check, setCheck] = useState<LoadCheck | null>(null);
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };

  const load = async () => {
    const res = await fetch(`/api/orders/${orderId}/load-check`, { headers });
    if (res.ok) setCheck(await res.json());
  };
  useEffect(() => { setCounted({}); setReason(""); setError(null); void load(); }, [orderId]);

  const post = async (path: string, body: unknown, success: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/${path}`, { method: "POST", headers, body: JSON.stringify(body) });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) setError(result.error ?? "Could not save.");
      else toast.success(success);
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!check) return null;
  const products = Object.keys(check.ordered);
  const countsIncomplete = products.some((id) => !/^\d+$/.test(counted[id] ?? ""));
  const gateOutCounts = Object.fromEntries(products.map((id) => [id, Number(counted[id])] as const).filter(([, qty]) => qty > 0));

  // A stage needs approval when its count differs and no approval covers exactly that count.
  const pending: Stage[] = [];
  if (check.gate_out && !sameCounts(check.ordered, check.gate_out) && !(check.gate_out_override && sameCounts(check.gate_out_override.counts, check.gate_out))) pending.push("gate_out");
  if (check.gate_out && check.delivered && !sameCounts(check.gate_out, check.delivered) && !(check.delivery_override && sameCounts(check.delivery_override.counts, check.delivered))) pending.push("delivery");

  const allProducts = [...new Set([...products, ...Object.keys(check.gate_out ?? {}), ...Object.keys(check.delivered ?? {})])];

  return (
    <section className="space-y-4 rounded-lg border border-border bg-card p-4" aria-label="Load check">
      <h2 className="text-sm font-semibold">Load check</h2>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="font-normal">Product</th><th className="text-right font-normal">Ordered</th>
            <th className="text-right font-normal">Gate-out</th><th className="text-right font-normal">Delivered</th>
          </tr>
        </thead>
        <tbody>
          {allProducts.map((id) => (
            <tr key={id}>
              <td>{getProductName(id)}</td>
              <td className="text-right">{check.ordered[id] ?? 0}</td>
              <td className="text-right">{check.gate_out ? check.gate_out[id] ?? 0 : "—"}</td>
              <td className="text-right">{check.delivered ? check.delivered[id] ?? 0 : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {pending.map((stage) => (
        <p key={stage} role="alert" className="rounded-lg border border-warning/30 bg-warning-soft p-3 text-xs text-warning">
          {stage === "gate_out" ? "Gate-out count does not match the order. Shipping is blocked until an admin approves it." : "Driver's delivered count does not match the gate-out count. Confirmation is blocked until an admin approves it."}
        </p>
      ))}

      <form
        className="space-y-2"
        onSubmit={(event) => { event.preventDefault(); void post("gate-out", { counts: gateOutCounts }, "Gate-out count saved"); }}
      >
        <p className="text-xs font-semibold">Gate-out count (units counted on the truck)</p>
        {products.map((id) => (
          <label key={id} className="flex items-center justify-between gap-3 text-sm">
            <span>{getProductName(id)}</span>
            <Input type="number" inputMode="numeric" min="0" step="1" required value={counted[id] ?? ""} onChange={(event) => setCounted((current) => ({ ...current, [id]: event.target.value }))} aria-label={`Units of ${getProductName(id)} loaded`} className="w-24" />
          </label>
        ))}
        <Button type="submit" disabled={busy || countsIncomplete}>Record gate-out count</Button>
      </form>

      {isAdmin && pending.length > 0 && (
        <div className="space-y-2">
          <label className="block text-xs font-semibold">
            Reason for approving the mismatch
            <Textarea value={reason} onChange={(event) => setReason(event.target.value)} rows={2} className="mt-1" />
          </label>
          {pending.map((stage) => (
            <Button key={stage} type="button" variant="outline" disabled={busy || !reason.trim()} onClick={() => void post("load-override", { stage, reason: reason.trim() }, "Mismatch approved")}>
              Approve {stage === "gate_out" ? "gate-out" : "delivery"} count
            </Button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red">{error}</p>}
    </section>
  );
}
