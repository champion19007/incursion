/** "€12,500.00" as the person's own language writes it. */
export const formatProjectAmount = (currency: string, value: string | number) =>
  new Intl.NumberFormat(undefined, { style: "currency", currency }).format(Number(value));
