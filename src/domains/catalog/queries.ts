/**
 * Catalog read paths backed by the Shopify Storefront API.
 *
 * Catalog data is publicly cacheable per product, so callers may layer their
 * own CDN/Next cache on top. These helpers stay pure GraphQL.
 */

import { storefrontFetch } from "../../lib/shopify/storefront";
import { notFound } from "../../lib/errors";

const PRODUCT_FIELDS = /* GraphQL */ `
  fragment ProductFields on Product {
    id
    handle
    title
    description
    descriptionHtml
    productType
    vendor
    tags
    availableForSale
    totalInventory
    priceRange {
      minVariantPrice { amount currencyCode }
      maxVariantPrice { amount currencyCode }
    }
    featuredImage { url altText width height }
    images(first: 20) {
      edges { node { url altText width height } }
    }
    variants(first: 50) {
      edges {
        node {
          id
          title
          sku
          availableForSale
          quantityAvailable
          price { amount currencyCode }
          compareAtPrice { amount currencyCode }
          selectedOptions { name value }
        }
      }
    }
  }
`;

export type ProductSummary = {
  id: string;
  handle: string;
  title: string;
  priceMin: { amount: string; currencyCode: string };
  featuredImage: { url: string; altText: string | null } | null;
  availableForSale: boolean;
};

export type ProductDetail = {
  id: string;
  handle: string;
  title: string;
  description: string;
  descriptionHtml: string;
  productType: string;
  vendor: string;
  tags: string[];
  availableForSale: boolean;
  totalInventory: number | null;
  priceRange: {
    minVariantPrice: { amount: string; currencyCode: string };
    maxVariantPrice: { amount: string; currencyCode: string };
  };
  featuredImage: { url: string; altText: string | null; width: number; height: number } | null;
  images: Array<{ url: string; altText: string | null; width: number; height: number }>;
  variants: Array<{
    id: string;
    title: string;
    sku: string | null;
    availableForSale: boolean;
    quantityAvailable: number | null;
    price: { amount: string; currencyCode: string };
    compareAtPrice: { amount: string; currencyCode: string } | null;
    selectedOptions: Array<{ name: string; value: string }>;
  }>;
};

export async function listProducts(params: {
  first?: number;
  after?: string | null;
  query?: string | null;
  sortKey?: "TITLE" | "PRICE" | "BEST_SELLING" | "CREATED_AT" | "RELEVANCE";
  reverse?: boolean;
}): Promise<{
  products: ProductSummary[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}> {
  const QUERY = /* GraphQL */ `
    query Products(
      $first: Int!
      $after: String
      $query: String
      $sortKey: ProductSortKeys
      $reverse: Boolean
    ) {
      products(
        first: $first
        after: $after
        query: $query
        sortKey: $sortKey
        reverse: $reverse
      ) {
        pageInfo { hasNextPage endCursor }
        edges {
          node {
            id
            handle
            title
            availableForSale
            featuredImage { url altText }
            priceRange { minVariantPrice { amount currencyCode } }
          }
        }
      }
    }
  `;
  type Resp = {
    products: {
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
      edges: Array<{
        node: {
          id: string;
          handle: string;
          title: string;
          availableForSale: boolean;
          featuredImage: { url: string; altText: string | null } | null;
          priceRange: { minVariantPrice: { amount: string; currencyCode: string } };
        };
      }>;
    };
  };
  const data = await storefrontFetch<Resp>(QUERY, {
    first: Math.min(Math.max(params.first ?? 24, 1), 50),
    after: params.after ?? null,
    query: params.query ?? null,
    sortKey: params.sortKey ?? "BEST_SELLING",
    reverse: params.reverse ?? false,
  });
  return {
    products: data.products.edges.map((e) => ({
      id: e.node.id,
      handle: e.node.handle,
      title: e.node.title,
      availableForSale: e.node.availableForSale,
      featuredImage: e.node.featuredImage,
      priceMin: e.node.priceRange.minVariantPrice,
    })),
    pageInfo: data.products.pageInfo,
  };
}

export async function getProductByHandle(handle: string): Promise<ProductDetail> {
  const QUERY = /* GraphQL */ `
    ${PRODUCT_FIELDS}
    query ProductByHandle($handle: String!) {
      product(handle: $handle) { ...ProductFields }
    }
  `;
  type Resp = {
    product:
      | (Omit<ProductDetail, "images" | "variants"> & {
          images: { edges: Array<{ node: ProductDetail["images"][number] }> };
          variants: { edges: Array<{ node: ProductDetail["variants"][number] }> };
        })
      | null;
  };
  const data = await storefrontFetch<Resp>(QUERY, { handle });
  if (!data.product) throw notFound("Product not found");
  const p = data.product;
  return {
    ...p,
    images: p.images.edges.map((e) => e.node),
    variants: p.variants.edges.map((e) => e.node),
  };
}

export async function getCollectionByHandle(
  handle: string,
  opts: { first?: number; after?: string | null } = {},
): Promise<{
  id: string;
  handle: string;
  title: string;
  description: string;
  products: ProductSummary[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}> {
  const QUERY = /* GraphQL */ `
    query CollectionByHandle($handle: String!, $first: Int!, $after: String) {
      collection(handle: $handle) {
        id
        handle
        title
        description
        products(first: $first, after: $after) {
          pageInfo { hasNextPage endCursor }
          edges {
            node {
              id
              handle
              title
              availableForSale
              featuredImage { url altText }
              priceRange { minVariantPrice { amount currencyCode } }
            }
          }
        }
      }
    }
  `;
  type Resp = {
    collection: {
      id: string;
      handle: string;
      title: string;
      description: string;
      products: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        edges: Array<{
          node: {
            id: string;
            handle: string;
            title: string;
            availableForSale: boolean;
            featuredImage: { url: string; altText: string | null } | null;
            priceRange: { minVariantPrice: { amount: string; currencyCode: string } };
          };
        }>;
      };
    } | null;
  };
  const data = await storefrontFetch<Resp>(QUERY, {
    handle,
    first: Math.min(Math.max(opts.first ?? 24, 1), 50),
    after: opts.after ?? null,
  });
  if (!data.collection) throw notFound("Collection not found");
  return {
    id: data.collection.id,
    handle: data.collection.handle,
    title: data.collection.title,
    description: data.collection.description,
    products: data.collection.products.edges.map((e) => ({
      id: e.node.id,
      handle: e.node.handle,
      title: e.node.title,
      availableForSale: e.node.availableForSale,
      featuredImage: e.node.featuredImage,
      priceMin: e.node.priceRange.minVariantPrice,
    })),
    pageInfo: data.collection.products.pageInfo,
  };
}
