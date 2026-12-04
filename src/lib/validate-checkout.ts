import { EMAIL_RE } from "./validate-register";

export type CheckoutCustomerData = {
  name: string;
  email: string;
  phone: string;
  city: string;
  address: string;
  notes: string;
};

export type CheckoutData = {
  customer: CheckoutCustomerData;
  notes: string;
  promoCode: string | null;
  paymentMethod: string;
  paymentRef: string;
  idempotencyKey: string | null;
};

export type ValidateCheckoutResult =
  | { ok: true; data: CheckoutData }
  | { ok: false; error: string };

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function validateCheckout(input: unknown): ValidateCheckoutResult {
  const body = record(input);
  const rawCustomer = record(body.customer);
  const customer: CheckoutCustomerData = {
    name: text(rawCustomer.name),
    email: text(rawCustomer.email).toLowerCase(),
    phone: text(rawCustomer.phone),
    city: text(rawCustomer.city),
    address: text(rawCustomer.address),
    notes: text(rawCustomer.notes),
  };

  if (customer.name.length < 2 || customer.name.length > 80) {
    return { ok: false, error: "El nombre debe tener entre 2 y 80 caracteres." };
  }
  if (!EMAIL_RE.test(customer.email) || customer.email.length > 254) {
    return { ok: false, error: "Ingresa un correo válido." };
  }
  const phoneDigits = customer.phone.replace(/\D/g, "");
  if (customer.phone.length > 20 || phoneDigits.length < 7 || phoneDigits.length > 15) {
    return { ok: false, error: "Ingresa un teléfono válido, con indicativo si aplica." };
  }
  if (customer.city.length < 2 || customer.city.length > 60) {
    return { ok: false, error: "La ciudad debe tener entre 2 y 60 caracteres." };
  }
  if (customer.address.length < 5 || customer.address.length > 160) {
    return { ok: false, error: "La dirección debe tener entre 5 y 160 caracteres." };
  }

  const notes = text(body.notes) || customer.notes;
  if (notes.length > 500) return { ok: false, error: "Las notas no pueden superar 500 caracteres." };

  const promoCode = text(body.promoCode);
  if (promoCode.length > 50) return { ok: false, error: "El código promocional es demasiado largo." };

  const payment = record(body.payment);
  const paymentMethod = text(payment.method);
  const paymentRef = text(payment.ref);
  if (paymentMethod.length > 40 || paymentRef.length > 80) {
    return { ok: false, error: "Los datos de pago no son válidos." };
  }

  const idempotencyKey = text(body.idempotencyKey);
  if (idempotencyKey && (idempotencyKey.length < 8 || idempotencyKey.length > 100)) {
    return { ok: false, error: "La clave de idempotencia no es válida." };
  }

  return {
    ok: true,
    data: {
      customer,
      notes,
      promoCode: promoCode || null,
      paymentMethod,
      paymentRef,
      idempotencyKey: idempotencyKey || null,
    },
  };
}
