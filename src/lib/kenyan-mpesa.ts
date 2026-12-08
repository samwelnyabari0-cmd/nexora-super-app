const KENYAN_MPESA_NUMBER = /^(?:07|01)\d{8}$|^254(?:7|1)\d{8}$/;

export function normalizeKenyanMpesaNumber(value: string): string {
  return value.trim().replace(/[\s()+-]/g, "");
}

export function isValidKenyanMpesaNumber(value: string): boolean {
  return KENYAN_MPESA_NUMBER.test(value);
}
