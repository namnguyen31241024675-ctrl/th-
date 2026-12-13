// Tồn vật lý là stock_quantity. Giữ tạm và cam kết được suy ra từ đơn COD.
const availabilityJoin = `
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(i.quantity), 0)::int AS occupied
    FROM cod_order_items i
    JOIN cod_orders o ON o.id = i.order_id
    WHERE i.variant_id = pv.id
      AND o.stock_issued_at IS NULL
      AND (o.status IN ('confirmed','preparing')
        OR (o.status IN ('pending','awaiting_payment') AND o.expires_at > now()))
  ) cod_stock ON TRUE
`;
const availableStock = "GREATEST(pv.stock_quantity - cod_stock.occupied, 0)";

module.exports = { availabilityJoin, availableStock };
