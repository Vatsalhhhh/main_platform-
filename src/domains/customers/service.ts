/**
 * Customer account service — wraps Shopify Storefront customer queries.
 *
 * All operations require an authenticated customer (see lib/auth.ts).
 */

import { storefrontFetch } from "../../lib/shopify/storefront";
import { badRequest } from "../../lib/errors";

export type CustomerProfile = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  acceptsMarketing: boolean;
  createdAt: string;
  defaultAddress: CustomerAddress | null;
  addresses: CustomerAddress[];
};

export type CustomerAddress = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  province: string | null;
  provinceCode: string | null;
  country: string | null;
  countryCodeV2: string | null;
  zip: string | null;
  phone: string | null;
};

export type OrderSummary = {
  id: string;
  orderNumber: number;
  processedAt: string;
  financialStatus: string | null;
  fulfillmentStatus: string | null;
  totalPrice: { amount: string; currencyCode: string };
  statusUrl: string;
};

const ADDRESS_FIELDS = /* GraphQL */ `
  fragment AddressFields on MailingAddress {
    id
    firstName
    lastName
    address1
    address2
    city
    province
    provinceCode
    country
    countryCodeV2
    zip
    phone
  }
`;

export async function getProfile(token: string): Promise<CustomerProfile> {
  const QUERY = /* GraphQL */ `
    ${ADDRESS_FIELDS}
    query CustomerProfile($customerAccessToken: String!) {
      customer(customerAccessToken: $customerAccessToken) {
        id
        email
        firstName
        lastName
        phone
        acceptsMarketing
        createdAt
        defaultAddress { ...AddressFields }
        addresses(first: 20) { edges { node { ...AddressFields } } }
      }
    }
  `;
  type Resp = {
    customer:
      | (Omit<CustomerProfile, "addresses"> & {
          addresses: { edges: Array<{ node: CustomerAddress }> };
        })
      | null;
  };
  const data = await storefrontFetch<Resp>(QUERY, { customerAccessToken: token });
  if (!data.customer) throw badRequest("Customer not found");
  return {
    ...data.customer,
    addresses: data.customer.addresses.edges.map((e) => e.node),
  };
}

export async function listOrders(
  token: string,
  opts: { first?: number; after?: string | null } = {},
): Promise<{
  orders: OrderSummary[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}> {
  const QUERY = /* GraphQL */ `
    query CustomerOrders($customerAccessToken: String!, $first: Int!, $after: String) {
      customer(customerAccessToken: $customerAccessToken) {
        orders(first: $first, after: $after, sortKey: PROCESSED_AT, reverse: true) {
          pageInfo { hasNextPage endCursor }
          edges {
            node {
              id
              orderNumber
              processedAt
              financialStatus
              fulfillmentStatus
              statusUrl
              totalPrice { amount currencyCode }
            }
          }
        }
      }
    }
  `;
  type Resp = {
    customer: {
      orders: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        edges: Array<{ node: OrderSummary }>;
      };
    } | null;
  };
  const data = await storefrontFetch<Resp>(QUERY, {
    customerAccessToken: token,
    first: Math.min(Math.max(opts.first ?? 20, 1), 50),
    after: opts.after ?? null,
  });
  if (!data.customer) return { orders: [], pageInfo: { hasNextPage: false, endCursor: null } };
  return {
    orders: data.customer.orders.edges.map((e) => e.node),
    pageInfo: data.customer.orders.pageInfo,
  };
}

export async function createAddress(
  token: string,
  address: Omit<CustomerAddress, "id" | "country" | "province">,
): Promise<CustomerAddress> {
  const MUT = /* GraphQL */ `
    ${ADDRESS_FIELDS}
    mutation CustomerAddressCreate(
      $customerAccessToken: String!
      $address: MailingAddressInput!
    ) {
      customerAddressCreate(
        customerAccessToken: $customerAccessToken
        address: $address
      ) {
        customerAddress { ...AddressFields }
        customerUserErrors { field message }
      }
    }
  `;
  type Resp = {
    customerAddressCreate: {
      customerAddress: CustomerAddress | null;
      customerUserErrors: Array<{ field: string[] | null; message: string }>;
    };
  };
  const data = await storefrontFetch<Resp>(MUT, {
    customerAccessToken: token,
    address,
  });
  if (
    !data.customerAddressCreate.customerAddress ||
    data.customerAddressCreate.customerUserErrors.length > 0
  ) {
    throw badRequest("Unable to create address", {
      issues: data.customerAddressCreate.customerUserErrors,
    });
  }
  return data.customerAddressCreate.customerAddress;
}

export async function updateProfile(
  token: string,
  patch: { firstName?: string; lastName?: string; phone?: string; acceptsMarketing?: boolean },
): Promise<CustomerProfile> {
  const MUT = /* GraphQL */ `
    mutation CustomerUpdate(
      $customerAccessToken: String!
      $customer: CustomerUpdateInput!
    ) {
      customerUpdate(customerAccessToken: $customerAccessToken, customer: $customer) {
        customer { id }
        customerUserErrors { field message }
      }
    }
  `;
  type Resp = {
    customerUpdate: {
      customer: { id: string } | null;
      customerUserErrors: Array<{ field: string[] | null; message: string }>;
    };
  };
  const data = await storefrontFetch<Resp>(MUT, {
    customerAccessToken: token,
    customer: patch,
  });
  if (data.customerUpdate.customerUserErrors.length > 0) {
    throw badRequest("Unable to update profile", {
      issues: data.customerUpdate.customerUserErrors,
    });
  }
  return getProfile(token);
}
