import { Booking, Product } from "@shared/api";

interface OrderTotalsBreakdownProps {
  booking: Booking;
  products: Product[];
}

const formatPeso = (amount: number) =>
  `₱${amount.toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function OrderTotalsBreakdown({ booking, products }: OrderTotalsBreakdownProps) {
  const total = (booking.booking_items ?? []).reduce((sum, item) => {
    const product = products.find((p) => p.id === item.product_id);
    return sum + parseFloat(product?.price || "0") * item.qty_ordered;
  }, 0);

  return (
    <div className="border-t border-border pt-4">
      <h3 className="text-sm font-semibold text-foreground mb-3">Order Totals</h3>
      <div className="flex justify-between text-sm">
        <span className="font-semibold text-foreground">Total</span>
        <span className="font-bold tabular-nums text-foreground">{formatPeso(total)}</span>
      </div>
    </div>
  );
}
