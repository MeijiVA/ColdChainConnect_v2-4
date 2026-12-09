import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { LoadingSpinner } from "@/components/LoadingSpinner";
import { useAutoRefresh } from "@/hooks/useAutoRefresh";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2, Send } from "lucide-react";
import { Customer, Product } from "@shared/api";
import { useAuth } from "../../hooks/useAuth";
import { describeCreditBlock, isCreditBlock, promptCreditOverride } from "@/lib/creditOverride";

interface BookingLineItem {
  id: string;
  product_id: string;
  product_name: string;
  qty_ordered: number;
}

export function MobileBooking() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<string>("");
  const [selectedProduct, setSelectedProduct] = useState<string>("");
  const [quantity, setQuantity] = useState<string>("1");
  const [lineItems, setLineItems] = useState<BookingLineItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const { token, logout } = useAuth();

  const fetchData = async () => {
    try {
      const [custRes, prodRes] = await Promise.all([
        fetch("/api/customers", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/products", { headers: { Authorization: `Bearer ${token}` } }),
      ]);

      if (!custRes.ok || !prodRes.ok) throw new Error("Failed to fetch data");

      const [custData, prodData] = await Promise.all([
        custRes.json(),
        prodRes.json(),
      ]);

      setCustomers(custData);
      setProducts(prodData);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error loading data");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (token) {
      fetchData();
    }
  }, [token]);
  useAutoRefresh(fetchData, { enabled: Boolean(token) });

  const addLineItem = () => {
    if (!selectedProduct || !quantity) {
      setError("Select product and enter quantity");
      return;
    }

    const product = products.find((p) => p.id === selectedProduct);
    if (!product) return;

    const newItem: BookingLineItem = {
      id: Math.random().toString(36),
      product_id: selectedProduct,
      product_name: product.name,
      qty_ordered: parseInt(quantity),
    };

    setLineItems([...lineItems, newItem]);
    setSelectedProduct("");
    setQuantity("1");
  };

  const removeLineItem = (id: string) => {
    setLineItems(lineItems.filter((item) => item.id !== id));
  };

  const submitBooking = async (override?: { reason: string }) => {
    if (!selectedCustomer || lineItems.length === 0) {
      setError("Select customer and add items");
      return;
    }

    setIsSending(true);
    setError(null);

    try {
      const response = await fetch("/api/bookings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          customer_id: selectedCustomer,
          items: lineItems.map((item) => ({
            product_id: item.product_id,
            qty_ordered: item.qty_ordered,
          })),
          ...(override && { ar_override: true, ar_override_reason: override.reason }),
        }),
      });

      if (response.status === 401) {
        setError("Session expired or account not found. Please log in again.");
        await logout();
        return;
      }
      if (response.status === 409) {
        const block: unknown = await response.json();
        if (isCreditBlock(block)) {
          const reason = override ? null : promptCreditOverride(block);
          if (reason) return await submitBooking({ reason });
          setError(describeCreditBlock(block));
          return;
        }
      }
      if (response.status === 400) {
        const body = (await response.json().catch(() => null)) as { code?: string; error?: string } | null;
        if (body?.code === "ORDER_BELOW_MINIMUM" && body.error) {
          setError(body.error);
          return;
        }
      }
      if (!response.ok) throw new Error("Failed to create booking");

      setSuccess(true);
      setSelectedCustomer("");
      setLineItems([]);
      setTimeout(() => setSuccess(false), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error creating booking");
    } finally {
      setIsSending(false);
    }
  };

  if (isLoading) return <LoadingSpinner />;

  const selectedCustomerName =
    customers.find((c) => c.id === selectedCustomer)?.store_name || "No customer";

  return (
    <div className="flex-1 flex flex-col p-4 md:p-6 gap-4 max-w-2xl mx-auto w-full">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-foreground">Create Order</h1>
          <p className="text-muted-foreground text-sm">Add products and submit booking</p>
        </div>
      </div>

      {error && (
        <Card className="p-4 bg-destructive-soft border-destructive/30">
          <p className="text-destructive text-sm whitespace-pre-line">{error}</p>
        </Card>
      )}

      {success && (
        <Card className="p-4 bg-success-soft border-success/30">
          <p className="text-success text-sm">✓ Booking created successfully!</p>
        </Card>
      )}

      {/* Customer Selection */}
      <Card className="p-4">
        <Label htmlFor="customer" className="text-sm font-semibold block mb-2">
          Select Customer
        </Label>
        <Select value={selectedCustomer} onValueChange={setSelectedCustomer}>
          <SelectTrigger id="customer">
            <SelectValue placeholder="Choose a customer store" />
          </SelectTrigger>
          <SelectContent>
            {customers.map((customer) => (
              <SelectItem key={customer.id} value={customer.id}>
                {customer.store_name} - {customer.location}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Card>

      {/* Current Selection */}
      {selectedCustomer && (
        <Card className="p-4 bg-info-soft border-link/30">
          <p className="text-sm">
            <span className="font-semibold">Store:</span> {selectedCustomerName}
          </p>
        </Card>
      )}

      {/* Add Items */}
      <Card className="p-4 border-2 border-dashed">
        <h3 className="font-semibold text-foreground mb-3 text-sm">Add Products</h3>

        <div className="space-y-3">
          <div>
            <Label htmlFor="product" className="text-xs font-semibold block mb-1">
              Product
            </Label>
            <Select value={selectedProduct} onValueChange={setSelectedProduct}>
              <SelectTrigger id="product">
                <SelectValue placeholder="Select product" />
              </SelectTrigger>
              <SelectContent>
                {products.map((product) => (
                  <SelectItem key={product.id} value={product.id}>
                    {product.name} - ₱{product.price}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label htmlFor="qty" className="text-xs font-semibold block mb-1">
              Quantity
            </Label>
            <Input
              id="qty"
              type="number"
              min="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="Enter quantity"
            />
          </div>

          <Button
            onClick={addLineItem}
            className="w-full gap-2"
            variant="outline"
          >
            <Plus className="w-4 h-4" />
            Add Product
          </Button>
        </div>
      </Card>

      {/* Line Items */}
      {lineItems.length > 0 && (
        <Card className="p-4">
          <h3 className="font-semibold text-foreground mb-3 text-sm">Order Items</h3>
          <div className="space-y-2">
            {lineItems.map((item, idx) => (
              <div
                key={item.id}
                className="flex justify-between items-center p-3 bg-muted rounded"
              >
                <div className="flex-1">
                  <p className="text-sm font-medium">{item.product_name}</p>
                  <p className="text-xs text-muted-foreground">Qty: {item.qty_ordered}</p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => removeLineItem(item.id)}
                  className="text-destructive"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            ))}
          </div>

          <div className="mt-4 pt-4 border-t">
            <p className="text-sm">
              <span className="font-semibold">Total Items:</span>{" "}
              {lineItems.reduce((sum, item) => sum + item.qty_ordered, 0)}
            </p>
          </div>
        </Card>
      )}

      {/* Submit */}
      {selectedCustomer && lineItems.length > 0 && (
        <Button
          onClick={() => submitBooking()}
          disabled={isSending}
          className="w-full gap-2 bg-success hover:bg-success"
          size="lg"
        >
          <Send className="w-4 h-4" />
          {isSending ? "Submitting..." : "Submit Booking"}
        </Button>
      )}
    </div>
  );
}
