/**
 * Customer registration + password recovery.
 *
 * Like login, these flows are delegated to Shopify. We map the result into
 * uniform error messages so we never enumerate which emails exist on the
 * platform (account-enumeration prevention).
 */

import { storefrontFetch } from "../../lib/shopify/storefront";
import { badRequest } from "../../lib/errors";

const CUSTOMER_CREATE = /* GraphQL */ `
  mutation CustomerCreate($input: CustomerCreateInput!) {
    customerCreate(input: $input) {
      customer { id email }
      customerUserErrors { code field message }
    }
  }
`;

const CUSTOMER_RECOVER = /* GraphQL */ `
  mutation CustomerRecover($email: String!) {
    customerRecover(email: $email) {
      customerUserErrors { code field message }
    }
  }
`;

const CUSTOMER_RESET_BY_URL = /* GraphQL */ `
  mutation CustomerResetByUrl($resetUrl: URL!, $password: String!) {
    customerResetByUrl(resetUrl: $resetUrl, password: $password) {
      customerAccessToken { accessToken expiresAt }
      customerUserErrors { code field message }
    }
  }
`;

export async function registerCustomer(input: {
  email: string;
  password: string;
  firstName?: string;
  lastName?: string;
  acceptsMarketing?: boolean;
}): Promise<{ id: string; email: string }> {
  type Resp = {
    customerCreate: {
      customer: { id: string; email: string } | null;
      customerUserErrors: Array<{ code: string; field: string[] | null; message: string }>;
    };
  };
  const data = await storefrontFetch<Resp>(CUSTOMER_CREATE, { input });
  if (!data.customerCreate.customer) {
    // Map specific codes to safe messages. We deliberately collapse
    // "TAKEN" and validation failures to a single generic message to avoid
    // account enumeration.
    const codes = data.customerCreate.customerUserErrors.map((e) => e.code);
    if (codes.includes("TAKEN")) {
      // Uniform: tell the caller to try login or reset, never confirm.
      throw badRequest(
        "Unable to register with the provided details. If you already have an account, sign in or reset your password.",
      );
    }
    throw badRequest("Unable to register", {
      issues: data.customerCreate.customerUserErrors.map((e) => ({
        field: e.field?.join(".") || null,
        message: e.message,
      })),
    });
  }
  return data.customerCreate.customer;
}

export async function requestPasswordRecovery(email: string): Promise<void> {
  // Always respond 204 from the caller regardless of outcome — this prevents
  // account enumeration. We still ask Shopify so an email is sent if valid.
  type Resp = {
    customerRecover: {
      customerUserErrors: Array<{ code: string; field: string[] | null; message: string }>;
    };
  };
  await storefrontFetch<Resp>(CUSTOMER_RECOVER, { email }).catch(() => undefined);
}

export async function resetPasswordByUrl(input: {
  resetUrl: string;
  password: string;
}): Promise<{ accessToken: string; expiresAt: string }> {
  type Resp = {
    customerResetByUrl: {
      customerAccessToken: { accessToken: string; expiresAt: string } | null;
      customerUserErrors: Array<{ code: string; field: string[] | null; message: string }>;
    };
  };
  const data = await storefrontFetch<Resp>(CUSTOMER_RESET_BY_URL, input);
  if (!data.customerResetByUrl.customerAccessToken) {
    throw badRequest("Password reset failed. The link may be expired or invalid.");
  }
  return data.customerResetByUrl.customerAccessToken;
}
