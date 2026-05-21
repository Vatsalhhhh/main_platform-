/**
 * Cart service — thin wrapper around Shopify Storefront Cart API.
 *
 * We rely on Shopify's Cart object as the source of truth (pricing,
 * discounts, availability). Our value-add: persist the cartId to a cookie,
 * snapshot for abandoned-cart recovery, and apply business rules around
 * line-item limits.
 */

import { cookies } from "next/headers";
import { storefrontFetch } from "../../lib/shopify/storefront";
import { badRequest, notFound } from "../../lib/errors";

const CART_COOKIE = "nt_cart_id";
const CART_COOKIE_MAX_AGE_SEC = 60 * 60 * 24 * 30; // 30 days

const MAX_QTY_PER_LINE = 50;

const CART_FIELDS = /* GraphQL */ `
  fragment CartFields on Cart {
    id
    checkoutUrl
    totalQuantity
    createdAt
    updatedAt
    cost {
      subtotalAmount { amount currencyCode }
      totalAmount { amount currencyCode }
      totalTaxAmount { amount currencyCode }
    }
    lines(first: 100) {
      edges {
        node {
          id
          quantity
          merchandise {
            ... on ProductVariant {
              id
              title
              sku
              price { amount currencyCode }
              image { url altText }
              product { id handle title featuredImage { url altText } }
            }
          }
          cost {
            totalAmount { amount currencyCode }
            subtotalAmount { amount currencyCode }
          }
        }
      }
    }
    buyerIdentity { email phone countryCode }
  }
`;

export type Cart = {
  id: string;
  checkoutUrl: string;
  totalQuantity: number;
  cost: {
    subtotalAmount: { amount: string; currencyCode: string };
    totalAmount: { amount: string; currencyCode: string };
    totalTaxAmount: { amount: string; currencyCode: string } | null;
  };
  lines: Array<{
    id: string;
    quantity: number;
    merchandise: {
      id: string;
      title: string;
      sku: string | null;
      price: { amount: string; currencyCode: string };
      image: { url: string; altText: string | null } | null;
      product: {
        id: string;
        handle: string;
        title: string;
        featuredImage: { url: string; altText: string | null } | null;
      };
    };
    cost: {
      totalAmount: { amount: string; currencyCode: string };
      subtotalAmount: { amount: string; currencyCode: string };
    };
  }>;
};

type CartResp = {
  cart: (Omit<Cart, "lines"> & {
    lines: { edges: Array<{ node: Cart["lines"][number] }> };
  }) | null;
};

function flattenCart(raw: NonNullable<CartResp["cart"]>): Cart {
  return { ...raw, lines: raw.lines.edges.map((e) => e.node) };
}

export async function getCartCookie(): Promise<string | null> {
  const jar = await cookies();
  return jar.get(CART_COOKIE)?.value || null;
}

async function setCartCookie(cartId: string): Promise<void> {
  const jar = await cookies();
  jar.set(CART_COOKIE, cartId, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: CART_COOKIE_MAX_AGE_SEC,
  });
}

export async function clearCartCookie(): Promise<void> {
  const jar = await cookies();
  jar.set(CART_COOKIE, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function getCart(): Promise<Cart | null> {
  const id = await getCartCookie();
  if (!id) return null;
  const QUERY = /* GraphQL */ `
    ${CART_FIELDS}
    query Cart($id: ID!) { cart(id: $id) { ...CartFields } }
  `;
  const data = await storefrontFetch<CartResp>(QUERY, { id });
  if (!data.cart) {
    // Stale cookie — clear it so the next call creates a fresh cart.
    await clearCartCookie();
    return null;
  }
  return flattenCart(data.cart);
}

export async function createCart(
  lines: Array<{ merchandiseId: string; quantity: number }>,
  buyerIdentity?: { email?: string; countryCode?: string },
): Promise<Cart> {
  validateLines(lines);
  const MUT = /* GraphQL */ `
    ${CART_FIELDS}
    mutation CartCreate($input: CartInput!) {
      cartCreate(input: $input) {
        cart { ...CartFields }
        userErrors { field message }
      }
    }
  `;
  type Resp = {
    cartCreate: {
      cart: CartResp["cart"];
      userErrors: Array<{ field: string[] | null; message: string }>;
    };
  };
  const data = await storefrontFetch<Resp>(MUT, {
    input: { lines, buyerIdentity },
  });
  if (data.cartCreate.userErrors.length > 0 || !data.cartCreate.cart) {
    throw badRequest("Unable to create cart", { issues: data.cartCreate.userErrors });
  }
  await setCartCookie(data.cartCreate.cart.id);
  return flattenCart(data.cartCreate.cart);
}

export async function addLines(
  lines: Array<{ merchandiseId: string; quantity: number }>,
): Promise<Cart> {
  validateLines(lines);
  const id = await getCartCookie();
  if (!id) return createCart(lines);
  const MUT = /* GraphQL */ `
    ${CART_FIELDS}
    mutation CartLinesAdd($cartId: ID!, $lines: [CartLineInput!]!) {
      cartLinesAdd(cartId: $cartId, lines: $lines) {
        cart { ...CartFields }
        userErrors { field message }
      }
    }
  `;
  type Resp = {
    cartLinesAdd: {
      cart: CartResp["cart"];
      userErrors: Array<{ field: string[] | null; message: string }>;
    };
  };
  const data = await storefrontFetch<Resp>(MUT, { cartId: id, lines });
  if (data.cartLinesAdd.userErrors.length > 0 || !data.cartLinesAdd.cart) {
    throw badRequest("Unable to add to cart", { issues: data.cartLinesAdd.userErrors });
  }
  return flattenCart(data.cartLinesAdd.cart);
}

export async function updateLines(
  lines: Array<{ id: string; quantity: number }>,
): Promise<Cart> {
  if (lines.length === 0) throw badRequest("No line updates provided");
  for (const l of lines) {
    if (l.quantity < 0) throw badRequest("Quantity must be >= 0");
    if (l.quantity > MAX_QTY_PER_LINE) {
      throw badRequest(`Quantity per line may not exceed ${MAX_QTY_PER_LINE}`);
    }
  }
  const id = await getCartCookie();
  if (!id) throw notFound("No active cart");
  const MUT = /* GraphQL */ `
    ${CART_FIELDS}
    mutation CartLinesUpdate($cartId: ID!, $lines: [CartLineUpdateInput!]!) {
      cartLinesUpdate(cartId: $cartId, lines: $lines) {
        cart { ...CartFields }
        userErrors { field message }
      }
    }
  `;
  type Resp = {
    cartLinesUpdate: {
      cart: CartResp["cart"];
      userErrors: Array<{ field: string[] | null; message: string }>;
    };
  };
  const data = await storefrontFetch<Resp>(MUT, { cartId: id, lines });
  if (data.cartLinesUpdate.userErrors.length > 0 || !data.cartLinesUpdate.cart) {
    throw badRequest("Unable to update cart", { issues: data.cartLinesUpdate.userErrors });
  }
  return flattenCart(data.cartLinesUpdate.cart);
}

export async function removeLines(lineIds: string[]): Promise<Cart> {
  if (lineIds.length === 0) throw badRequest("No line ids provided");
  const id = await getCartCookie();
  if (!id) throw notFound("No active cart");
  const MUT = /* GraphQL */ `
    ${CART_FIELDS}
    mutation CartLinesRemove($cartId: ID!, $lineIds: [ID!]!) {
      cartLinesRemove(cartId: $cartId, lineIds: $lineIds) {
        cart { ...CartFields }
        userErrors { field message }
      }
    }
  `;
  type Resp = {
    cartLinesRemove: {
      cart: CartResp["cart"];
      userErrors: Array<{ field: string[] | null; message: string }>;
    };
  };
  const data = await storefrontFetch<Resp>(MUT, { cartId: id, lineIds });
  if (data.cartLinesRemove.userErrors.length > 0 || !data.cartLinesRemove.cart) {
    throw badRequest("Unable to remove items", { issues: data.cartLinesRemove.userErrors });
  }
  return flattenCart(data.cartLinesRemove.cart);
}

export async function applyDiscountCodes(codes: string[]): Promise<Cart> {
  const id = await getCartCookie();
  if (!id) throw notFound("No active cart");
  // Discount codes are user-supplied strings — Shopify validates them
  // server-side. We still sanity-cap length.
  for (const c of codes) {
    if (typeof c !== "string" || c.length === 0 || c.length > 64) {
      throw badRequest("Invalid discount code");
    }
  }
  const MUT = /* GraphQL */ `
    ${CART_FIELDS}
    mutation CartDiscountUpdate($cartId: ID!, $codes: [String!]!) {
      cartDiscountCodesUpdate(cartId: $cartId, discountCodes: $codes) {
        cart { ...CartFields }
        userErrors { field message }
      }
    }
  `;
  type Resp = {
    cartDiscountCodesUpdate: {
      cart: CartResp["cart"];
      userErrors: Array<{ field: string[] | null; message: string }>;
    };
  };
  const data = await storefrontFetch<Resp>(MUT, { cartId: id, codes });
  if (
    data.cartDiscountCodesUpdate.userErrors.length > 0 ||
    !data.cartDiscountCodesUpdate.cart
  ) {
    throw badRequest("Unable to apply discount", {
      issues: data.cartDiscountCodesUpdate.userErrors,
    });
  }
  return flattenCart(data.cartDiscountCodesUpdate.cart);
}

function validateLines(lines: Array<{ merchandiseId: string; quantity: number }>) {
  if (!Array.isArray(lines) || lines.length === 0) {
    throw badRequest("At least one line item is required");
  }
  for (const l of lines) {
    if (!l.merchandiseId || typeof l.merchandiseId !== "string") {
      throw badRequest("merchandiseId is required");
    }
    if (!Number.isInteger(l.quantity) || l.quantity <= 0) {
      throw badRequest("quantity must be a positive integer");
    }
    if (l.quantity > MAX_QTY_PER_LINE) {
      throw badRequest(`Quantity per line may not exceed ${MAX_QTY_PER_LINE}`);
    }
  }
}
