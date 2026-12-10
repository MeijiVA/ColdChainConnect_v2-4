import { toast } from "sonner";
import { useState } from "react";
import { Package, Plus, Trash2 } from "lucide-react";
import { Invoice, Customer, Product } from "@shared/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/useAuth";

type ReturnType = "good" | "damaged";

function invoiceCustomerId(invoice: Invoice, customers: Customer[]) {
  if (invoice.booking?.customer_id) return invoice.booking.customer_id;
  return customers.find((c) => c.store_name === invoice.customer_name)?.id ?? "";
}

export function LogReturnForm({
  invoices, customers, products, token, onSaved, onCancel,
}: {
  invoices: Invoice[]; customers: Customer[]; products: Product[];
  token: string; onSaved: () => void; onCancel: () => void;
}) {
  const [customerId, setCustomerId] = useState("");
  const [invoiceId, setInvoiceId] = useState("");
  const [items, setItems] = useState([{ product_id: "", qty_returned: 1 }]);
  const [returnType, setReturnType] = useState<ReturnType>("good");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  // Set when the server says the 72-hour window has passed; only an admin may then override, with a reason.
  const [windowExpired, setWindowExpired] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const isAdmin = useAuth().user?.role === "admin";

  const customerInvoices = customerId
    ? invoices.filter((inv) => invoiceCustomerId(inv, customers) === customerId)
    : [];

  const invoiceProducts = invoiceId
    ? Array.from(new Map((invoices.find((i) => i.id === invoiceId)?.invoice_items ?? []).map((item) => [
        item.product_id,
        { id: item.product_id, name: item.product_name, ordered: item.qty_ordered },
      ])).values())
    : [];
  const orderedQty = (productId: string) => invoiceProducts.find((product) => product.id === productId)?.ordered;
  const overOrdered = (item: { product_id: string; qty_returned: number }) => {
    const ordered = orderedQty(item.product_id);
    return ordered !== undefined && item.qty_returned > ordered;
  };

  const handleCustomerChange = (id: string) => {
    setCustomerId(id);
    setInvoiceId("");
    setItems([{ product_id: "", qty_returned: 1 }]);
  };

  const handleInvoiceChange = (id: string) => {
    setInvoiceId(id);
    setItems([{ product_id: "", qty_returned: 1 }]);
  };

  const reset = () => {
    setCustomerId("");
    setInvoiceId("");
    setItems([{ product_id: "", qty_returned: 1 }]);
    setReturnType("good");
    setReason("");
    setWindowExpired(false);
    setOverrideReason("");
  };

  const handleSave = async (override = false) => {
    if (!customerId || !invoiceId || items.some((item) => !item.product_id || !Number.isInteger(item.qty_returned) || item.qty_returned < 1)) {
      toast.error("Select a product and enter a valid quantity for every item.");
      return;
    }
    if (items.some(overOrdered)) {
      toast.error("A returned quantity is more than was ordered.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/agent-returns", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          invoice_id: invoiceId,
          customer_id: customerId,
          items,
          return_type: returnType,
          reason,
          ...(override ? { override_late_return: true, override_reason: overrideReason.trim() } : {}),
        }),
      });
      if (!res.ok) {
        const result = await res.json().catch(() => ({}));
        if (result.code === "RETURN_WINDOW_EXPIRED") setWindowExpired(true);
        throw new Error(result.error ?? `Request failed (${res.status})`);
      }
      reset();
      onSaved();
    } catch (err) {
      toast.error("Failed to create return: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setSaving(false);
    }
  };

  const returnTypeOptions = [
    { value: "good", label: "Good Condition", desc: "Stock restored to inventory", Icon: Package, iconClass: "text-green" },
    { value: "damaged", label: "Damaged / Spoiled", desc: "Written off — no restock", Icon: Trash2, iconClass: "text-red" },
  ] as const;

  return (
    <>
      <div className="p-5 space-y-4 flex-1 overflow-y-auto">
        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">Customer *</label>
          <Select value={customerId} onValueChange={handleCustomerChange}>
            <SelectTrigger aria-label="Select customer">
              <SelectValue placeholder="Select customer…" />
            </SelectTrigger>
            <SelectContent>
              {customers.map((customer) => (
                <SelectItem key={customer.id} value={customer.id}>
                  {customer.store_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">Order / Invoice *</label>
          <Select value={invoiceId} onValueChange={handleInvoiceChange} disabled={!customerId}>
            <SelectTrigger aria-label="Select order or invoice">
              <SelectValue placeholder={customerId ? "Select order…" : "Select a customer first"} />
            </SelectTrigger>
            <SelectContent>
              {customerInvoices.map((invoice) => (
                <SelectItem key={invoice.id} value={invoice.id}>
                  {invoice.receipt_number || invoice.id.slice(0, 8).toUpperCase()}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {customerId && customerInvoices.length === 0 && (
            <p className="page-subtitle">No orders found for this customer.</p>
          )}
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <label className="block text-xs font-semibold text-foreground">Returned Items *</label>
            <Button
              type="button"
              onClick={() => setItems((current) => [...current, { product_id: "", qty_returned: 1 }])}
              disabled={!invoiceId || items.length >= invoiceProducts.length}
              variant="link" className="h-auto p-0"
            >
              <Plus size={14} /> Add item
            </Button>
          </div>
          {items.map((item, index) => {
            const selectedElsewhere = new Set(items.filter((_, itemIndex) => itemIndex !== index).map((entry) => entry.product_id));
            return (
              <div key={index} className="grid grid-cols-[minmax(0,1fr)_6rem_auto] gap-2 items-end">
                <div>
                  <label className="block text-xs text-muted-foreground mb-1">Product</label>
                  <Select
                    value={item.product_id}
                    onValueChange={(productId) => setItems((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, product_id: productId } : entry))}
                    disabled={!invoiceId}
                  >
                    <SelectTrigger aria-label={`Product for returned item ${index + 1}`}>
                      <SelectValue placeholder={invoiceId ? "Select product…" : "Select an order first"} />
                    </SelectTrigger>
                    <SelectContent>
                      {invoiceProducts.filter((product) => !selectedElsewhere.has(product.id) || product.id === item.product_id).map((product) => (
                        <SelectItem key={product.id} value={product.id}>{product.name} (ordered {product.ordered})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <label className="block text-xs text-muted-foreground mb-1">Quantity</label>
                  <Input
                    type="number"
                    min={1}
                    max={orderedQty(item.product_id)}
                    step={1}
                    aria-invalid={overOrdered(item) || undefined}
                    value={item.qty_returned}
                    onChange={(e) => setItems((current) => current.map((entry, itemIndex) => itemIndex === index ? { ...entry, qty_returned: Number(e.target.value) } : entry))}
                  />
                  {overOrdered(item) && (
                    <p role="alert" className="mt-1 text-xs text-red">Only {orderedQty(item.product_id)} ordered</p>
                  )}
                </div>
                <Button
                  type="button"
                  onClick={() => setItems((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                  disabled={items.length === 1}
                  aria-label="Remove item" variant="ghost" size="icon" className="h-10 w-10 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-30">
                  <Trash2 size={16} />
                </Button>
              </div>
            );
          })}
        </div>

        <div>
          <label className="block text-xs font-semibold text-foreground mb-2">Return Type *</label>
          <div className="grid grid-cols-2 gap-2">
            {returnTypeOptions.map((opt) => (
              <label key={opt.value}
                className={`flex flex-col gap-1 p-3 border-2 rounded-lg cursor-pointer transition bg-card ${
                  returnType === opt.value ? "border-accent-2 bg-accent-2/5" : "border-border"
                }`}>
                <Input type="radio" className="sr-only" checked={returnType === opt.value} onChange={() => setReturnType(opt.value)} />
                <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <opt.Icon size={14} className={opt.iconClass} /> {opt.label}
                </span>
                <span className="text-xs text-muted-foreground">{opt.desc}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="logreturnform-reason-notes" className="block text-xs font-semibold text-foreground mb-1">Reason / Notes</label>
          <Textarea id="logreturnform-reason-notes" value={reason} onChange={(e) => setReason(e.target.value)} rows={2}
            placeholder="Describe why the goods are being returned…"
            className="min-h-16 resize-none" />
        </div>

        {windowExpired && isAdmin && (
          <div className="rounded-lg border border-warning/30 bg-warning-soft p-3 space-y-2">
            <label htmlFor="logreturnform-override-reason" className="block text-xs font-semibold text-warning">
              The 72-hour return window has passed. Admin override reason *
            </label>
            <Textarea id="logreturnform-override-reason" value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} rows={2} className="min-h-16 resize-none" />
            <Button type="button" variant="outline" onClick={() => void handleSave(true)} disabled={saving || !overrideReason.trim()}>
              Submit with admin override
            </Button>
          </div>
        )}
      </div>

      <div className="flex justify-end gap-2 p-5 border-t border-border flex-shrink-0">
        <Button type="button" variant="ghost" onClick={() => { reset(); onCancel(); }}>Cancel</Button>
        <Button type="button" onClick={() => void handleSave()} disabled={!customerId || !invoiceId || items.some((item) => !item.product_id || !Number.isInteger(item.qty_returned) || item.qty_returned < 1 || overOrdered(item)) || saving}>
          {saving ? "Saving…" : "Log Return"}
        </Button>
      </div>
    </>
  );
}
