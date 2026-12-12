import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { FleetSettings } from "@shared/api";

export function OrderSettingsModal({ token, onClose }: { token: string; onClose: () => void }) {
  const [minKg, setMinKg] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const parsed = Number(minKg);
  const valid = minKg.trim() !== "" && Number.isFinite(parsed) && parsed >= 0;
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };

  useEffect(() => {
    fetch("/api/fleet-settings", { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((settings: FleetSettings | null) => {
        if (settings) setMinKg(String(settings.min_order_kg));
        setLoaded(true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/fleet-settings", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ min_order_kg: parsed }),
      });
      if (!res.ok) throw new Error(await res.text());
      toast.success("Order settings saved");
      onClose();
    } catch (err) {
      toast.error("Failed to save order settings: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex-1 flex flex-col gap-6 p-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Order Settings</h1>
          <p className="page-subtitle">Control what customers need to order before they can complete it</p>
        </div>
      </div>
      <div className="max-w-2xl w-full bg-card rounded-xl border border-border p-5 space-y-4">
        <div>
          <label className="mb-1 block text-xs font-semibold text-foreground">Minimum order weight (kg)</label>
          <Input
            type="number"
            min={0}
            value={minKg}
            disabled={!loaded}
            onChange={(e) => setMinKg(e.target.value)}
            className="w-full"
          />
          <p className="mt-1 text-xs text-muted-foreground">
            Orders below this total weight can't be completed. Set to 0 for no minimum. There is no limit on the number of pallets.
          </p>
        </div>
        <div className="flex justify-end gap-2 pt-4 border-t border-border">
          <Button onClick={onClose} variant="outline">Cancel</Button>
          <Button onClick={handleSave} disabled={!valid || saving}>{saving ? "Saving…" : "Save"}</Button>
        </div>
      </div>
    </div>
  );
}
