/**
 * Supplier SKU mapping service.
 *
 * Maps a Shopify variant GID -> one or more supplier SKUs. The "is_primary"
 * supplier is used for new purchase orders; secondary suppliers exist as
 * failover sources.
 */

import { supabaseAdmin } from "../../lib/supabase";
import { conflict, notFound, internalError } from "../../lib/errors";

export type SupplierSku = {
  id: string;
  supplier_id: string;
  shopify_variant_gid: string;
  shopify_product_gid: string | null;
  supplier_sku: string;
  supplier_price: number;
  is_primary: boolean;
  status: "active" | "inactive" | "discontinued";
};

export async function listByVariant(variantGid: string): Promise<SupplierSku[]> {
  const { data, error } = await supabaseAdmin()
    .from("supplier_skus")
    .select(
      "id, supplier_id, shopify_variant_gid, shopify_product_gid, supplier_sku, supplier_price, is_primary, status",
    )
    .eq("shopify_variant_gid", variantGid)
    .order("is_primary", { ascending: false });
  if (error) throw internalError(error);
  return (data || []) as SupplierSku[];
}

export async function getPrimaryByVariant(
  variantGid: string,
): Promise<SupplierSku | null> {
  const { data, error } = await supabaseAdmin()
    .from("supplier_skus")
    .select(
      "id, supplier_id, shopify_variant_gid, shopify_product_gid, supplier_sku, supplier_price, is_primary, status",
    )
    .eq("shopify_variant_gid", variantGid)
    .eq("is_primary", true)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw internalError(error);
  return (data as SupplierSku | null) ?? null;
}

export async function createSupplierSku(input: {
  supplier_id: string;
  shopify_variant_gid: string;
  shopify_product_gid?: string;
  supplier_sku: string;
  supplier_price: number;
  is_primary: boolean;
  status?: "active" | "inactive" | "discontinued";
}): Promise<SupplierSku> {
  const client = supabaseAdmin();

  // Enforce "only one primary per variant" invariant transactionally.
  if (input.is_primary) {
    const { error: clrErr } = await client
      .from("supplier_skus")
      .update({ is_primary: false })
      .eq("shopify_variant_gid", input.shopify_variant_gid)
      .eq("is_primary", true);
    if (clrErr) throw internalError(clrErr);
  }

  const { data, error } = await client
    .from("supplier_skus")
    .insert({
      supplier_id: input.supplier_id,
      shopify_variant_gid: input.shopify_variant_gid,
      shopify_product_gid: input.shopify_product_gid ?? null,
      supplier_sku: input.supplier_sku,
      supplier_price: input.supplier_price,
      is_primary: input.is_primary,
      status: input.status ?? "active",
    })
    .select()
    .single();
  if (error) {
    // 23505 = unique_violation in Postgres.
    if ((error as { code?: string }).code === "23505") {
      throw conflict("Supplier SKU already exists for this variant");
    }
    throw internalError(error);
  }
  return data as SupplierSku;
}

export async function updateSupplierSku(
  id: string,
  patch: Partial<{
    supplier_sku: string;
    supplier_price: number;
    is_primary: boolean;
    status: "active" | "inactive" | "discontinued";
  }>,
): Promise<SupplierSku> {
  const client = supabaseAdmin();

  if (patch.is_primary === true) {
    // Find the variant first so we can clear other primaries.
    const { data: row, error: getErr } = await client
      .from("supplier_skus")
      .select("shopify_variant_gid")
      .eq("id", id)
      .maybeSingle();
    if (getErr) throw internalError(getErr);
    if (!row) throw notFound("Supplier SKU not found");
    const { error: clrErr } = await client
      .from("supplier_skus")
      .update({ is_primary: false })
      .eq("shopify_variant_gid", (row as { shopify_variant_gid: string }).shopify_variant_gid)
      .eq("is_primary", true)
      .neq("id", id);
    if (clrErr) throw internalError(clrErr);
  }

  const { data, error } = await client
    .from("supplier_skus")
    .update(patch)
    .eq("id", id)
    .select()
    .single();
  if (error) throw internalError(error);
  if (!data) throw notFound("Supplier SKU not found");
  return data as SupplierSku;
}

export async function deleteSupplierSku(id: string): Promise<void> {
  const { error } = await supabaseAdmin().from("supplier_skus").delete().eq("id", id);
  if (error) throw internalError(error);
}
