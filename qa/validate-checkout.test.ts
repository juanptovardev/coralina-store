// Test unitario de la validación del checkout. Correr: bun qa/validate-checkout.test.ts
import { validateCheckout } from "../src/lib/validate-checkout";

export {};

let pass = 0;
let fail = 0;
function ok(name: string, cond: boolean) {
  if (cond) {
    pass++;
    console.log("  ✓ " + name);
  } else {
    fail++;
    console.log("  ✗ " + name);
  }
}

console.log("validate-checkout");

const base = {
  customer: {
    name: "Ana Restrepo",
    email: "ana@example.com",
    phone: "+57 300 000 0000",
    city: "Bogotá",
    address: "Calle 45 #12-34",
    notes: "",
  },
  items: [{ variantId: "v1", qty: 1 }],
};

ok("un checkout válido pasa", validateCheckout(base).ok === true);

const emailCase = validateCheckout({
  ...base,
  customer: { ...base.customer, email: "  ANA@Example.com " },
});
ok("el correo se normaliza a minúsculas", emailCase.ok && emailCase.data.customer.email === "ana@example.com");

ok("nombre de 1 carácter se rechaza", validateCheckout({ ...base, customer: { ...base.customer, name: "A" } }).ok === false);
ok("nombre de 81 caracteres se rechaza", validateCheckout({ ...base, customer: { ...base.customer, name: "x".repeat(81) } }).ok === false);
ok("email inválido se rechaza", validateCheckout({ ...base, customer: { ...base.customer, email: "no-es-mail" } }).ok === false);
ok("email numérico se rechaza", validateCheckout({ ...base, customer: { ...base.customer, email: 12345 } }).ok === false);
ok("teléfono corto se rechaza", validateCheckout({ ...base, customer: { ...base.customer, phone: "123" } }).ok === false);
ok("teléfono largo se rechaza", validateCheckout({ ...base, customer: { ...base.customer, phone: "9".repeat(20) } }).ok === false);
ok("ciudad vacía se rechaza", validateCheckout({ ...base, customer: { ...base.customer, city: "" } }).ok === false);
ok("dirección corta se rechaza", validateCheckout({ ...base, customer: { ...base.customer, address: "abc" } }).ok === false);
ok("notas de 501 caracteres se rechazan", validateCheckout({ ...base, notes: "x".repeat(501) }).ok === false);
ok("promo de 51 caracteres se rechaza", validateCheckout({ ...base, promoCode: "x".repeat(51) }).ok === false);
ok("idempotencyKey corta se rechaza", validateCheckout({ ...base, idempotencyKey: "abc" }).ok === false);
ok("idempotencyKey larga se rechaza", validateCheckout({ ...base, idempotencyKey: "x".repeat(101) }).ok === false);
ok("payment con método largo se rechaza", validateCheckout({ ...base, payment: { method: "x".repeat(41) } }).ok === false);
ok("payment con referencia larga se rechaza", validateCheckout({ ...base, payment: { ref: "x".repeat(81) } }).ok === false);
ok("body no objeto se rechaza", validateCheckout(null).ok === false);
ok("body string se rechaza", validateCheckout("hola").ok === false);
ok("customer ausente se rechaza", validateCheckout({ items: [] }).ok === false);

const withPromo = validateCheckout({ ...base, promoCode: "  MAREA  " });
ok("el promo se normaliza", withPromo.ok && withPromo.data.promoCode === "MAREA");

const noPromo = validateCheckout({ ...base, promoCode: "" });
ok("promo vacío queda en null", noPromo.ok && noPromo.data.promoCode === null);

const notesFromCustomer = validateCheckout({
  ...base,
  customer: { ...base.customer, notes: "Entregar por la mañana" },
});
ok("las notas del cliente se usan si no vienen arriba", notesFromCustomer.ok && notesFromCustomer.data.notes === "Entregar por la mañana");

const whatsapp = validateCheckout({ ...base, payment: { method: "whatsapp", ref: "cliente-envia" } });
ok("el pago por whatsapp pasa", whatsapp.ok && whatsapp.data.paymentMethod === "whatsapp");

console.log(`\nPASS ${pass} · FAIL ${fail}`);
process.exitCode = fail > 0 ? 1 : 0;
